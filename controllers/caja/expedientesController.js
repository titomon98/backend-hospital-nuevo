'use strict'
const Sequelize     = require('sequelize');
const db = require("../../models");
const tiempo = require("../../utils/tiempo");
const { costoDetalleHabitacion, costoPorCategoria, TARIFAS_HAB, opcionesCosto } = require("./consumosController");
const { montoDescuento } = require("../../utils/descuento");
const Expediente = db.expedientes;
const Cuenta = db.cuentas;
const Habitaciones = db.habitaciones;
const Medicos = db.medicos
const Logs = db.log_traslados;
const DetalleCuentas = db.detalle_cuentas;
const Op = db.Sequelize.Op;
const busquedaPaciente = require('../../utils/busquedaPaciente');
const { numeroHospital, numeroIngreso } = require('../../utils/numeroExpediente');
const { cobrarPorIngreso, ajustarPorTipo } = require('../../utils/honorarioInterno');
const DetalleHabitaciones = db.detalle_habitaciones;

const Honorario = db.detalle_honorarios
const Medico = db.medicos

const MovimientoComun = db.detalle_consumo_comunes;
const Comun = db.comunes;

const MovimientoMedicamentos = db.detalle_consumo_medicamentos;
const Medicamento = db.medicamentos;

const MovimientoQuirurgico = db.detalle_consumo_quirugicos;
const Quirurgico = db.quirurgicos;

const Consumo = db.consumos;
const Servicio = db.servicios;

const Examenes = db.examenes_realizados;
const ExamenAlmacenado = db.examenes_almacenados;
const Cuenta_Lab = db.lab_cuentas;

const SalaOperaciones = db.servicio_sala_operaciones;
const Categoria = db.categoria_sala_operaciones;

const DetalleHonorarios = db.detalle_honorarios;
const LogEliminacion = db.logs_eliminacion_pacientes;
const DetallePagoCuentas = db.detalle_pago_cuentas;
const RevisionConsumos = db.revision_consumos;

// Restaura al inventario las existencias de los consumos ACTIVOS (estado 1) de las
// cuentas indicadas y devuelve si habia consumos. La columna (farmacia/quirofano) se
// deduce de la descripcion, igual que el borrado individual de consumos. Solo repone
// productos inventariados; los medicamentos siempre descuentan, quirurgico/comun solo
// si su producto no es 'NO INVENTARIADO'. No borra las filas (eso lo hace el caller).
// pago_seguros tiene FK a detalle_pago_cuentas: borrarlo antes que los pagos de la cuenta,
// si no MySQL rechaza el borrado de una cuenta con pagos de seguro.
async function borrarPagosSeguro(idsCuentas, t) {
    const pagos = await DetallePagoCuentas.findAll({ where: { id_cuenta: idsCuentas }, attributes: ['id'], transaction: t });
    if (pagos.length) await db.pago_seguros.destroy({ where: { id_detalle_pago_cuenta: pagos.map(p => p.id) }, transaction: t });
}

async function restaurarInventarioDeCuenta(idsCuentas, t) {
    const columnaDe = (descripcion) =>
        (descripcion || '').includes('Quirofano') ? 'existencia_actual_quirofano' : 'existencia_actual_farmacia';
    let huboConsumos = false;

    const [medicamentos, quirurgicos, comunes] = await Promise.all([
        MovimientoMedicamentos.findAll({ where: { id_cuenta: idsCuentas, estado: 1 }, transaction: t }),
        MovimientoQuirurgico.findAll({ where: { id_cuenta: idsCuentas, estado: 1 }, transaction: t }),
        MovimientoComun.findAll({ where: { id_cuenta: idsCuentas, estado: 1 }, transaction: t }),
    ]);

    if (medicamentos.length || quirurgicos.length || comunes.length) huboConsumos = true;

    for (const m of medicamentos) {
        if (!m.id_medicamento) continue;
        await Medicamento.increment(columnaDe(m.descripcion), { by: parseInt(m.cantidad), where: { id: m.id_medicamento }, transaction: t });
    }
    for (const q of quirurgicos) {
        if (!q.id_quirurgico) continue; // filas de paquete (id_quirurgico NULL) no descontaron existencia
        const prod = await Quirurgico.findByPk(q.id_quirurgico, { transaction: t });
        if (prod && prod.inventariado !== 'NO INVENTARIADO') {
            await Quirurgico.increment(columnaDe(q.descripcion), { by: parseInt(q.cantidad), where: { id: q.id_quirurgico }, transaction: t });
        }
    }
    for (const c of comunes) {
        if (!c.id_comun) continue;
        const prod = await Comun.findByPk(c.id_comun, { transaction: t });
        if (prod && prod.inventariado !== 'NO INVENTARIADO') {
            await Comun.increment(columnaDe(c.descripcion), { by: parseInt(c.cantidad), where: { id: c.id_comun }, transaction: t });
        }
    }
    return huboConsumos;
}

// ESTADOS ACTIVOS (paciente sigue en el hospital, no aplica para historial):
// 1 - hospitalizacion, 3 - quirofano, 4 - intensivo, 5 - emergencia
// 91, 93, 94, 95 - mismos anteriores con cuenta parcial por pagar
// Para eliminar un expediente duplicado desde Caja: lista lo que tenga con datos
// (cargos, pagos, laboratorio, notas clinicas...). Vacia = se puede eliminar.
async function datosDelExpediente(idExp, idsCuentas, t) {
    const c = { where: { id_cuenta: idsCuentas, estado: 1 }, transaction: t };
    const e = { where: { id_expediente: idExp }, transaction: t };
    const conteos = await Promise.all([
        MovimientoMedicamentos.count(c), MovimientoQuirurgico.count(c), MovimientoComun.count(c), Consumo.count(c),
        DetalleHonorarios.count({ where: { id_cuenta: idsCuentas, estado: { [Op.ne]: 100 } }, transaction: t }),
        DetallePagoCuentas.count({ where: { id_cuenta: idsCuentas }, transaction: t }),
        SalaOperaciones.count({ where: { id_cuenta: idsCuentas }, transaction: t }),
        db.lab_cuentas.count(e), db.evoluciones.count(e), db.notas.count(e), db.ordenes.count(e),
        db.recetas.count(e), db.seguros.count(e), db.venta_libre_cuentas.count(e),
    ]);
    const nombres = ['medicamentos', 'material quirúrgico', 'material común', 'servicios', 'honorarios', 'pagos',
        'sala de operaciones', 'laboratorio', 'evoluciones', 'notas', 'órdenes médicas', 'recetas', 'seguros', 'venta libre'];
    return nombres.filter((_, i) => conteos[i] > 0);
}

// Al eliminar un expediente completo: borra lo que depende del EXPEDIENTE (no de su cuenta),
// si no la FK rechaza el borrado. Devuelve el motivo si no se debe eliminar (dinero ya
// cobrado o resultados de laboratorio), o null si se borro. conResultados: Gerencia/Administracion
// ya confirmo que tambien se borran los examenes con resultados sin cobrar (p. ej. una practica).
async function borrarDatosDelExpediente(idExp, idsCuentas, t, conResultados) {
    const e = { where: { id_expediente: idExp }, transaction: t };
    const labs = await Cuenta_Lab.findAll({ ...e, attributes: ['id', 'estado'] });
    const idsLab = labs.map((l) => l.id);
    const deLab = { [Op.or]: [{ id_lab_cuentas: idsLab }, { id_cuenta: idsLab }] }; // ambas son la cuenta de laboratorio
    const examenes = await Examenes.findAll({ where: deLab, attributes: ['id', 'estado'], transaction: t });
    const vigentes = examenes.filter((x) => Number(x.estado) !== 4).map((x) => x.id);
    const [pagosLab, resultados, facturas, ventas] = await Promise.all([
        db.lab_detalle_pago_cuentas.count({ where: { id_lab_cuenta: idsLab }, transaction: t }),
        db.detalle_examen_realizado.count({ where: { id_examen_realizado: vigentes }, transaction: t }),
        db.facturas.count({ where: { [Op.or]: [{ id_usuario: idExp }, { id_cuenta_hospital: idsCuentas }, { id_cuenta_laboratorio: idsLab }] }, transaction: t }),
        db.venta_libre_cuentas.count(e),
    ]);
    const impide = [
        (pagosLab || labs.some((l) => Number(l.estado) === 0)) && 'laboratorio ya pagado',
        resultados && !conResultados && 'exámenes con resultados',
        facturas && 'facturas',
        ventas && 'ventas libres',
    ].filter(Boolean);
    if (impide.length) return `No se puede eliminar: el paciente tiene ${impide.join(', ')}.`;

    const lab = { where: { id_lab_cuenta: idsLab }, transaction: t };
    await db.detalle_examen_realizado.destroy({ where: { id_examen_realizado: examenes.map((x) => x.id) }, transaction: t });
    await Examenes.destroy({ where: deLab, transaction: t });
    await db.lab_detalle_cuentas.destroy(lab);
    await Cuenta_Lab.destroy(e);
    await Promise.all([db.evoluciones.destroy(e), db.notas.destroy(e), db.ordenes.destroy(e), db.recetas.destroy(e)]);
    return null;
}

const ESTADOS_ACTIVOS_HISTORIAL = [1, 3, 4, 5, 91, 93, 94, 95];
const ESTADO_LABORATORIO = 11; // externo de laboratorio: nunca estuvo en el hospital
// Filtro de los 3 de manejo (?tipo=hospitalizados|ambulatorios). Ambulatorio = su cuenta
// mas reciente es tipo_paciente 'Ambulatorio'; el resto (incluye cuentas viejas sin
// tipo_paciente) cuenta como hospitalizado.
async function filtroTipoPaciente(tipo) {
    if (tipo !== 'hospitalizados' && tipo !== 'ambulatorios') return {};
    // Ordenadas por id: en el Map queda la mas reciente de cada expediente.
    const cuentas = await Cuenta.findAll({ attributes: ['id_expediente', 'tipo_paciente'], order: [['id', 'ASC']], raw: true });
    const ultimoTipo = new Map(cuentas.map(c => [c.id_expediente, c.tipo_paciente]));
    const ambulatorios = [...ultimoTipo].filter(([id, t]) => id && t === 'Ambulatorio').map(([id]) => id);
    return { id: { [tipo === 'ambulatorios' ? Op.in : Op.notIn]: ambulatorios } };
}

// Caja -> Expedientes (?area=emergencia|hospitalizacion). Emergencia = está en emergencia
// ahora (5/95) o, si no está internado en otra área, todas sus habitaciones fueron de
// Emergencia (mismo criterio que el historial del panel de administración).
const ESTADOS_EMERGENCIA = [5, 95];
const ESTADOS_OTRA_AREA = [1, 3, 4, 91, 93, 94];
// Expedientes que enfermeria abre sin datos (de noche): Caja los completa despues.
const INCOMPLETO = { [Op.or]: [{ nombres: 'PENDIENTE' }, { expediente: 'EXPEDIENTE INCOMPLETO' }] };

// Orden por defecto (createdAt o sin criterio): ingreso mas reciente primero, asi los
// ingresos nuevos quedan en la primera hoja aunque el expediente sea viejo (reingresos).
function ordenExpedientes(criterio, order) {
    if (criterio && criterio !== 'createdAt') return [[criterio, order || 'ASC']];
    const o = order || 'DESC';
    return [['fecha_ingreso_reciente', o], ['hora_ingreso_reciente', o], ['id', o]];
}

async function filtroAreaCaja(area) {
    if (area === 'incompletos') return INCOMPLETO;
    if (area !== 'emergencia' && area !== 'hospitalizacion') return {};
    const estancias = await DetalleHabitaciones.findAll({
        attributes: ['tipo_habitacion'],
        include: [{ model: Cuenta, attributes: ['id_expediente'], required: true }],
        raw: true
    });
    const conOtraArea = new Set(estancias.filter(e => e.tipo_habitacion !== 'Emergencia').map(e => e['cuenta.id_expediente']));
    const soloEmergencia = [...new Set(estancias.map(e => e['cuenta.id_expediente']))].filter(id => id && !conOtraArea.has(id));
    return area === 'emergencia'
        ? { [Op.or]: [
            { estado: { [Op.in]: ESTADOS_EMERGENCIA } },
            { estado: { [Op.notIn]: ESTADOS_OTRA_AREA }, id: { [Op.in]: soloEmergencia } }
        ] }
        : { [Op.or]: [
            { estado: { [Op.in]: ESTADOS_OTRA_AREA } },
            { estado: { [Op.notIn]: ESTADOS_EMERGENCIA }, id: { [Op.notIn]: soloEmergencia } }
        ] };
}

async function clasificarHistorial(req, res, soloEmergencia) {
    const getPagingData = (data, page, limit) => {
        const { count: totalItems, rows: referido } = data;
        const currentPage = page ? +page : 0;
        const totalPages = Math.ceil(totalItems / limit);
        return { totalItems, referido, totalPages, currentPage };
    };

    const getPagination = (page, size) => {
        const limit = size ? +size : 10;
        const offset = page ? page * limit : 0;
        return { limit, offset };
    };

    const busqueda = req.query.search;
    const page = req.query.page - 1;
    const size = req.query.limit;
    const criterio = req.query.criterio;
    const order = req.query.order;
    const { limit, offset } = getPagination(page, size);

    try {
        const whereExpediente = busqueda
            ? { [Op.or]: [{ nombres: { [Op.like]: `%${busqueda}%` } }], estado: { [Op.notIn]: [...ESTADOS_ACTIVOS_HISTORIAL, ESTADO_LABORATORIO] } }
            : { estado: { [Op.notIn]: [...ESTADOS_ACTIVOS_HISTORIAL, ESTADO_LABORATORIO] } };
        Object.assign(whereExpediente, await filtroTipoPaciente(req.query.tipo));

        // Traemos todos los expedientes históricos que cumplan la búsqueda
        const expedientesCandidatos = await Expediente.findAll({
            where: whereExpediente,
            attributes: ['id'],
        });

        const idsExpedientes = expedientesCandidatos.map(e => e.id);

        if (idsExpedientes.length === 0) {
            return res.send({ total: 0, last_page: 0, current_page: page + 1, from: 0, to: 0, data: [] });
        }

        // Cuentas de todos esos expedientes, junto a su detalle de habitaciones
        const cuentas = await Cuenta.findAll({
            where: { id_expediente: { [Op.in]: idsExpedientes } },
            attributes: ['id', 'id_expediente'],
        });

        const idsCuentas = cuentas.map(c => c.id);

        const detalles = await DetalleHabitaciones.findAll({
            where: { id_cuenta: { [Op.in]: idsCuentas } },
            attributes: ['id_cuenta', 'tipo_habitacion'],
        });

        // Mapear id_cuenta -> id_expediente
        const cuentaToExpediente = {};
        cuentas.forEach(c => { cuentaToExpediente[c.id] = c.id_expediente; });

        // Acumular, por expediente, si tiene habitaciones de Emergencia y/o de otro tipo
        const resumenPorExpediente = {};
        idsExpedientes.forEach(id => {
            resumenPorExpediente[id] = { totalHabitaciones: 0, soloEmergencia: true };
        });

        detalles.forEach(d => {
            const idExp = cuentaToExpediente[d.id_cuenta];
            if (idExp === undefined || !resumenPorExpediente[idExp]) return;
            resumenPorExpediente[idExp].totalHabitaciones += 1;
            if (d.tipo_habitacion !== 'Emergencia') {
                resumenPorExpediente[idExp].soloEmergencia = false;
            }
        });

        // Un expediente sin ningún registro de detalle_habitaciones se considera "otro caso" (no exclusivo de emergencia)
        const idsFiltrados = idsExpedientes.filter(id => {
            const resumen = resumenPorExpediente[id];
            const esSoloEmergencia = resumen.totalHabitaciones > 0 && resumen.soloEmergencia;
            return soloEmergencia ? esSoloEmergencia : !esSoloEmergencia;
        });

        const { count, rows } = await Expediente.findAndCountAll({
            where: { id: { [Op.in]: idsFiltrados } },
            include: [
                {
                    model: Medicos,
                    as: 'medico',
                    attributes: ['id', 'nombre']
                }
            ],
            order: [[criterio || 'id', order || 'DESC']],
            limit,
            offset
        });

        const response = getPagingData({ count, rows }, page, limit);

        res.send({
            total: response.totalItems,
            last_page: response.totalPages,
            current_page: page + 1,
            from: response.currentPage,
            to: response.totalPages,
            data: response.referido
        });
    } catch (error) {
        console.log(error);
        return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
    }
}

// Resuelve la categoría del paciente a partir de los campos del formulario de
// asignación de habitación (tipo_paciente / estudioDeSueno). Se usa para el corte.
function resolverCategoria(form) {
    if (form.tipo_paciente === '1' || form.tipo_paciente === 1) return 'Ambulatorio';
    // Las casillas solo existen en hospitalizacion: al pasar a quirofano/intensivo se ocultan pero seguian marcadas.
    if (form.selectedOption && form.selectedOption !== 'hospi') return 'Hospitalización';
    if (form.estudioDeSueno === '1' || form.estudioDeSueno === 1) return 'Estudio de sueño';
    if (form.estudioDeSueno === '2' || form.estudioDeSueno === 2) return 'Quimioterapia';
    return 'Hospitalización';
}

// Estados de expediente con el paciente dentro del hospital (incluye cuenta parcial 9x).
const ESTADOS_INTERNADO = [1, 3, 4, 5, 91, 93, 94, 95];

// Fecha/hora de ingreso del formulario ("2026-12-22" o ISO; "17:45", "17:45:00" o "5:45 PM")
// -> { fecha: 'YYYY-MM-DD', hora: 'HH:mm:ss', ingreso: Date UTC real de esa hora GT-6 }.
// null si no se pueden leer. Antes new Date(fecha + ' ' + hora) daba 'Invalid date'.
// Egreso invalido o anterior al ingreso de la cuenta (p. ej. año mal digitado). Sin ingreso valido no se bloquea.
function egresoAntesDeIngreso(salida, ingreso) {
    if (!(salida instanceof Date) || isNaN(salida)) return true;
    return ingreso instanceof Date && !isNaN(ingreso) && salida < ingreso;
}

function ingresoDeFormulario(fecha, hora) {
    const f = /^(\d{4}-\d{2}-\d{2})/.exec(String(fecha || ''));
    const h = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap])?/i.exec(String(hora || '').trim());
    if (!f || !h) return null;
    let hh = Number(h[1]) % 24;
    if (h[4] && h[4].toLowerCase() === 'p' && hh < 12) hh += 12;
    if (h[4] && h[4].toLowerCase() === 'a' && hh === 12) hh = 0;
    const horaN = `${String(hh).padStart(2, '0')}:${h[2]}:${h[3] || '00'}`;
    const ingreso = new Date(`${f[1]}T${horaN}-06:00`);
    return isNaN(ingreso) ? null : { fecha: f[1], hora: horaN, ingreso };
}

module.exports = {
    create(req, res) {
        const restarHoras = (fecha, horas) => {
            let nuevaFecha = new Date(fecha);
            nuevaFecha.setHours(nuevaFecha.getHours() - horas);
            return nuevaFecha;
        };
        let form = req.body.form
        const today =restarHoras(new Date(), 6);
        let status = 0
        let lugar = ''
        if (form.selectedOption == 'hospi') {
            status = 1
            lugar = 'Hospitalización'
        } else if (form.selectedOption == 'emergencia') {
            status = 5
            lugar = 'Emergencia'
        } else if (form.selectedOption == 'quirofano') {
            status = 3
            lugar = 'Quirófano'
        } else if (form.selectedOption == 'intensivo') {
            status = 4
            lugar = 'Intensivos'
        }
        let datos = {
            nombres: form.nombre,
            apellidos: form.apellidos,
            expediente: 'EXPEDIENTE INCOMPLETO',
            nombre_factura: form.nombre_factura ?? null,
            nit_factura:    form.nit_factura    ?? null,
            primer_ingreso: today,
            casada: form.casada,
            nacimiento: form.nacimiento,
            cui: form.cui,
            nacionalidad: form.nacionalidad,
            telefono: form.telefono,
            direccion: form.direccion,
            genero: form.generos,
            nombre_encargado: form.nombre_encargado,
            contacto_encargado: form.contacto_encargado,
            cui_encargado: form.cui_encargado,
            parentesco_encargado: form.parentesco_encargado,
            edad_encargado: form.edad_encargado,
            estado: status,
            estado_civil: form.estado_civil,
            profesion: form.profesion,
            nombre_padre: form.nombre_padre,
            nombre_madre: form.nombre_madre,
            lugar_nacimiento: form.lugar_nacimiento,
            otras_hospitalizaciones: form.otras_hospitalizaciones,
            estado_civil_encargado: form.estado_civil_encargado,
            profesion_encargado: form.profesion_encargado,
            direccion_encargado: form.direccion_encargado,
            nombre_conyuge: form.nombre_conyuge,
            direccion_conyuge: form.direccion_conyuge,
            telefono_conyuge: form.telefono_conyuge,
            fecha_ingreso_reciente: restarHoras(new Date(), 6),
            created_by: req.user?.user ?? req.body.user,
        };

        if (form.selectedOption == 'emergencia') {
            datos.fecha_ingreso_reciente = form.fecha
            datos.hora_ingreso_reciente = form.hora
            datos.id_medico = form.assignedDoctor
        }

        Expediente.create(datos)
        .then(expediente => {
            const expediente_id = expediente.id
            let datos_cuenta = {
                numero: 1,
                // Misma fecha que el expediente (emergencia puede ingresarse con fecha anterior).
                fecha_ingreso: datos.fecha_ingreso_reciente,
                hora_ingreso: form.hora,
                motivo: form.motivo,
                descripcion: null,
                otros: null,
                total: 0.0,
                id_expediente: expediente_id,
                estado: 1,
                created_by: req.user?.user ?? req.body.user,
                descuento: 0.0,
                solicitud_descuento: 3
            }
            Cuenta.create(datos_cuenta)
                .then(res=>{
                    res.update({ numero: res.id });
                }) 
                .catch(err=>
                    console.log(err)
                )
            //Agregando log inicial de ingreso de paciente
            Logs.create({
                id_expediente: expediente_id,
                origen: 'Recién ingresado',
                destino: lugar,
                motivo: form.motivo,
                id_habitacionDestino : null,
                createdAt: new Date(),
                updatedAt: restarHoras(new Date(), 6),
                created_by: req.user?.user ?? req.body.user,
            })

            //Actualizar expediente
            numeroIngreso(expediente_id, status).catch(err => console.error(err))
            res.send(expediente);
        })
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
                    
    },

    createEmergencia(req, res) {
        const restarHoras = (fecha, horas) => {
            let nuevaFecha = new Date(fecha);
            nuevaFecha.setHours(nuevaFecha.getHours() - horas);
            return nuevaFecha;
        };
        let form = req.body.form
        const today =restarHoras(new Date(), 6);
        let status = 0
        let lugar = ''
        if (form.selectedOption == 'hospi') {
            status = 1
            lugar = 'Hospitalización'
        } else if (form.selectedOption == 'emergencia') {
            status = 5
            lugar = 'Emergencia'
        } else if (form.selectedOption == 'quirofano') {
            status = 3
            lugar = 'Quirófano'
        } else if (form.selectedOption == 'intensivo') {
            status = 4
            lugar = 'Intensivos'
        }
        let datos = {
            nombres: form.nombre,
            apellidos: form.apellidos,
            expediente: 'EXPEDIENTE INCOMPLETO',
            primer_ingreso: today,
            casada: form.casada,
            // En emergencia la fecha de nacimiento es opcional; si no viene se usa el
            // placeholder de fecha desconocida (mismo que createFromEnfermeria).
            nacimiento: form.nacimiento || '0001-01-01',
            cui: form.cui,
            nacionalidad: form.nacionalidad,
            telefono: form.telefono,
            direccion: form.direccion,
            genero: form.generos,
            nombre_encargado: form.nombre_encargado,
            contacto_encargado: form.contacto_encargado,
            cui_encargado: form.cui_encargado,
            parentesco_encargado: form.parentesco_encargado,
            edad_encargado: form.edad_encargado,
            estado: status,
            estado_civil: form.estado_civil,
            profesion: form.profesion,
            nombre_padre: form.nombre_padre,
            nombre_madre: form.nombre_madre,
            lugar_nacimiento: form.lugar_nacimiento,
            otras_hospitalizaciones: form.otras_hospitalizaciones,
            estado_civil_encargado: form.estado_civil_encargado,
            profesion_encargado: form.profesion_encargado,
            direccion_encargado: form.direccion_encargado,
            nombre_conyuge: form.nombre_conyuge,
            direccion_conyuge: form.direccion_conyuge,
            telefono_conyuge: form.telefono_conyuge,
            fecha_ingreso_reciente: restarHoras(new Date(), 6),
            created_by: req.user?.user ?? req.body.user,
            nombre_factura: form.nombre_factura ?? null,
            nit_factura:    form.nit_factura    ?? null,
        };

        if (form.selectedOption == 'emergencia') {
            datos.fecha_ingreso_reciente = form.fecha
            datos.hora_ingreso_reciente = form.hora
            datos.id_medico = form.assignedDoctor
        }

        Expediente.create(datos)
        .then(expediente => {
            const expediente_id = expediente.id
            let datos_cuenta = {
                numero: 1,
                fecha_ingreso: form.fecha,
                hora_ingreso: form.hora,
                motivo: form.motivo,
                descripcion: null,
                otros: null,
                total: 0.0,
                id_expediente: expediente_id,
                estado: 1,
                created_by: req.user?.user ?? req.body.user,
                descuento: 0.0,
                solicitud_descuento: 3,
                tipo_paciente: 'Emergencia'
            }
            console.log('Aqui vamos bien')
            Cuenta.create(datos_cuenta)
            .then(async cuenta => {
                cuenta.update({ numero: cuenta.id });

                // Correlativo de la hoja de emergencia: siguiente número del año en
                // curso (reinicia cada año). ponytail: sin lock; una colisión solo
                // si se crean dos emergencias en el mismo instante (poco probable).
                const anio = new Date().getFullYear();
                const maxNum = await Cuenta.max('numero_emergencia', {
                    where: {
                        tipo_paciente: 'Emergencia',
                        // Desde la medianoche GT: createdAt es UTC y la noche del 31/12 caia en el anio siguiente.
                        createdAt: { [Op.gte]: new Date(anio, 0, 1) }
                    }
                });
                await cuenta.update({ numero_emergencia: (parseInt(maxNum) || 0) + 1 });

                // Base de emergencia (primeras 2h) tomada del registro editable "Emergencia"
                // del menú de habitaciones; si no existe, se conserva el valor histórico 250.
                const emergRoom = await Habitaciones.findOne({ where: { tipo: 'Emergencia' } });
                const baseEmergencia = emergRoom ? parseFloat(emergRoom.costo_diario) : 250.00;
                DetalleHabitaciones.create({
                    id_cuenta: cuenta.id,
                    tipo_habitacion: "Emergencia",
                    id_habitacion: emergRoom ? emergRoom.id : null,
                    estado: 1,
                    costo_base: baseEmergencia,
                    ingreso: `${form.fecha}T${form.hora}`,
                    created_by: req.user?.user ?? req.body.user,
                });
            })
            .catch(err => console.log(err))
            //Agregando log inicial de ingreso de paciente
            Logs.create({
                id_expediente: expediente_id,
                origen: 'Recién ingresado',
                destino: lugar,
                motivo: form.motivo,
                id_habitacionDestino : null,
                createdAt: new Date(),
                updatedAt: restarHoras(new Date(), 6),
                created_by: req.user?.user ?? req.body.user,
            })

            //Actualizar expediente
            numeroIngreso(expediente_id, status).catch(err => console.error(err))
            res.send(expediente);
        })
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
                    
    },

    async asignarHabitacion(req, res){
        const restarHoras = (fecha, horas) => {
            let nuevaFecha = new Date(fecha); // Crear una nueva instancia de fecha
            nuevaFecha.setHours(nuevaFecha.getHours() - horas);
            return nuevaFecha;
          };
        let form = req.body.form
        console.log(req.body)
        const habitacion = await Habitaciones.findOne({
            where: {
              id: form.habitacion
            }
          });
        const costo = costoPorCategoria(habitacion, resolverCategoria(form))
        const fechaString = form.fecha + " " + form.hora
        const fecha = new Date(fechaString);
        const createHabitacion = {
            id_cuenta: form.cuenta,
            tipo_habitacion: habitacion.tipo,
            id_habitacion: habitacion.id,
            estado: 1,
            costo_base: costo,
            ingreso: fecha,
            salida: null,
            createdAt: new Date(),
            updatedAt: restarHoras(new Date(), 6),
            created_by: req.user?.user ?? req.body.user
        }
        // Una sola habitacion abierta por cuenta. Si ya tiene una, esto es un cambio de
        // habitacion (traslado): la anterior se cierra a la hora indicada y el ingreso
        // del paciente NO cambia.
        const abierta = await DetalleHabitaciones.findOne({
            where: { id_cuenta: form.cuenta, estado: 1, salida: null },
            include: [{ model: Habitaciones, attributes: ['numero'] }]
        })
        if (abierta) {
            if (Number(abierta.id_habitacion) === Number(habitacion.id)) {
                // Mismo cuarto (p.ej. ingresado desde enfermeria): solo se corrige la tarifa/categoria.
                // Con la misma tarifa, un cambio de categoria tambien cuenta (quimioterapia puede costar igual que ambulatorio).
                const cuenta = await Cuenta.findByPk(form.cuenta, { attributes: ['tipo_paciente'] })
                if (!costo || (Number(abierta.costo_base) === Number(costo) && (!cuenta || cuenta.tipo_paciente === resolverCategoria(form)))) {
                    return res.status(409).json({ msg: `El paciente ya está en la habitación ${habitacion.numero}.` })
                }
                await abierta.update({ costo_base: costo, updated_by: createHabitacion.created_by })
                await Cuenta.update({ tipo_paciente: resolverCategoria(form) }, { where: { id: form.cuenta } })
                await ajustarPorTipo(form.cuenta, resolverCategoria(form), createHabitacion.created_by)
                return res.send({ msg: 'Tarifa de habitación actualizada' })
            }
            if (form.corregir) {
                // Correccion (estaba mal asignada): la estancia actual completa pasa a la
                // nueva habitacion y su tarifa; no se crea traslado ni cambia el ingreso.
                await abierta.update({ id_habitacion: habitacion.id, tipo_habitacion: habitacion.tipo, costo_base: costo, updated_by: createHabitacion.created_by })
            } else {
                const salida = tiempo.desdeFormulario(form.fecha, form.hora)
                if (salida.getTime() <= tiempo.ingresoDesdeBD(abierta.ingreso).getTime()) {
                    const numero = abierta.habitacione ? abierta.habitacione.numero : abierta.id_habitacion
                    return res.status(400).json({ msg: `La fecha y hora del cambio debe ser posterior al ingreso a la habitación ${numero}.` })
                }
                await abierta.update({ salida, updated_by: createHabitacion.created_by })
            }
        }
        if (!(abierta && form.corregir)) await DetalleHabitaciones.create(createHabitacion)
        // Guardar la categoría del paciente en la cuenta (para el corte).
        await Cuenta.update(
            { tipo_paciente: resolverCategoria(form) },
            { where: { id: form.cuenta } }
        )
        await ajustarPorTipo(form.cuenta, resolverCategoria(form), createHabitacion.created_by)
        await Habitaciones.update(
            {
                estado: 1,
                ocupante: null,
            },
            { where: {
                ocupante: form.id
            }}
        )
        await Habitaciones.update(
            {
                estado: 2,
                ocupante: form.id,
            },
            { where: { 
                id: form.habitacion
            }}
        )
        if (abierta) return res.send({ msg: form.corregir ? 'Habitación corregida' : 'Habitación cambiada' })
        Expediente.update(
        { 
            estado: 1,
            fecha_ingreso_reciente: form.fecha,
            hora_ingreso_reciente: form.hora,
        },
        { where: { 
            id: form.id
        } }).then(expediente => {
            console.log('HABITACION ', form.habitacion)
            res.send(expediente);
        }).catch(error => console.log(error))
    },

    createFromEnfermeria(req, res) {
        let form = req.body.form
        const today = new Date();
        let status = 0
        if (form.selectedOption == 'hospi') {
            status = 1
        } else if (form.selectedOption == 'emergencia') {
            status = 5
        } else if (form.selectedOption == 'quirofano') {
            status = 3
        } else if (form.selectedOption == 'intensivo') {
            status = 4
        }
        let datos = {
            nombres: 'PENDIENTE',
            apellidos: 'PENDIENTE',
            expediente: 'EXPEDIENTE INCOMPLETO',
            primer_ingreso: today,
            fecha_ingreso_reciente: form.fecha,
            hora_ingreso_reciente: form.hora,
            nacimiento: '0001-01-01',
            cui: 0,
            telefono: 'PENDIENTE',
            direccion: 'PENDIENTE',
            nombre_encargado: 'PENDIENTE',
            contacto_encargado: 'PENDIENTE',
            cui_encargado: 'PENDIENTE',
            direccion_encargado: 'PENDIENTE',
            estado: status,
            created_by: req.user?.user ?? req.body.user,
        };

        datos.id_medico = form.assignedDoctor

        Expediente.create(datos)
        .then(expediente => {
            const expediente_id = expediente.id
            let datos_cuenta = {
                numero: 1,
                // Fecha/hora del formulario (GT). Antes: fecha del servidor sin hora, y la caja
                // mostraba como ingreso el dia en que se creo la cuenta.
                fecha_ingreso: form.fecha,
                hora_ingreso: form.hora,
                // Antes se ignoraba el tipo elegido y todo se cobraba con tarifa diaria.
                tipo_paciente: status === 5 ? null : resolverCategoria(form),
                motivo: 'PENDIENTE',
                descripcion: null,
                otros: null,
                total: 0.0,
                id_expediente: expediente_id,
                estado: 1,
                created_by: req.user?.user ?? req.body.user,
                descuento: 0.0,
                solicitud_descuento: 3
            }
            Cuenta.create(datos_cuenta)
                .then(async (cuenta) => {
                    await cuenta.update({ numero: cuenta.id });
                    // En Emergencia se cobra al trasladar.
                    if (status !== 5) await cobrarPorIngreso(req.user?.user, cuenta).catch(console.error); // sin frenar la habitacion
                    // Primer dia de habitacion desde el ingreso (antes no se creaba y la cuenta salia sin habitacion).
                    const habitacion = await Habitaciones.findByPk(form.habitacion);
                    if (!habitacion) return;
                    await DetalleHabitaciones.create({
                        id_cuenta: cuenta.id,
                        tipo_habitacion: habitacion.tipo,
                        id_habitacion: habitacion.id,
                        estado: 1,
                        costo_base: costoPorCategoria(habitacion, cuenta.tipo_paciente) ?? habitacion.costo_diario,
                        // ingreso en UTC real: fecha/hora del formulario son hora GT (+6h).
                        ingreso: new Date(tiempo.desdeFormulario(form.fecha, form.hora).getTime() + 6 * 3600e3),
                        salida: null,
                        created_by: req.user?.user ?? req.body.user,
                    });
                })
                .catch(err=>
                    console.log(err)
                )
            Habitaciones.update(
                {
                    estado: 2,
                    ocupante: expediente_id
                },
                { where: { 
                    id: form.habitacion
                }}
            )
            //Actualizar expediente
            numeroIngreso(expediente_id, status).catch(err => console.error(err))
            res.send(expediente);
        })
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
                    
    },

    async list(req, res) {
        const getPagingData = (data, page, limit) => {
            const { count: totalItems, rows: referido } = data;

            const currentPage = page ? +page : 0;
            const totalPages = Math.ceil(totalItems / limit);

            return { totalItems, referido, totalPages, currentPage };
        };


        const getPagination = (page, size) => {
            const limit = size ? +size : 2;
            const offset = page ? page * limit : 0;

            return { limit, offset };
        };

        const busqueda=req.query.search;
        const page=req.query.page-1;
        const size=req.query.limit;
        const criterio=req.query.criterio;
        const order=req.query.order;


        const { limit, offset } = getPagination(page, size);

        let filtroArea;
        try {
            filtroArea = await filtroAreaCaja(req.query.area);
        } catch (error) {
            console.error(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
        const condition = {
            [Op.and]: [
                { estado: { [Op.gte]: 0, [Op.ne]: 11 } },
                busqueda ? { nombres: { [Op.like]: `%${busqueda}%` } } : {},
                filtroArea
            ]
        };

        Expediente.findAndCountAll({
            include: [
                {
                    model: Medicos,
                    as: 'medico', // Usa el alias que definiste en la relación
                    attributes: ['id', 'nombre'] // Especifica solo los atributos necesarios
                },
                {
                    model: Habitaciones,
                    as: 'habitacione', // Usa el alias correcto
                    attributes: ['id', 'numero'] // Especifica solo los atributos necesarios
                }
            ],
            where: condition,
            order: ordenExpedientes(criterio, order), // Se asegura de que criterio y order existan
            limit,
            offset
        })
        .then(data => {
            console.log('data: ', JSON.stringify(data, null, 2));
            const response = getPagingData(data, page, limit);
        
            console.log('response: ', JSON.stringify(response, null, 2));
            res.send({
                total: response.totalItems,
                last_page: response.totalPages,
                current_page: page + 1,
                from: response.currentPage,
                to: response.totalPages,
                data: response.referido
            });
        })
        .catch(error => {
            console.error('Error en la consulta:', error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
        
    },

    listAsignar (req, res) {
        const getPagingData = (data, page, limit) => {
            const { count: totalItems, rows: referido } = data;

            const currentPage = page ? +page : 0;
            const totalPages = Math.ceil(totalItems / limit);

            return { totalItems, referido, totalPages, currentPage };
        };


        const getPagination = (page, size) => {
            const limit = size ? +size : 2;
            const offset = page ? page * limit : 0;

            return { limit, offset };
        };

        const busqueda=req.query.search;
        const page=req.query.page-1;
        const size=req.query.limit;
        const criterio=req.query.criterio;
        const order=req.query.order;


        const { limit, offset } = getPagination(page, size);

        const condition = { estado: { [Op.in]: [1, 3, 4, 5, 10] }, ...busquedaPaciente(busqueda) };

        Expediente.findAndCountAll({
            include: [
                {
                    model: Medicos,
                    as: 'medico', // Usa el alias que definiste en la relación
                    attributes: ['id', 'nombre'] // Especifica solo los atributos necesarios
                },
                {
                    model: Habitaciones,
                    as: 'habitacione', // Usa el alias correcto
                    attributes: ['id', 'numero'] // Especifica solo los atributos necesarios
                },
                {
                    model: Cuenta,
                }
            ],
            where: condition,
            distinct: true,
            order: [[criterio || 'id', order || 'ASC']], // Se asegura de que criterio y order existan
            limit,
            offset
        })
        .then(data => {
            console.log('data: ', JSON.stringify(data, null, 2));
            const response = getPagingData(data, page, limit);
        
            console.log('response: ', JSON.stringify(response, null, 2));
            res.send({
                total: response.totalItems,
                last_page: response.totalPages,
                current_page: page + 1,
                from: response.currentPage,
                to: response.totalPages,
                data: response.referido
            });
        })
        .catch(error => {
            console.error('Error en la consulta:', error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
        
    },

    listPanel (req, res) {
        const getPagingData = (data, page, limit) => {
            const { count: totalItems, rows: referido } = data;

            const currentPage = page ? +page : 0;
            const totalPages = Math.ceil(totalItems / limit);

            return { totalItems, referido, totalPages, currentPage };
        };


        const getPagination = (page, size) => {
            const limit = size ? +size : 2;
            const offset = page ? page * limit : 0;

            return { limit, offset };
        };

        const busqueda=req.query.search;
        const page=req.query.page-1;
        const size=req.query.limit;
        const criterio=req.query.criterio;
        const order=req.query.order;


        const { limit, offset } = getPagination(page, size);

        var condition = busqueda
        ? { 
            [Op.or]: [
                { 
                nombres: { [Op.like]: `%${busqueda}%` },
                estado: { [Sequelize.Op.in]: [1, 3, 4, 5, 10] }
                }
            ] 
            } 
        : { 
            estado: { [Sequelize.Op.in]: [1, 3, 4, 5, 10] } 
            };

        Expediente.findAndCountAll({
            include: [
                {
                    model: Medicos,
                    as: 'medico', // Usa el alias que definiste en la relación
                    attributes: ['id', 'nombre'] // Especifica solo los atributos necesarios
                },
                {
                    model: Habitaciones,
                    as: 'habitacione', // Usa el alias correcto
                    attributes: ['id', 'numero'] // Especifica solo los atributos necesarios
                },
                {
                    model: Cuenta,
                    as: 'cuentas', // Usa el alias que definiste en la relación
                    attributes: ['id', 'tipo'], // Especifica solo los atributos necesarios
                    separate: true,
                    limit: 1,
                    order: [['id', 'DESC']]
                }
            ],
            where: condition,
            order: [[criterio || 'id', order || 'ASC']], // Se asegura de que criterio y order existan
            limit,
            offset
        })
        .then(data => {
            console.log('data: ', JSON.stringify(data, null, 2));
            const response = getPagingData(data, page, limit);
        
            console.log('response: ', JSON.stringify(response, null, 2));
            res.send({
                total: response.totalItems,
                last_page: response.totalPages,
                current_page: page + 1,
                from: response.currentPage,
                to: response.totalPages,
                data: response.referido
            });
        })
        .catch(error => {
            console.error('Error en la consulta:', error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
        
    },

    find (req, res) {
        const id = req.params.id;

        return Expediente.findByPk(id)
        .then(marca => res.status(200).send(marca))
        .catch(error => res.status(400).send(error))
    },

    update (req, res) {
        let form = req.body.form
        const today = new Date();
        // CUI opcional (menores de edad): vacio se guarda ''. Solo un CUI real sirve
        // para unir un expediente incompleto con uno existente.
        form.cui = String(form.cui ?? '').trim()
        const cuiReal = form.cui !== '' && Number(form.cui) !== 0
        if(form.expediente==='EXPEDIENTE INCOMPLETO'){
            (cuiReal ? Expediente.findAndCountAll({
                where: {
                    cui: {
                        [Op.eq]: form.cui,
                    },
                    id: {
                        [Op.notLike]: form.id
                    }
                }
            }) : Promise.resolve({ count: 0, rows: [] }))
            .then(result => {
                if(result.count >= 1){
                    Expediente.update(
                    { 
                        nombres: form.nombre,
                        apellidos: form.apellidos,
                        primer_ingreso: today,
                        casada: form.casada,
                        nacimiento: form.nacimiento,
                        cui: form.cui,
                        nacionalidad: form.nacionalidad,
                        telefono: form.telefono,
                        direccion: form.direccion,
                        genero: form.generos,
                        nombre_encargado: form.nombre_encargado,
                        contacto_encargado: form.contacto_encargado,
                        cui_encargado: form.cui_encargado,
                        parentesco_encargado: form.parentesco_encargado,
                        edad_encargado: form.edad_encargado,
                        estado_civil: form.estado_civil,
                        profesion: form.profesion,
                        nombre_padre: form.nombre_padre,
                        nombre_madre: form.nombre_madre,
                        lugar_nacimiento: form.lugar_nacimiento,
                        otras_hospitalizaciones: form.otras_hospitalizaciones,
                        estado_civil_encargado: form.estado_civil_encargado,
                        profesion_encargado: form.profesion_encargado,
                        direccion_encargado: form.direccion_encargado,
                        nombre_conyuge: form.nombre_conyuge,
                        direccion_conyuge: form.direccion_conyuge,
                        telefono_conyuge: form.telefono_conyuge,
                        updated_by: req.user?.user ?? req.body.user,
                    },
                    { where: { 
                        id: result.rows[0].dataValues.id
                    } }).then(()=>{
                        Expediente.destroy({
                            where: {
                                id: form.id
                            }
                        }).then(res.send(form)).catch(error => console.log(error))
                        
                    }).catch(error => console.log(error))
                }
                else{
                    Expediente.update(
                    { 
                        nombres: form.nombre,
                        apellidos: form.apellidos,
                        expediente: form.expediente,
                        primer_ingreso: today,
                        casada: form.casada,
                        nacimiento: form.nacimiento,
                        cui: form.cui,
                        nacionalidad: form.nacionalidad,
                        telefono: form.telefono,
                        direccion: form.direccion,
                        genero: form.generos,
                        nombre_encargado: form.nombre_encargado,
                        contacto_encargado: form.contacto_encargado,
                        cui_encargado: form.cui_encargado,
                        parentesco_encargado: form.parentesco_encargado,
                        edad_encargado: form.edad_encargado,
                        estado: 1, 
                        estado_civil: form.estado_civil,
                        profesion: form.profesion,
                        nombre_padre: form.nombre_padre,
                        nombre_madre: form.nombre_madre,
                        lugar_nacimiento: form.lugar_nacimiento,
                        otras_hospitalizaciones: form.otras_hospitalizaciones,
                        estado_civil_encargado: form.estado_civil_encargado,
                        profesion_encargado: form.profesion_encargado,
                        direccion_encargado: form.direccion_encargado,
                        nombre_conyuge: form.nombre_conyuge,
                        direccion_conyuge: form.direccion_conyuge,
                        telefono_conyuge: form.telefono_conyuge,
                        updated_by: req.user?.user ?? req.body.user,
                    },
                    { where: { 
                        id: form.id 
                    } }).then(()=>{
                        numeroHospital(form.id).then(()=>{
                            let datos_cuenta = {
                                numero: 1,
                                fecha_ingreso: today,
                                motivo: form.motivo,
                                descripcion: null,
                                otros: null,
                                total: 0.0,
                                id_expediente: form.id,
                                estado: 1,
                                created_by: req.user?.user ?? req.body.user,
                            }
                            Cuenta.create(datos_cuenta)
                            .then((resultCuenta_create)=>{
                                resultCuenta_create.update({ numero: resultCuenta_create.id });
                                res.send(form)
                            })
                            .catch(err=>
                                console.log(err)
                            )

                        }).catch(error => console.log(error))
                    }).catch(error => console.log(error))
                }
            })
            .catch(error => console.log(error))
        }
        else {
            // Editar datos de un expediente completo: no cambia su estado ni su primer ingreso.
            Expediente.update(
            { 
                nombres: form.nombre,
                apellidos: form.apellidos,
                expediente: form.expediente,
                casada: form.casada,
                nacimiento: form.nacimiento,
                cui: form.cui,
                nacionalidad: form.nacionalidad,
                telefono: form.telefono,
                direccion: form.direccion,
                genero: form.generos,
                nombre_encargado: form.nombre_encargado,
                contacto_encargado: form.contacto_encargado,
                cui_encargado: form.cui_encargado,
                parentesco_encargado: form.parentesco_encargado,
                edad_encargado: form.edad_encargado,
                estado_civil: form.estado_civil,
                profesion: form.profesion,
                nombre_padre: form.nombre_padre,
                nombre_madre: form.nombre_madre,
                lugar_nacimiento: form.lugar_nacimiento,
                otras_hospitalizaciones: form.otras_hospitalizaciones,
                estado_civil_encargado: form.estado_civil_encargado,
                profesion_encargado: form.profesion_encargado,
                direccion_encargado: form.direccion_encargado,
                nombre_conyuge: form.nombre_conyuge,
                direccion_conyuge: form.direccion_conyuge,
                telefono_conyuge: form.telefono_conyuge,
                nombre_factura: form.nombre_factura ?? null,
                nit_factura: form.nit_factura ?? null
            },
            { where: {
                id: form.id
            } }
            )
            .then(marca => res.status(200).send('El registro ha sido actualizado'))
            .catch(error => {
                console.log(error)
                return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
            });
        }
    },
    // Edición de SOLO los datos del paciente (usado en emergencia). No toca estado,
    // encargado ni cónyuge, a diferencia de `update` que fuerza estado=1.
    async updateDatosPaciente (req, res) {
        const form = req.body.form || {};
        if (!form.id) {
            return res.status(400).json({ msg: 'Falta el id del expediente' });
        }
        try {
            await Expediente.update({
                nombres: form.nombre,
                apellidos: form.apellidos,
                casada: form.casada,
                // La fecha de nacimiento es opcional (emergencia); placeholder si va vacía.
                nacimiento: form.nacimiento || '0001-01-01',
                cui: form.cui,
                nacionalidad: form.nacionalidad,
                telefono: form.telefono,
                direccion: form.direccion,
                genero: form.generos,
                estado_civil: form.estado_civil,
                profesion: form.profesion,
                nombre_padre: form.nombre_padre,
                nombre_madre: form.nombre_madre,
                lugar_nacimiento: form.lugar_nacimiento,
                otras_hospitalizaciones: form.otras_hospitalizaciones,
                // Médico tratante: solo se pisa si viene en el form (no borrar si no se editó).
                ...(form.id_medico ? { id_medico: form.id_medico } : {}),
                updated_by: req.user?.user ?? form.user,
            }, { where: { id: form.id } });
            return res.status(200).json({ msg: 'Datos del paciente actualizados' });
        } catch (error) {
            console.log(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

    updateMedico (req, res) {
        Expediente.update(
            { id_medico: req.body.form.assignedDoctor },
            { where: { 
                expediente: req.body.form.expediente 
            } }
        )
        .then(marca => {
            res.status(200).send('Se ha asignado al médico correctamente')
        })
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },
    activate (req, res) {
        Expediente.update(
            { estado: 1 },
            { where: { 
                id: req.body.id 
            } }
        )
        .then(marca => res.status(200).send('El registro ha sido activado'))
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },

    async changeState(req, res) {
        try {
            const form = req.body.form;

            const dat = [
                'egreso por fallecimiento',
                'Hospitalización',
                'Egreso por alta médica',
                'Quirófano',
                'Cuidados Intensivos',
                'Emergencias',
                'Desahuciado',
                'Alta médica',
                'Contraindicado',
                'Referido'
            ];

            const restarHoras = (fecha, horas) => {
                let nuevaFecha = new Date(fecha);
                nuevaFecha.setHours(nuevaFecha.getHours() - horas);
                return nuevaFecha;
            };

            const moment = require('moment');

            // Idempotente: si el expediente ya esta en el estado pedido (segundo clic), no se
            // repite el cobro de habitacion ni el cierre de la cuenta.
            // ponytail: chequeo de lectura, no atomico; el interceptor del frontend cubre clics simultaneos.
            const actual = await Expediente.findByPk(req.body.id, { attributes: ['estado'] });
            if (actual && req.body.estado !== undefined && typeof req.body.nombre_encargado === 'undefined' && Number(actual.estado) === Number(req.body.estado)) {
                return res.status(200).json({ msg: 'Estado actualizado correctamente' });
            }

            // 🔹 PROCESO DE COBRO
            if (req.body.estado)
            {
                const logs = await Logs.findAll({
                    where: {
                        id_expediente: req.body.id,
                        destino: dat[req.body.estado_anterior],
                    },
                    order: [['createdAt', 'DESC']],
                    limit: 1,
                });

                if (logs.length > 0) {
                    const registroMasReciente = logs[0];

                    let habitacionSeleccionada = null;

                    habitacionSeleccionada = await Habitaciones.findOne({
                        where: { ocupante: req.body.id },
                    });


                    const cuentas = await Cuenta.findAll({
                        where: { id_expediente: req.body.id, estado: 1 },
                        order: [['createdAt', 'DESC']],
                    });

                    if (cuentas.length === 0) {
                        return res.status(400).json({
                            msg: 'No se encontró ninguna cuenta activa'
                        });
                    }

                    const cuentaSeleccionada = cuentas[0];

                    const fechaHora1 = moment(registroMasReciente.createdAt);
                    const fechaHora2 = moment();

                    const horas = moment.duration(fechaHora2.diff(fechaHora1)).asHours();

                    let subtotal = 0;

                    if (horas <= 6) {
                        subtotal = parseFloat(habitacionSeleccionada.costo_ambulatorio);
                    } else {
                        const dias = Math.ceil(horas / 24);
                        subtotal = parseFloat(habitacionSeleccionada.costo_diario) * dias;
                    }

                    await DetalleCuentas.create({
                        id_cuenta: cuentaSeleccionada.id,
                        tipo: "Pago por servicio de habitación",
                        id_externo: parseInt(registroMasReciente.id_habitacionDestino),
                        subtotal
                    });

                    await cuentaSeleccionada.update({ total: subtotal });
                }
            }

            // 🔹 ACTUALIZAR CUENTA
            const cuentas = await Cuenta.findAll({
                where: { id_expediente: req.body.id, estado: 1 }
            });

            if (cuentas.length > 0) {
                await Cuenta.update({
                    pendiente_de_pago: cuentas[0].total - cuentas[0].total_pagado,
                    fecha_egreso: req.body.fecha || null,
                    hora_egreso: req.body.hora || null,
                }, {
                    where: { id: cuentas[0].id }
                });
            }

            if (typeof req.body.nombre_encargado === 'undefined') {
                await Expediente.update(
                    { estado: req.body.estado },
                    { where: { id: req.body.id } }
                );
            } else {
                await Expediente.update({
                    estado: req.body.estado,
                    nombre_encargado: req.body.nombre_encargado,
                    cui_encargado: req.body.cui_encargado,
                    contacto_encargado: req.body.contacto_encargado,
                    parentesco_encargado: req.body.parentesco_encargado,
                    edad_encargado: req.body.edad_encargado,
                    solvencia: 0
                }, {
                    where: { id: req.body.id }
                });
            }

            // ✅ UNA SOLA RESPUESTA
            return res.status(200).json({
                msg: 'Estado actualizado correctamente'
            });

        } catch (error) {
            console.error(error);

            return res.status(500).json({
                msg: 'Ha ocurrido un error, por favor intente más tarde'
            });
        }
    },

    deactivate (req, res) {
        Expediente.update(
            { estado: 0 },
            { where: { 
                id: req.body.id 
            } }
        )
        .then(marca =>res.status(200).send('El registro ha sido desactivado'))
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },
    get (req, res) {
        Expediente.findAll({attributes: ['id', 'nombres', 'apellidos']})
        .then(data => {
            console.log(data)
            res.send(data);
        })
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },
    getSearch (req, res) {
        var busqueda = req.query.search;
        var condition = busqueda?{ [Op.or]:[ {nombres: { [Op.like]: `%${busqueda}%` }}],[Op.and]:[{estado:1}] } : {estado:1} ;
        Expediente.findAll({
            where: condition})
        .then(data => {
            res.send(data);
        })
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },

    getSearchExamenes(req, res) {
        const busqueda = req.query.search;
        const condition = busqueda ? { 
          nombres: { [Op.like]: `%${busqueda}%` } 
        } : null;
      
        Expediente.findAll({
          where: condition
        })
        .then(data => {
          res.send(data);
        })
        .catch(error => {
          console.error(error);
          return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
      },      

    async listQuirofano (req, res) {
        const getPagingData = (data, page, limit) => {
            const { count: totalItems, rows: referido } = data;

            const currentPage = page ? +page : 0;
            const totalPages = Math.ceil(totalItems / limit);

            return { totalItems, referido, totalPages, currentPage };
        };


        const getPagination = (page, size) => {
            const limit = size ? +size : 2;
            const offset = page ? page * limit : 0;

            return { limit, offset };
        };

        const busqueda=req.query.search;
        const page=req.query.page-1;
        const size=req.query.limit;
        const criterio=req.query.criterio;
        const order=req.query.order;


        const { limit, offset } = getPagination(page, size);

        var condition = busqueda 
        ? { [Op.or]: [{ nombres: { [Op.like]: `%${busqueda}%` } }], estado: { [Op.in]: [3, 93] } } 
        : { estado: { [Op.in]: [3, 93] } };

        Expediente.findAndCountAll({
            include: [
                {
                    model: Medicos,
                    as: 'medico', // Usa el alias que definiste en la relación
                    attributes: ['id', 'nombre'] // Especifica solo los atributos necesarios
                },
                {
                    model: Habitaciones,
                    as: 'habitacione', // Usa el alias correcto
                    attributes: ['id', 'numero'] // Especifica solo los atributos necesarios
                },
                {
                    model: Cuenta,
                    required: true,
                    where: {
                        estado: { [Op.in]: [1, 10] }
                    }
                }
            ],
            where: condition,
            order: ordenExpedientes(criterio, order), // Se asegura de que criterio y order existan
            limit,
            offset
        })
        .then(data => {
            console.log('data: ', JSON.stringify(data, null, 2));
            const response = getPagingData(data, page, limit);
        
            console.log('response: ', JSON.stringify(response, null, 2));
            res.send({
                total: response.totalItems,
                last_page: response.totalPages,
                current_page: page + 1,
                from: response.currentPage,
                to: response.totalPages,
                data: response.referido
            });
        })
        .catch(error => {
            console.error('Error en la consulta:', error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },

    async listHospitalizacion(req, res) {
        try {
            const getPagingData = (data, page, limit) => {
                const { count: totalItems, rows: referido } = data;
                const currentPage = page ? +page : 0;
                const totalPages = Math.ceil(totalItems / limit);
                return { totalItems, referido, totalPages, currentPage };
            };

            const getPagination = (page, size) => {
                const limit = size ? +size : 2;
                const offset = page ? page * limit : 0;
                return { limit, offset };
            };

            const busqueda = req.query.search;
            const page = req.query.page - 1;
            const size = req.query.limit;
            const criterio = req.query.criterio;
            const order = req.query.order;

            const { limit, offset } = getPagination(page, size);

            const condition = busqueda
                ? {
                    [Op.or]: [{ nombres: { [Op.like]: `%${busqueda}%` } }],
                    estado: { [Op.in]: [1, 91] }
                }
                : { estado: { [Op.in]: [1, 91] } };

            const data = await Expediente.findAndCountAll({
                include: [
                    {
                        model: Medicos,
                        as: 'medico',
                        attributes: ['id', 'nombre'],
                        required: true
                    },
                    {
                        // No obligatoria (igual que Intensivo/Quirofano/Emergencia): si el cuarto ya
                        // quedo con otro ocupante, el paciente debe seguir visible para egresarlo.
                        model: Habitaciones,
                        as: 'habitacione',
                        attributes: ['id', 'numero'],
                        required: false
                    },
                    {
                        model: Cuenta,
                        required: true,
                        where: {
                            estado: { [Op.in]: [1, 10] }
                        },
                        include: [
                            {
                                model: DetalleHonorarios,
                                as: 'detalle_honorarios',
                                attributes: ['id'],
                                required: false,
                                where: { estado: 1 }
                            }
                        ]
                    }
                ],
                where: condition,
                distinct: true,
                order: ordenExpedientes(criterio, order),
                limit,
                offset
            });

            const response = getPagingData(data, page, limit);

            return res.json({
                total: response.totalItems,
                last_page: response.totalPages,
                current_page: page + 1,
                from: response.currentPage,
                to: response.totalPages,
                data: response.referido
            });

        } catch (error) {
            console.error('Error en la consulta:', error);
            return res.status(400).json({
                msg: 'Ha ocurrido un error, por favor intente más tarde'
            });
        }
    },

    async listIntensivo (req, res) {
        const getPagingData = (data, page, limit) => {
            const { count: totalItems, rows: referido } = data;

            const currentPage = page ? +page : 0;
            const totalPages = Math.ceil(totalItems / limit);

            return { totalItems, referido, totalPages, currentPage };
        };


        const getPagination = (page, size) => {
            const limit = size ? +size : 2;
            const offset = page ? page * limit : 0;

            return { limit, offset };
        };

        const busqueda=req.query.search;
        const page=req.query.page-1;
        const size=req.query.limit;
        const criterio=req.query.criterio;
        const order=req.query.order;


        const { limit, offset } = getPagination(page, size);

        var condition = busqueda 
        ? { [Op.or]: [{ nombres: { [Op.like]: `%${busqueda}%` } }], estado: { [Op.in]: [4, 94] } } 
        : { estado: { [Op.in]: [4, 94] } };

        Expediente.findAndCountAll({
            include: [
                {
                    model: Medicos,
                    as: 'medico', // Usa el alias que definiste en la relación
                    attributes: ['id', 'nombre'] // Especifica solo los atributos necesarios
                },
                {
                    model: Habitaciones,
                    as: 'habitacione', // Usa el alias correcto
                    attributes: ['id', 'numero'] // Especifica solo los atributos necesarios
                },
                {
                    model: Cuenta,
                    required: true,
                    where: {
                        estado: { [Op.in]: [1, 10] }
                    },
                    include: [
                        {
                            model: DetalleHonorarios,
                            as: 'detalle_honorarios',
                            attributes: ['id'],
                            required: false,
                            where: { estado: 1 }
                        }
                    ]
                }
            ],
            where: condition,
            order: ordenExpedientes(criterio, order), // Se asegura de que criterio y order existan
            limit,
            offset
        })
        .then(data => {
            console.log('data: ', JSON.stringify(data, null, 2));
            const response = getPagingData(data, page, limit);
        
            console.log('response: ', JSON.stringify(response, null, 2));
            res.send({
                total: response.totalItems,
                last_page: response.totalPages,
                current_page: page + 1,
                from: response.currentPage,
                to: response.totalPages,
                data: response.referido
            });
        })
        .catch(error => {
            console.error('Error en la consulta:', error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },

    async listEmergencia (req, res) {
        const getPagingData = (data, page, limit) => {
            const { count: totalItems, rows: referido } = data;

            const currentPage = page ? +page : 0;
            const totalPages = Math.ceil(totalItems / limit);

            return { totalItems, referido, totalPages, currentPage };
        };


        const getPagination = (page, size) => {
            const limit = size ? +size : 2;
            const offset = page ? page * limit : 0;

            return { limit, offset };
        };

        const busqueda=req.query.search;
        const page=req.query.page-1;
        const size=req.query.limit;
        const criterio=req.query.criterio;
        const order=req.query.order;


        const { limit, offset } = getPagination(page, size);

        var condition = busqueda 
        ? { [Op.or]: [{ nombres: { [Op.like]: `%${busqueda}%` } }], estado: { [Op.in]: [5, 95] } } 
        : { estado: { [Op.in]: [5, 95] } };

        Expediente.findAndCountAll({
            include: [
                {
                    model: Medicos,
                    as: 'medico', // Asegúrate de que el alias coincida con la relación definida
                    attributes: ['id', 'nombre']
                },
                {
                    model: Habitaciones,
                    as: 'habitacione', // Asegúrate de que el alias coincida
                    attributes: ['id', 'numero']
                },
                {
                    model: Cuenta,
                    required: true,
                    where: {
                        estado: { [Op.in]: [1, 10] }
                    },
                    include: [
                        {
                            model: DetalleHonorarios,
                            as: 'detalle_honorarios',
                            attributes: ['id'],
                            required: false,
                            where: { estado: 1 }
                        }
                    ]
                }
            ],
            where: condition,
            order: ordenExpedientes(criterio, order), // Mejor manejo de parámetros
            limit,
            offset
        })
        .then(data => {
            console.log('data: '+JSON.stringify(data))
            const response = getPagingData(data, page, limit);

            console.log('response: '+JSON.stringify(response))
            res.send({total:response.totalItems,last_page:response.totalPages, current_page: page+1, from:response.currentPage,to:response.totalPages,data:response.referido});
        })
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },
    
    async listReingreso (req, res) {
        const getPagingData = (data, page, limit) => {
            const { count: totalItems, rows: referido } = data;

            const currentPage = page ? +page : 0;
            const totalPages = Math.ceil(totalItems / limit);

            return { totalItems, referido, totalPages, currentPage };
        };


        const getPagination = (page, size) => {
            const limit = size ? +size : 2;
            const offset = page ? page * limit : 0;

            return { limit, offset };
        };

        const busqueda=req.query.search;
        const page=req.query.page-1;
        const size=req.query.limit;
        const criterio=req.query.criterio;
        const order=req.query.order;


        const { limit, offset } = getPagination(page, size);

        // Egresados de cualquier tipo (2, 6, 7, 8, 9...): todo lo que no este internado, incompleto,
        // fallecido (0) ni sea solo de laboratorio (11).
        const estado = { [Op.notIn]: [0, 1, 3, 4, 5, 10, 11, 91, 93, 94, 95] };
        const condition = { estado, ...busquedaPaciente(busqueda) };

        Expediente.findAndCountAll({ where: condition, order:[[`${criterio}`,`${order}`]],limit,offset})
        .then(data => {

        console.log('data: '+JSON.stringify(data))
        const response = getPagingData(data, page, limit);

        console.log('response: '+JSON.stringify(response))
        res.send({total:response.totalItems,last_page:response.totalPages, current_page: page+1, from:response.currentPage,to:response.totalPages,data:response.referido});
        })
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },

    changeStatus (req, res) {
        let form = req.body.form
        let status = 0
        if (form.selectedOption == 'hospi') {
            status = 1
        } else if (form.selectedOption == 'emergencia') {
            status = 5
        } else if (form.selectedOption == 'quirofano') {
            status = 3
        } else if (form.selectedOption == 'intensivo') {
            status = 4
        }
        Expediente.update(
            { estado: status },
            { where: { 
                id: form.id 
            }}
        )
        .then(marca => {
            Cuenta.update(
                { estado: status },
                { where: { 
                    id: form.id 
                }}
            )
        })
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },

    // Elimina permanentemente un expediente de emergencia (y todas sus cuentas).
    // Repone al inventario los consumos activos, borra todos los datos que dependen
    // de la cuenta y deja registro en logs_eliminacion_pacientes (quien, a quien y
    // a que hora). Se usa desde Emergencias.vue (solo cuando hay una sola cuenta).
    async delete (req, res) {
        const responsable = req.user?.user ?? req.body.user ?? null;
        const puedeConLab = [1, 3].includes(Number(req.user?.id_tipo_usuario));
        const conResultados = req.body.borrar_resultados === true && puedeConLab;
        const motivo = conResultados
            ? `${req.body.motivo || 'Sin motivo'} (se borró también su laboratorio)`.slice(-255)
            : req.body.motivo ?? null;
        const t = await db.sequelize.transaction();
        try {
            const expediente = await Expediente.findByPk(req.body.id, {
                attributes: ['id', 'expediente', 'nombres', 'apellidos'],
                transaction: t,
            });

            const cuentas = await Cuenta.findAll({
                where: { id_expediente: req.body.id },
                attributes: ['id', 'tipo', 'total'],
                transaction: t,
            });
            const idsCuentas = cuentas.map(c => c.id);
            const area = req.body.area || 'Emergencia';

            // Desde Caja (duplicados creados por error, practicas): solo expedientes sin movimientos,
            // o que solo tengan laboratorio sin cobrar si Gerencia/Administracion lo confirma.
            if (area === 'Caja') {
                if (!expediente) { await t.rollback(); return res.status(404).json({ msg: 'El expediente no existe' }); }
                const datos = (await datosDelExpediente(req.body.id, idsCuentas, t)).filter((d) => !(conResultados && d === 'laboratorio'));
                if (datos.length) {
                    await t.rollback();
                    return res.status(400).json({
                        msg: `No se puede eliminar: el expediente tiene ${datos.join(', ')}. Solo se eliminan expedientes sin movimientos.`,
                        solo_resultados: puedeConLab && datos.join() === 'laboratorio',
                    });
                }
                if (!idsCuentas.length) {
                    await LogEliminacion.create({
                        id_expediente: expediente.id, numero_expediente: expediente.expediente,
                        nombre_paciente: `${expediente.nombres} ${expediente.apellidos}`,
                        area, motivo, total_cuenta: 0, tenia_consumos: 0, created_by: responsable,
                    }, { transaction: t });
                }
            }

            // Con ingresos previos no se borra el expediente completo (se perderia su historial).
            const impide = area === 'Emergencia' && idsCuentas.length > 1
                ? 'El paciente no puede ser eliminado permanentemente ya que tiene ingresos previos en hospital'
                : await borrarDatosDelExpediente(req.body.id, idsCuentas, t, conResultados);
            if (impide) {
                await t.rollback();
                // Si lo unico que impide son los resultados, la pantalla pregunta si tambien se borran.
                return res.status(400).json({ msg: impide, solo_resultados: puedeConLab && impide.endsWith('tiene exámenes con resultados.') });
            }

            if (idsCuentas.length > 0) {
                // Reponer existencias de los consumos activos antes de borrarlos.
                const huboConsumos = await restaurarInventarioDeCuenta(idsCuentas, t);
                await borrarPagosSeguro(idsCuentas, t);

                await Promise.all([
                    DetalleHabitaciones.destroy({ where: { id_cuenta: idsCuentas }, transaction: t }),
                    Consumo.unscoped().destroy({ where: { id_cuenta: idsCuentas }, transaction: t }),
                    DetalleCuentas.destroy({ where: { id_cuenta: idsCuentas }, transaction: t }),
                    MovimientoComun.destroy({ where: { id_cuenta: idsCuentas }, transaction: t }),
                    MovimientoMedicamentos.destroy({ where: { id_cuenta: idsCuentas }, transaction: t }),
                    MovimientoQuirurgico.destroy({ where: { id_cuenta: idsCuentas }, transaction: t }),
                    DetalleHonorarios.unscoped().destroy({ where: { id_cuenta: idsCuentas }, transaction: t }),
                    DetallePagoCuentas.destroy({ where: { id_cuenta: idsCuentas }, transaction: t }),
                    RevisionConsumos.destroy({ where: { id_cuenta: idsCuentas }, transaction: t }),
                    SalaOperaciones.destroy({ where: { id_cuenta: idsCuentas }, transaction: t }),
                ]);

                // Un registro de eliminacion por cada cuenta borrada. createdAt/updatedAt
                // los maneja Sequelize (UTC); el frontend los convierte a GT-6 al mostrar.
                const nombrePaciente = expediente ? `${expediente.nombres} ${expediente.apellidos}` : null;
                for (const c of cuentas) {
                    await LogEliminacion.create({
                        id_expediente: req.body.id,
                        id_cuenta: c.id,
                        numero_expediente: expediente ? expediente.expediente : null,
                        nombre_paciente: nombrePaciente,
                        tipo_cuenta: 2,
                        area, // Emergencias.vue o Caja (Expedientes.vue)
                        motivo,
                        total_cuenta: c.total,
                        tenia_consumos: huboConsumos ? 1 : 0,
                        created_by: responsable,
                    }, { transaction: t });
                }
            }

            // Liberar la habitacion que ocupaba (o tenia reservada) el expediente borrado.
            await Habitaciones.update({ estado: 1, ocupante: null }, { where: { ocupante: req.body.id }, transaction: t });
            await Habitaciones.update({ ocupante_previo: null }, { where: { ocupante_previo: req.body.id }, transaction: t });
            await Logs.destroy({ where: { id_expediente: req.body.id }, transaction: t });
            await Cuenta.destroy({ where: { id_expediente: req.body.id }, transaction: t });
            await Expediente.destroy({ where: { id: req.body.id }, transaction: t });

            await t.commit();
            return res.status(200).send('El registro ha sido eliminado');
        } catch (error) {
            await t.rollback();
            console.log(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

    async egresoNormal(req, res) {
        const form = req.body.form;

        // Construir fecha/hora de egreso como un solo Date
        function buildFechaEgreso(fecha, hora) {
            // Egreso del formulario en GMT-6, anclado a UTC (utils/tiempo).
            return tiempo.desdeFormulario(fecha, hora);
        }

        const fechaEgreso = buildFechaEgreso(req.body.fecha, req.body.hora);

        const cuentas = await Cuenta.findAll({
            where: { id_expediente: req.body.id, estado: 1 },
            order: [['createdAt', 'DESC']],
        });

        if (cuentas.length > 0 && egresoAntesDeIngreso(fechaEgreso, tiempo.desdeFormulario(cuentas[0].fecha_ingreso, cuentas[0].hora_ingreso))) {
            return res.status(400).json({ msg: `El egreso (${req.body.fecha} ${req.body.hora}) no puede ser antes del ingreso. Revise la fecha.` });
        }

        if (cuentas.length > 0) {
            const id_cuenta = cuentas[0].id;


            // Obtener detalles de habitación incluyendo la habitación para saber el tipo de costo
            const detallesHabitacion = await DetalleHabitaciones.findAll({
                where: { id_cuenta, estado: 1 },
                attributes: ['id', 'tipo_habitacion', 'costo_base', 'ingreso', 'salida', 'id_habitacion'],
            });

            // Salida solo en las habitaciones que siguen abiertas: las cerradas por un
            // traslado conservan su hora.
            await Promise.all(
                detallesHabitacion.filter(d => !d.salida).map(d =>
                    d.update({ salida: fechaEgreso })
                )
            );

            // Cargar habitaciones relacionadas para saber si es ambulatorio
            const idsHabitacion = [...new Set(
                detallesHabitacion.map(d => d.id_habitacion).filter(Boolean)
            )];
            const habitacionesMap = {};
            if (idsHabitacion.length > 0) {
                const habitacionesData = await Habitaciones.findAll({
                    where: { id: idsHabitacion },
                    attributes: ['id', ...TARIFAS_HAB],
                });
                habitacionesData.forEach(h => { habitacionesMap[h.id] = h; });
            }

            const [
                consumos,
                consumosComunes,
                consumosMedicamentos,
                consumosAnestesicos,
                consumosQuirurgicos,
                examenes,
                salaOperaciones,
                honorarios,
            ] = await Promise.all([
                Consumo.findAll({ where: { id_cuenta }, attributes: ['subtotal'] }),
                MovimientoComun.findAll({ where: { id_cuenta, estado: 1 }, attributes: ['total'] }),
                MovimientoMedicamentos.findAll({
                    where: { id_cuenta, estado: 1 },
                    include: [{ model: Medicamento, attributes: [], where: { anestesico: { [Op.eq]: 1 } } }],
                    attributes: ['total'],
                }),
                MovimientoMedicamentos.findAll({
                    where: { id_cuenta, estado: 1 },
                    include: [{ model: Medicamento, attributes: [], where: { anestesico: { [Op.eq]: 0 } } }],
                    attributes: ['total'],
                }),
                MovimientoQuirurgico.findAll({ where: { id_cuenta, estado: 1 }, attributes: ['total'] }),
                // Los examenes son de lab_cuentas y se cobran en la caja del laboratorio:
                // no entran al total de la cuenta del hospital.
                [],
                SalaOperaciones.findAll({ where: { id_cuenta }, attributes: ['total'] }),
                Honorario.scope('conInterno').findAll({ where: { id_cuenta }, attributes: ['total'] }),
            ]);

            const sumar = (arr, campo) =>
                arr.reduce((acc, item) => acc + parseFloat(item[campo] || 0), 0);

            // Mismo cálculo que la cuenta; predomina el egreso.
            const opc = { ...(await opcionesCosto(cuentas[0])), finCuenta: fechaEgreso };
            const costoHabitacion = detallesHabitacion.reduce((acc, detalle) =>
                acc + costoDetalleHabitacion(detalle, habitacionesMap[detalle.id_habitacion] || null, opc).costo, 0);

            const costoTotal =
                sumar(consumos,             'subtotal') +
                sumar(consumosComunes,      'total')    +
                sumar(consumosMedicamentos, 'total')    +
                sumar(consumosAnestesicos,  'total')    +
                sumar(consumosQuirurgicos,  'total')    +
                sumar(salaOperaciones,      'total')    +
                sumar(honorarios,           'total')    +
                costoHabitacion;

            // Descuento validado antes del egreso (desde enfermeria): se resta del pendiente.
            await Cuenta.update({
                total: costoTotal,
                pendiente_de_pago: +(costoTotal - montoDescuento({ ...cuentas[0].get(), total: costoTotal })).toFixed(2),
                fecha_egreso: req.body.fecha || null,
                hora_egreso:  req.body.hora  || null,
            }, {
                where: { id: id_cuenta }
            });
        }

        await Expediente.update({
            estado:    req.body.estado,
            solvencia: 0
        }, {
            where: { id: req.body.id }
        });

        return res.status(200).json({ msg: 'Estado actualizado correctamente' });
    },

    async reingresoNormal(req, res) {
        try {
            const restarHoras = (fecha, horas) => {
                let nuevaFecha = new Date(fecha);
                nuevaFecha.setHours(nuevaFecha.getHours() - horas);
                return nuevaFecha;
            };

            const today = restarHoras(new Date(), 6);
            const id_expediente = req.body.id;

            // Obtener la última cuenta (la que ya existe) para saber el área del
            // paciente: si era de emergencia debe volver a emergencia (estado 5),
            // no a hospitalización (estado 1).
            const cuenta = await Cuenta.findOne({
                where: { id_expediente },
                order: [['createdAt', 'DESC']],
            });
            const esEmergencia = cuenta && cuenta.tipo_paciente === 'Emergencia';
            const estadoReingreso = esEmergencia ? 5 : 1;
            const destinoReingreso = esEmergencia ? 'Emergencia' : 'Hospitalización';

            // Reactivar expediente al área correcta. NO se toca fecha/hora_ingreso_reciente:
            // es la misma estancia y conserva la hora con la que ingresó el paciente.
            // Idempotente: solo reingresa a un paciente que esta fuera del hospital; un
            // segundo clic ya no duplica el reingreso ni el log.
            const [reactivados] = await Expediente.update(
                { estado: estadoReingreso, solvencia: 0 },
                { where: { id: id_expediente, estado: { [Op.notIn]: ESTADOS_INTERNADO } } }
            );
            if (!reactivados) {
                return res.status(409).json({ msg: 'El paciente ya fue reingresado' });
            }
            // Al reingresar desde cuentas por cobrar se reutiliza la cuenta que ya existe:
            // NO se toca su fecha_ingreso/hora_ingreso (conserva el ingreso original), pero
            // sí se limpia el egreso: al reingresar el paciente vuelve a estar activo, así que
            // la fecha/hora de egreso deben quedar en null.
            if (cuenta) {
                await cuenta.update({ estado: 1, fecha_egreso: null, hora_egreso: null });
                // La estancia continua: se reabre la ultima habitacion que el egreso cerro,
                // para que el tiempo siga corriendo desde el ingreso original.
                const abierta = await DetalleHabitaciones.findOne({ where: { id_cuenta: cuenta.id, estado: 1, salida: null } });
                const ultima = abierta ? null : await DetalleHabitaciones.findOne({
                    where: { id_cuenta: cuenta.id, estado: 1 }, order: [['ingreso', 'DESC']],
                });
                if (ultima) await ultima.update({ salida: null, updated_by: req.user?.user ?? req.body.user });
            }

            // Buscar la habitación que tenía este paciente
            const habitacion = await Habitaciones.findOne({
                where: { ocupante_previo: id_expediente }
            });

            if (habitacion) {

                // Reasignar la habitación al paciente y limpiar ocupante_previo
                await Habitaciones.update(
                    { estado: 2, ocupante: id_expediente, ocupante_previo: null },
                    { where: { id: habitacion.id } }
                );
            }

            // Log del reingreso
            await Logs.create({
                id_expediente,
                origen: 'Egresado',
                destino: destinoReingreso,
                motivo: 'Reingreso',
                id_habitacionDestino: habitacion ? habitacion.id : null,
                createdAt: new Date(),
                updatedAt: today,
                created_by: req.user?.user ?? req.body.user,
            });

            return res.status(200).json({ msg: 'El paciente ha sido reingresado correctamente' });
        } catch (error) {
            console.error(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error al reingresar al paciente' });
        }
    },

    // Reingreso desde el modulo de Reingresos (paciente egresado que ya pago en caja).
    // A diferencia de reingresoNormal, aqui NO hay cuenta previa a la cual apuntar:
    // se CREA una cuenta nueva. Ademas reactiva el expediente al area elegida, crea
    // el detalle de habitacion (cuarto) y asigna el medico. Todo en una transaccion.
    async reingresoConAsignacion(req, res) {
        const restarHoras = (fecha, horas) => {
            const nueva = new Date(fecha);
            nueva.setHours(nueva.getHours() - horas);
            return nueva;
        };
        const form = req.body.form || {};
        const id_expediente = form.id;
        const responsable = req.user?.user ?? form.user;
        // Area -> estado del expediente (mismo criterio que createFromEnfermeria).
        const estadoArea = { hospi: 1, quirofano: 3, intensivo: 4 }[form.selectedOption] || 1;

        if (!id_expediente || !form.habitacion || !form.fecha || !form.hora || !form.assignedDoctor) {
            return res.status(400).json({ msg: 'Datos incompletos: se requiere habitacion, fecha, hora y medico' });
        }
        const ing = ingresoDeFormulario(form.fecha, form.hora);
        if (!ing) {
            console.log('reingresoConAsignacion: fecha/hora invalida', { fecha: form.fecha, hora: form.hora });
            return res.status(400).json({ msg: `Fecha u hora de ingreso inválida (${form.fecha} ${form.hora})` });
        }
        form.fecha = ing.fecha;
        form.hora = ing.hora;

        const t = await db.sequelize.transaction();
        try {
            const habitacion = await Habitaciones.findOne({ where: { id: form.habitacion }, transaction: t });
            if (!habitacion) {
                await t.rollback();
                return res.status(400).json({ msg: 'La habitacion seleccionada no existe' });
            }

            // 1) Reactivar el expediente al area, con la fecha/hora de ingreso y el medico.
            //    Idempotente: solo si esta fuera del hospital; un segundo clic no crea
            //    una segunda cuenta.
            const [reactivados] = await Expediente.update({
                estado: estadoArea,
                solvencia: 0,
                fecha_ingreso_reciente: form.fecha,
                hora_ingreso_reciente: form.hora,
                id_medico: form.assignedDoctor
            }, { where: { id: id_expediente, estado: { [Op.notIn]: ESTADOS_INTERNADO } }, transaction: t });
            if (!reactivados) {
                await t.rollback();
                return res.status(409).json({ msg: 'El paciente ya fue reingresado' });
            }

            // Cuenta anterior aun por cobrar (p. ej. seguro que tarda en pagar): pasa a cuenta
            // parcial (10) y se cobra en Cuentas parciales por cobrar; la nueva queda activa.
            await Cuenta.update(
                { estado: 10, updated_by: responsable },
                { where: { id_expediente, estado: 1, fecha_egreso: { [Op.ne]: null } }, transaction: t }
            );

            // 2) Crear una cuenta NUEVA (no se reutiliza la anterior).
            const nuevaCuenta = await Cuenta.create({
                numero: 1,
                fecha_ingreso: form.fecha,
                hora_ingreso: form.hora,
                motivo: form.motivo || 'Reingreso',
                descripcion: null,
                otros: null,
                total: 0.0,
                id_expediente: id_expediente,
                estado: 1,
                descuento: 0.0,
                solicitud_descuento: 3,
                tipo_paciente: resolverCategoria(form),
                created_by: responsable
            }, { transaction: t });
            await nuevaCuenta.update({ numero: nuevaCuenta.id }, { transaction: t });
            await cobrarPorIngreso(req.user?.user, nuevaCuenta, t);

            // 3) Detalle de habitacion (cuarto) sobre la cuenta nueva.
            //    Costo segun tipo de paciente / estudio (igual que asignarHabitacion).
            const costo = costoPorCategoria(habitacion, resolverCategoria(form));
            await DetalleHabitaciones.create({
                id_cuenta: nuevaCuenta.id,
                tipo_habitacion: habitacion.tipo,
                id_habitacion: habitacion.id,
                estado: 1,
                costo_base: costo,
                ingreso: ing.ingreso,
                salida: null,
                createdAt: new Date(),
                updatedAt: restarHoras(new Date(), 6),
                created_by: responsable
            }, { transaction: t });

            // 4) Liberar el cuarto anterior de este paciente y ocupar el nuevo.
            await Habitaciones.update({ estado: 1, ocupante: null }, { where: { ocupante: id_expediente }, transaction: t });
            await Habitaciones.update({ estado: 2, ocupante: id_expediente }, { where: { id: form.habitacion }, transaction: t });

            // 5) Log del reingreso.
            const destino = { hospi: 'Hospitalización', quirofano: 'Quirófano', intensivo: 'Cuidados Intensivos' }[form.selectedOption] || 'Hospitalización';
            await Logs.create({
                id_expediente,
                origen: 'Egresado',
                destino,
                motivo: 'Reingreso',
                id_habitacionDestino: form.habitacion,
                createdAt: new Date(),
                updatedAt: restarHoras(new Date(), 6),
                created_by: responsable
            }, { transaction: t });

            await t.commit();
            return res.status(200).json({ msg: 'El paciente ha sido reingresado correctamente', id_cuenta: nuevaCuenta.id });
        } catch (error) {
            await t.rollback();
            console.error(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error al reingresar al paciente' });
        }
    },

    async egresoEmergencia(req, res) {
        const { id, fecha, hora, user } = req.body;
        const { motivo, diagnostico, tratamiento, observaciones, observaciones_emergencia } = req.body.egreso || {};
        if (!fecha || !hora) {
            return res.status(400).json({ msg: 'Ingrese la fecha y la hora de egreso' });
        }
 
        try {
            // 1. Obtener la cuenta activa del expediente
            const cuenta = await Cuenta.findOne({
                where: { id_expediente: id, estado: 1 },
                order: [['createdAt', 'DESC']],
            });
 
            if (!cuenta) {
                return res.status(404).json({ msg: 'No se encontró cuenta activa para este expediente' });
            }
 
            const id_cuenta = cuenta.id;
 
 
            // 3. Costo de habitación tipo Emergencia: costo_base (primeras 2h) + tarifa por
            //    cada hora adicional. La tarifa/hora es editable en el registro "Emergencia"
            //    del menú de habitaciones (costo_ambulatorio). Las horas se miden del ingreso
            //    REAL de la cuenta al egreso, ambos anclados igual (tiempo.desdeFormulario)
            //    para no depender de la zona del proceso ni de un detalle.ingreso desfasado.
            const emergRoom = await Habitaciones.findOne({
                where: { tipo: 'Emergencia' },
                attributes: ['costo_ambulatorio'],
            });
            const tarifaHoraExtra = emergRoom ? parseFloat(emergRoom.costo_ambulatorio) : 25;

            const detallesHabitacion = await DetalleHabitaciones.findAll({
                where: { id_cuenta, estado: 1 },
                attributes: ['tipo_habitacion', 'costo_base'],
            });

            const salidaDatetime  = tiempo.desdeFormulario(fecha, hora);
            const ingresoDatetime = tiempo.desdeFormulario(cuenta.fecha_ingreso, cuenta.hora_ingreso);
            if (egresoAntesDeIngreso(salidaDatetime, ingresoDatetime)) {
                return res.status(400).json({ msg: `El egreso (${fecha} ${hora}) no puede ser antes del ingreso. Revise la fecha.` });
            }
            const horasTotales = (salidaDatetime - ingresoDatetime) / (1000 * 60 * 60);
            const horasExtra   = Math.ceil(Math.max(horasTotales - 2, 0)); // hora o fracción

            let costoEmergencia = 0;
            for (const detalle of detallesHabitacion) {
                if (detalle.tipo_habitacion === 'Emergencia') {
                    costoEmergencia += parseFloat(detalle.costo_base) + (horasExtra * tarifaHoraExtra);
                }
            }
 
            // 4. Recolectar todos los consumos en paralelo
            const [
                consumos,
                consumosComunes,
                consumosMedicamentos,
                consumosAnestesicos,
                consumosQuirurgicos,
                examenes,
                honorarios,
            ] = await Promise.all([
                Consumo.findAll({ where: { id_cuenta }, attributes: ['subtotal'] }),
                MovimientoComun.findAll({ where: { id_cuenta, estado: 1 }, attributes: ['total'] }),
                MovimientoMedicamentos.findAll({
                    where: { id_cuenta, estado: 1 },
                    include: [{ model: Medicamento, attributes: [], where: { anestesico: { [Op.eq]: 1 } }, required: true }],
                    attributes: ['total'],
                }),
                MovimientoMedicamentos.findAll({
                    where: { id_cuenta, estado: 1 },
                    include: [{ model: Medicamento, attributes: [], where: { anestesico: { [Op.eq]: 0 } }, required: true }],
                    attributes: ['total'],
                }),
                MovimientoQuirurgico.findAll({ where: { id_cuenta, estado: 1 }, attributes: ['total'] }),
                // Los examenes son de lab_cuentas y se cobran en la caja del laboratorio:
                // no entran al total de la cuenta del hospital.
                [],
                Honorario.scope('conInterno').findAll({ where: { id_cuenta }, attributes: ['total'] }),
            ]);
 
            const sumar = (arr, campo) =>
                arr.reduce((acc, item) => {
                    const val = parseFloat(item[campo]);
                    return acc + (isNaN(val) ? 0 : val);
                }, 0);
 
            const costoTotal =
                costoEmergencia                         +
                sumar(consumos,             'subtotal') +
                sumar(consumosComunes,      'total')    +
                sumar(consumosMedicamentos, 'total')    +
                sumar(consumosAnestesicos,  'total')    +
                sumar(consumosQuirurgicos,  'total')    +
                sumar(honorarios,           'total');
 
            // 5. Actualizar Cuenta: totales + campos clínicos del egreso + fecha/hora de salida
            await Cuenta.update({
                total:             costoTotal,
                pendiente_de_pago: +(costoTotal - montoDescuento({ ...cuenta.get(), total: costoTotal })).toFixed(2),
                fecha_egreso:      fecha ?? null,
                hora_egreso:       hora  ?? null,
                motivo:            motivo        ?? cuenta.motivo,
                descripcion:       diagnostico   ?? cuenta.descripcion,
                otros:             tratamiento   ?? cuenta.otros,
                motivo_egreso:     observaciones ?? cuenta.motivo_egreso,
                observaciones_emergencia, // undefined: se queda la que ya tenia
                updated_by:        user,
            }, {
                where: { id: id_cuenta }
            });
 
            // 6. Registrar salida en detalle_habitaciones si aún no tiene
            await DetalleHabitaciones.update(
                { salida: salidaDatetime, updated_by: user },
                { where: { id_cuenta, estado: 1, salida: null } }
            );
 
            // 7. Actualizar Expediente: estado de egreso (7 alta medica por defecto; la caja
            //    puede indicar 0 fallecido, 8 contraindicado, 9 referido) y solvencia 0
            const estadoEgreso = [0, 7, 8, 9].includes(Number(req.body.estado)) ? Number(req.body.estado) : 7;
            await Expediente.update({
                estado:     estadoEgreso,
                solvencia:  0,
                updated_by: user,
            }, {
                where: { id }
            });
 
            return res.status(200).json({ msg: 'Egreso de emergencia registrado correctamente' });
 
        } catch (error) {
            console.error('Error en egresoEmergencia:', error);
            return res.status(500).json({ msg: 'Error al procesar el egreso de emergencia', error: error.message });
        }
    },

    async listEmergenciaHistorial(req, res) {
        return clasificarHistorial(req, res, true);
    },

    async listPacientesHistorial(req, res) {
        return clasificarHistorial(req, res, false);
    },

    async listPacientesActivos(req, res) {
        const getPagingData = (data, page, limit) => {
            const { count: totalItems, rows: referido } = data;
            const currentPage = page ? +page : 0;
            const totalPages = Math.ceil(totalItems / limit);
            return { totalItems, referido, totalPages, currentPage };
        };

        const getPagination = (page, size) => {
            const limit = size ? +size : 10;
            const offset = page ? page * limit : 0;
            return { limit, offset };
        };

        const busqueda = req.query.search;
        const page = req.query.page - 1;
        const size = req.query.limit;
        const criterio = req.query.criterio;
        const order = req.query.order;
        const { limit, offset } = getPagination(page, size);

        try {
            const whereExpediente = busqueda
                ? { [Op.or]: [{ nombres: { [Op.like]: `%${busqueda}%` } }, { apellidos: { [Op.like]: `%${busqueda}%` } }], estado: { [Op.in]: ESTADOS_ACTIVOS_HISTORIAL } }
                : { estado: { [Op.in]: ESTADOS_ACTIVOS_HISTORIAL } };
            Object.assign(whereExpediente, await filtroTipoPaciente(req.query.tipo));

            const { count, rows } = await Expediente.findAndCountAll({
                where: whereExpediente,
                include: [
                    {
                        model: Medicos,
                        as: 'medico',
                        attributes: ['id', 'nombre']
                    }
                ],
                order: [[criterio || 'id', order || 'DESC']],
                limit,
                offset
            });

            // Habitacion que ocupa cada paciente (caja informa a las visitas).
            const habs = rows.length ? await Habitaciones.findAll({ where: { ocupante: rows.map((r) => r.id) }, attributes: ['ocupante', 'numero'] }) : [];
            const filas = rows.map((r) => ({ ...r.toJSON(), habitacion: (habs.find((h) => h.ocupante === r.id) || {}).numero ?? null }));
            const response = getPagingData({ count, rows: filas }, page, limit);

            res.send({
                total: response.totalItems,
                last_page: response.totalPages,
                current_page: page + 1,
                from: response.currentPage,
                to: response.totalPages,
                data: response.referido
            });
        } catch (error) {
            console.log(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

    async getCuentasExpediente(req, res) {
        const { id } = req.params; // id_expediente

        try {
            const cuentas = await Cuenta.findAll({
                where: { id_expediente: id },
                attributes: ['id', 'numero', 'tipo', 'fecha_ingreso', 'fecha_egreso', 'estado'],
                order: [['createdAt', 'ASC']],
            });

            const cuentasLab = await Cuenta_Lab.findAll({
                where: { id_expediente: id },
                attributes: ['id', 'numero', 'estado'],
                order: [['createdAt', 'ASC']],
            });

            return res.status(200).json({ cuentas, cuentasLab });
        } catch (error) {
            console.error('Error al obtener las cuentas del expediente:', error);
            return res.status(500).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

    // SOLO GERENCIA (rol 1). Corrige la fecha/hora de ingreso ACTUAL de un paciente
    // (para casos de error de digitacion). Actualiza los tres lugares que la usan:
    // expediente (fecha/hora_ingreso_reciente), la cuenta activa (fecha/hora_ingreso)
    // y el detalle de habitacion activo (ingreso), para que el cobro de habitacion
    // siga siendo consistente.
    async editarIngresoActual(req, res) {
        const { id_expediente, fecha, hora, user, user_type } = req.body;
        // Gerencia, admin, enfermeria (9, 10) y medicos internos (11).
        if (![1, 3, 9, 10, 11].includes(parseInt(user_type))) {
            return res.status(403).json({ msg: 'No tiene permiso para editar la fecha de ingreso' });
        }
        if (!id_expediente || !fecha || !hora) {
            return res.status(400).json({ msg: 'Datos incompletos: se requiere expediente, fecha y hora' });
        }
        const ing = ingresoDeFormulario(fecha, hora);
        if (!ing) {
            return res.status(400).json({ msg: `Fecha u hora de ingreso inválida (${fecha} ${hora})` });
        }

        const t = await db.sequelize.transaction();
        try {
            const cuenta = await Cuenta.findOne({
                where: { id_expediente },
                order: [['createdAt', 'DESC']],
                transaction: t,
            });
            if (!cuenta) {
                await t.rollback();
                return res.status(404).json({ msg: 'No se encontró una cuenta para este paciente' });
            }

            await Expediente.update(
                { fecha_ingreso_reciente: fecha, hora_ingreso_reciente: hora, ...(req.body.id_medico ? { id_medico: req.body.id_medico } : {}), updated_by: user },
                { where: { id: id_expediente }, transaction: t }
            );

            // Correccion de habitacion del ingreso actual (no es traslado): el detalle abierto
            // pasa a la nueva habitacion desde su mismo ingreso, con la tarifa de la nueva.
            const id_habitacion = Number(req.body.id_habitacion) || null;
            const abierto = id_habitacion && await DetalleHabitaciones.findOne({
                where: { id_cuenta: cuenta.id, estado: 1, salida: null },
                transaction: t,
            });
            // Trasladado de Emergencia y aun sin habitacion: se le asigna desde la hora de ingreso del
            // formulario (antes se ignoraba la elegida, respondia "actualizado" y no se cobraba).
            const sinHabitacion = id_habitacion && !abierto && !(await DetalleHabitaciones.count({ where: { id_cuenta: cuenta.id, estado: 1 }, transaction: t }));
            if (id_habitacion && !sinHabitacion && (!abierto || abierto.tipo_habitacion === 'Emergencia')) {
                await t.rollback();
                return res.status(409).json({ msg: 'El paciente no tiene una habitación abierta que corregir: asígnela desde "Asignar habitación"' });
            }
            if (sinHabitacion || (abierto && abierto.id_habitacion !== id_habitacion)) {
                const nueva = await Habitaciones.findOne({
                    where: { id: id_habitacion, [Op.or]: [{ estado: 1, ocupante: null }, { ocupante: id_expediente }] },
                    transaction: t, lock: t.LOCK.UPDATE
                });
                if (!nueva) {
                    await t.rollback();
                    return res.status(409).json({ msg: 'La habitación elegida ya no está disponible' });
                }
                await Habitaciones.update({ estado: 1, ocupante: null }, { where: { ocupante: id_expediente }, transaction: t });
                await nueva.update({ estado: 2, ocupante: id_expediente }, { transaction: t });
                const datos = {
                    id_habitacion: nueva.id,
                    tipo_habitacion: nueva.tipo,
                    costo_base: costoPorCategoria(nueva, cuenta.tipo_paciente) ?? nueva.costo_diario,
                    updated_by: user,
                };
                if (abierto) await abierto.update(datos, { transaction: t });
                else await DetalleHabitaciones.create({ ...datos, id_cuenta: cuenta.id, estado: 1, ingreso: ing.ingreso, salida: null, created_by: user }, { transaction: t });
            }

            await cuenta.update({ fecha_ingreso: fecha, hora_ingreso: hora, updated_by: user }, { transaction: t });

            // El ingreso del paciente es el del PRIMER detalle de habitacion de la cuenta
            // (los siguientes son traslados). Antes solo se tocaba el detalle sin salida,
            // y si ya habia egreso la cuenta cambiaba pero la habitacion seguia cobrando
            // desde la fecha vieja.
            const primerDetalle = await DetalleHabitaciones.findOne({
                where: { id_cuenta: cuenta.id, estado: 1 },
                order: [['ingreso', 'ASC']],
                transaction: t,
            });
            if (primerDetalle) {
                // Mismo formato que reingreso/asignacion.
                await primerDetalle.update({ ingreso: ing.ingreso, updated_by: user }, { transaction: t });
            }

            // Cambio de categoría del paciente (Hospitalización / Ambulatorio / Estudio de
            // sueño / Quimioterapia): ajusta tipo_paciente y el costo_base de la habitación
            // al costo que corresponde, para que el cobro posterior sea el correcto.
            if (req.body.tipo_paciente !== undefined || req.body.estudioDeSueno !== undefined) {
                const categoria = resolverCategoria(req.body);
                const detalle = await DetalleHabitaciones.findOne({
                    where: { id_cuenta: cuenta.id, estado: 1, salida: null },
                    transaction: t,
                });
                // Emergencia no tiene categoria: su costo es el derecho de emergencia por horas.
                if (detalle && detalle.tipo_habitacion === 'Emergencia') {
                    await t.commit();
                    return res.status(200).json({ msg: 'La fecha y hora de ingreso se actualizaron correctamente' });
                }
                if (detalle && detalle.id_habitacion) {
                    const habitacion = await Habitaciones.findByPk(detalle.id_habitacion, { transaction: t });
                    if (habitacion) {
                        await detalle.update(
                            { costo_base: costoPorCategoria(habitacion, categoria), updated_by: user },
                            { transaction: t }
                        );
                    }
                }
                await cuenta.update({ tipo_paciente: categoria, updated_by: user }, { transaction: t });
                // Con el paciente ya egresado (sin habitacion abierta) el total no se toca.
                if (detalle) await ajustarPorTipo(cuenta.id, categoria, user, t);
            }

            await t.commit();
            return res.status(200).json({ msg: 'La fecha y hora de ingreso se actualizaron correctamente' });
        } catch (error) {
            await t.rollback();
            console.log(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

    // Guarda los datos de facturacion del paciente (nombre y NIT). Se usa al generar
    // el recibo provisional de emergencia cuando el expediente aun no los tiene.
    async updateFactura(req, res) {
        const { id, nombre_factura, nit_factura, user } = req.body;
        if (!id) {
            return res.status(400).json({ msg: 'Falta el expediente' });
        }
        try {
            await Expediente.update(
                { nombre_factura: nombre_factura ?? null, nit_factura: nit_factura ?? null, updated_by: user },
                { where: { id } }
            );
            return res.status(200).json({ msg: 'Datos de facturación actualizados' });
        } catch (error) {
            console.log(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

    // SOLO GERENCIA (rol 1). Elimina el reingreso/hospitalizacion ACTUAL de un
    // paciente (caso de error, ej. hora de ingreso mal registrada): saca al paciente
    // del hospital sin cobrar nada. Repone al inventario los consumos activos, borra
    // todos los datos que dependen de la cuenta, libera la habitacion, deja el
    // expediente como egresado y registra la eliminacion en logs_eliminacion_pacientes.
    async eliminarCuentaActual(req, res) {
        const { id_expediente, user, user_type, motivo } = req.body;
        if (parseInt(user_type) !== 1) {
            return res.status(403).json({ msg: 'Solo gerencia puede eliminar la cuenta actual' });
        }
        if (!id_expediente) {
            return res.status(400).json({ msg: 'Datos incompletos: se requiere expediente' });
        }

        const t = await db.sequelize.transaction();
        try {
            const cuenta = await Cuenta.findOne({
                where: { id_expediente },
                order: [['createdAt', 'DESC']],
                transaction: t,
            });
            if (!cuenta) {
                await t.rollback();
                return res.status(404).json({ msg: 'No se encontró una cuenta activa para este paciente' });
            }

            const expediente = await Expediente.findByPk(id_expediente, {
                attributes: ['id', 'expediente', 'nombres', 'apellidos', 'estado'],
                transaction: t,
            });
            // El area del paciente se determina por expediente.estado (cuenta.tipo no se
            // usa en el sistema y siempre queda en 1). Cualquier area activa (1/3/4/5 y 9x):
            // Gerencia elimina desde su panel a pacientes de todas las areas.
            if (!expediente || !ESTADOS_ACTIVOS_HISTORIAL.includes(expediente.estado)) {
                await t.rollback();
                return res.status(400).json({ msg: 'El paciente no está actualmente hospitalizado' });
            }

            const idsCuentas = [cuenta.id];
            const huboConsumos = await restaurarInventarioDeCuenta(idsCuentas, t);
            await borrarPagosSeguro(idsCuentas, t);

            await Promise.all([
                DetalleHabitaciones.destroy({ where: { id_cuenta: idsCuentas }, transaction: t }),
                Consumo.unscoped().destroy({ where: { id_cuenta: idsCuentas }, transaction: t }),
                DetalleCuentas.destroy({ where: { id_cuenta: idsCuentas }, transaction: t }),
                MovimientoComun.destroy({ where: { id_cuenta: idsCuentas }, transaction: t }),
                MovimientoMedicamentos.destroy({ where: { id_cuenta: idsCuentas }, transaction: t }),
                MovimientoQuirurgico.destroy({ where: { id_cuenta: idsCuentas }, transaction: t }),
                DetalleHonorarios.unscoped().destroy({ where: { id_cuenta: idsCuentas }, transaction: t }),
                DetallePagoCuentas.destroy({ where: { id_cuenta: idsCuentas }, transaction: t }),
                RevisionConsumos.destroy({ where: { id_cuenta: idsCuentas }, transaction: t }),
                SalaOperaciones.destroy({ where: { id_cuenta: idsCuentas }, transaction: t }),
            ]);

            await cuenta.destroy({ transaction: t });

            // Liberar la habitacion que ocupaba el paciente (mismo patron que el egreso).
            await Habitaciones.update(
                { estado: 1, ocupante: null, ocupante_previo: id_expediente },
                { where: { ocupante: id_expediente }, transaction: t }
            );

            // Dejar el expediente como egresado (7). Se borró la cuenta y todos sus
            // cargos, así que el paciente no debe nada: queda solvente (1) para poder
            // reingresarlo después.
            await Expediente.update(
                { estado: 7, solvencia: 1, updated_by: user },
                { where: { id: id_expediente }, transaction: t }
            );

            // createdAt/updatedAt los maneja Sequelize (UTC); el frontend los convierte a GT-6.
            await LogEliminacion.create({
                id_expediente,
                id_cuenta: cuenta.id,
                numero_expediente: expediente ? expediente.expediente : null,
                nombre_paciente: `${expediente.nombres} ${expediente.apellidos}`,
                tipo_cuenta: 1,
                area: { 1: 'Hospitalización', 3: 'Quirófano', 4: 'Intensivo', 5: 'Emergencia' }[expediente.estado % 90] || 'Hospitalización',
                motivo: motivo ?? null,
                total_cuenta: cuenta.total,
                tenia_consumos: huboConsumos ? 1 : 0,
                created_by: user,
            }, { transaction: t });

            await t.commit();
            return res.status(200).json({ msg: 'La cuenta actual del paciente ha sido eliminada correctamente' });
        } catch (error) {
            await t.rollback();
            console.log(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

    // Listado paginado (vuetable) de las eliminaciones de cuentas de pacientes, para
    // la pestaña "Historial eliminaciones" del panel de gerencia.
    async listEliminaciones(req, res) {
        const getPagingData = (data, page, limit) => {
            const { count: totalItems, rows: referido } = data;
            const currentPage = page ? +page : 0;
            const totalPages = Math.ceil(totalItems / limit);
            return { totalItems, referido, totalPages, currentPage };
        };
        const getPagination = (page, size) => {
            const limit = size ? +size : 10;
            const offset = page ? page * limit : 0;
            return { limit, offset };
        };

        const busqueda = req.query.search;
        const page = req.query.page - 1;
        const size = req.query.limit;
        const criterio = req.query.criterio;
        const order = req.query.order;
        const { limit, offset } = getPagination(page, size);

        const condition = busqueda
            ? { [Op.or]: [
                { nombre_paciente: { [Op.like]: `%${busqueda}%` } },
                { numero_expediente: { [Op.like]: `%${busqueda}%` } },
                { created_by: { [Op.like]: `%${busqueda}%` } },
                { area: { [Op.like]: `%${busqueda}%` } },
            ] }
            : {};

        try {
            const data = await LogEliminacion.findAndCountAll({
                where: condition,
                order: [[criterio || 'createdAt', order || 'DESC']],
                limit,
                offset,
            });
            const response = getPagingData(data, page, limit);
            return res.send({
                total: response.totalItems,
                last_page: response.totalPages,
                current_page: page + 1,
                from: response.currentPage,
                to: response.totalPages,
                data: response.referido,
            });
        } catch (error) {
            console.log(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

    // Cambia si un expediente es "de seguro" (en cualquier momento del ciclo). Cuando
    // es_seguro = 1, su deuda aparece en "Seguros por cobrar" y NO en "Cuentas por cobrar".
    async setSeguro(req, res) {
        const { id, es_seguro, user } = req.body;
        if (!id || (parseInt(es_seguro) !== 0 && parseInt(es_seguro) !== 1)) {
            return res.status(400).json({ msg: 'Datos inválidos: se requiere expediente y es_seguro (0/1)' });
        }
        try {
            await Expediente.update(
                { es_seguro: parseInt(es_seguro), updated_by: user },
                { where: { id } }
            );
            return res.status(200).json({ msg: 'El expediente se actualizó correctamente', es_seguro: parseInt(es_seguro) });
        } catch (error) {
            console.log(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    }
};

