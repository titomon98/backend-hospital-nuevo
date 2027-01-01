'use strict'
const Sequelize     = require('sequelize');
const moment = require('moment');
const db = require("../../models");
const tiempo = require("../../utils/tiempo");
const { montoDescuento } = require("../../utils/descuento");
const Logs = db.log_traslados;
const Consumo = db.consumos;
const Servicio = db.servicios;
const Cuenta = db.cuentas;
const Expediente = db.expedientes;
const Habitaciones = db.habitaciones;
const DetalleHabitaciones = db.detalle_habitaciones;

const Honorario = db.detalle_honorarios
const Medico = db.medicos

const MovimientoComun = db.detalle_consumo_comunes;
const Comun = db.comunes;

const MovimientoMedicamentos = db.detalle_consumo_medicamentos;
const Medicamento = db.medicamentos;

const MovimientoQuirurgico = db.detalle_consumo_quirugicos;
const Quirurgico = db.quirurgicos;

const Examenes = db.examenes_realizados;
const ExamenAlmacenado = db.examenes_almacenados;
const Cuenta_Lab = db.lab_cuentas;

const SalaOperaciones = db.servicio_sala_operaciones;
const Categoria = db.categoria_sala_operaciones;

const DetallePersonal = db.detalle_personals;
const Personal = db.personals;

const Op = db.Sequelize.Op;

// Cálculo de días según reglas de corte a las 2PM
function calcularDiasHabitacion(ingreso, fechaSalida) {
    // Anclado a UTC para no depender de la zona del proceso (ver utils/tiempo).
    const fechaIngreso = tiempo.ingresoDesdeBD(ingreso);

    const minutosIngreso = fechaIngreso.getUTCHours() * 60 + fechaIngreso.getUTCMinutes();
    const MIN_7AM = 7  * 60;
    const MIN_2PM = 14 * 60;

    let dias = 0;

    const primerCorte2PM = new Date(fechaIngreso);
    primerCorte2PM.setUTCHours(14, 0, 0, 0);

    if (minutosIngreso < MIN_7AM) {
        dias += 1;
    } else if (minutosIngreso < MIN_2PM) {
        // sin cargo extra
    } else {
        dias += 1;
        primerCorte2PM.setUTCDate(primerCorte2PM.getUTCDate() + 1);
    }

    if (fechaSalida > primerCorte2PM) {
        const diffMs   = fechaSalida - primerCorte2PM;
        const periodos = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
        dias += periodos;
    }

    return Math.max(dias, 1);
}

// Costo de la habitacion segun la categoria del paciente (cuentas.tipo_paciente).
// undefined si la categoria no tiene tarifa propia (Emergencia, cuentas viejas sin categoria).
const costoPorCategoria = (habitacion, categoria) => ({
    'Ambulatorio': habitacion.costo_ambulatorio,
    'Estudio de sueño': habitacion.costo_estudio_de_sueno,
    'Quimioterapia': habitacion.costo_quimioterapia,
    'Hospitalización': habitacion.costo_diario,
})[categoria];
const TARIFAS_HAB = ['costo_diario', 'costo_ambulatorio', 'costo_estudio_de_sueno', 'costo_quimioterapia'];

// ¿El detalle se cobra como ambulatorio (por horas)? Manda la categoria de la cuenta:
// comparar solo el precio fallaba al cambiar la tarifa de la habitacion, o si quimioterapia
// cuesta lo mismo que ambulatorio. El precio decide en cuentas sin categoria y en estancias
// anteriores de la misma cuenta cobradas con otra tarifa.
function esDetalleAmbulatorio(costoBase, hab, categoria) {
    const cuesta = (v) => Math.abs(parseFloat(v) - costoBase) < 0.01;
    const precioAmbulatorio = !!hab && cuesta(hab.costo_ambulatorio);
    if (categoria === 'Ambulatorio') return precioAmbulatorio || !(hab && cuesta(hab.costo_diario));
    return precioAmbulatorio && !cuesta(costoPorCategoria(hab, categoria));
}

// Costo de un detalle de habitación.
// - Emergencia: costo_base cubre 2 horas; luego tarifa de emergencia por hora o
//   fracción (igual que egresoEmergencia).
// - Ambulatorio (ver esDetalleAmbulatorio): costo_base cubre
//   6 horas, luego Q50 por hora o fracción.
// - Resto: por días (corte 2 PM).
// El tiempo corre hasta la salida del detalle (traslado), pero nunca después del
// egreso de la cuenta (opciones.finCuenta): predomina el egreso. Sin ninguno, hasta ahora.
function costoDetalleHabitacion(detalle, hab, opciones = {}) {
    const costoBase = parseFloat(detalle.costo_base || 0);
    const salida = detalle.salida ? tiempo.desdeBD(detalle.salida) : null;
    const egreso = opciones.finCuenta || null;
    const fin = salida && egreso ? (salida < egreso ? salida : egreso) : (salida || egreso || tiempo.ahora());
    const ingreso = tiempo.ingresoDesdeBD(detalle.ingreso);
    const diffHoras = (fin - ingreso) / (1000 * 60 * 60);
    if (detalle.tipo_habitacion === 'Emergencia') {
        const tarifa = opciones.tarifaEmergencia ?? 25;
        const horasExtra = Math.ceil(Math.max(0, diffHoras - 2));
        return { costo: costoBase + horasExtra * tarifa, cantidad: 1, nota: `emergencia, ${horasExtra} hora(s) extra a Q${tarifa}` };
    }
    if (esDetalleAmbulatorio(costoBase, hab, opciones.tipoPaciente)) {
        const horasExtra = Math.ceil(Math.max(0, diffHoras - 6));
        return { costo: costoBase + (horasExtra * 50), cantidad: 1, nota: `ambulatorio, ${horasExtra} hora(s) extra a Q50` };
    }
    const dias = calcularDiasHabitacion(detalle.ingreso, fin);
    return { costo: costoBase * dias, cantidad: dias, nota: `${dias} día(s)` };
}

// Opciones de cálculo para una cuenta: fin del tiempo (egreso), categoría y tarifa de emergencia.
async function opcionesCosto(cuenta) {
    const emergRoom = await Habitaciones.findOne({ where: { tipo: 'Emergencia' }, attributes: ['costo_ambulatorio'] });
    return {
        finCuenta: cuenta && cuenta.fecha_egreso ? tiempo.desdeFormulario(cuenta.fecha_egreso, cuenta.hora_egreso) : null,
        tipoPaciente: cuenta ? cuenta.tipo_paciente : null,
        tarifaEmergencia: emergRoom ? parseFloat(emergRoom.costo_ambulatorio) : 25,
    };
}

// Servicios de oxigeno (por hora o por cilindro), por descripcion del servicio.
const esOxigeno = (c) => ((c.servicio && c.servicio.descripcion) || c.descripcion || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes('oxig');

// Laboratorio de la admision: cuentas de laboratorio del expediente, pagadas o no,
// desde su ingreso mas reciente. Mismo criterio en el desglose de cobro y la Cuenta Total.
async function labsDeAdmision(id_expediente) {
    const exp = await Expediente.findByPk(id_expediente, { attributes: ['fecha_ingreso_reciente'] });
    const desde = exp && exp.fecha_ingreso_reciente;
    return Cuenta_Lab.findAll({
        where: { id_expediente, estado: { [Op.in]: [0, 1] }, ...(desde ? { createdAt: { [Op.gte]: desde } } : {}) },
    });
}

// Fechas para reportes, en hora de Guatemala. createdAt e ingreso de habitación se
// guardan en UTC real; salida de habitación ya es hora GT (ver utils/tiempo).
const fmtUTC = (d) => (d ? moment.utc(d).utcOffset(-360).format('DD/MM/YYYY HH:mm') : '');
const fmtGT  = (d) => (d ? moment.utc(d).format('DD/MM/YYYY HH:mm') : '');
const ESTADOS_DENTRO = [1, 3, 4, 5, 91, 93, 94, 95];
const ESTADO_CUENTA = { 1: 'ABIERTA', 10: 'CUENTA PARCIAL PENDIENTE DE PAGO', 0: 'CERRADA' };

// Los Q25 del medico interno se guardan con los honorarios, pero son un gasto de hospital.
const esInterno = (h) => h.descripcion === 'pago a medico interno por emergencia';
const separarInterno = (honorarios) => {
    const internos = honorarios.filter(esInterno);
    return {
        honorariosNormales: honorarios.filter(h => !esInterno(h)),
        EmergenciasMedicoInterno: internos.reduce((acc, h) => acc + (parseFloat(h.total) || 0), 0),
        medicoInterno: internos.map(h => h.medico?.nombre).filter(Boolean).join(', '),
    };
};

// Barrido de TODO lo cargado a una cuenta, una fila por cargo, con fecha y hora.
// Mismos filtros que getDataSumario, para que el total coincida con la cuenta.
// Cada item trae los datos de su seccion del Excel (clase, habitacion, sala...).
const SERVICIOS_PERSONAL_SALA = [9, 10, 11, 12, 13, 14]; // igual que esServicioPersonal del frontend
async function itemsDeCuenta(id_cuenta) {
    const opc = await opcionesCosto(await Cuenta.findByPk(id_cuenta, { attributes: ['fecha_egreso', 'hora_egreso', 'tipo_paciente'] }));
    const conClase = (model, attrs) => [{ model, attributes: attrs, include: [{ model: db.presentaciones, attributes: ['nombre'] }] }];
    const [servicios, comunes, medicamentos, quirurgicos, sala, honorarios, detalles] = await Promise.all([
        Consumo.findAll({ where: { id_cuenta }, include: [{ model: Servicio, attributes: ['id', 'descripcion', 'precio'] }] }),
        MovimientoComun.findAll({ where: { id_cuenta, estado: 1 }, include: conClase(Comun, ['nombre']) }),
        MovimientoMedicamentos.findAll({ where: { id_cuenta, estado: 1 }, include: [{ ...conClase(Medicamento, ['nombre', 'anestesico'])[0], required: true }] }),
        MovimientoQuirurgico.findAll({ where: { id_cuenta, estado: 1 }, include: [...conClase(Quirurgico, ['nombre']), { model: db.paquetes, attributes: ['nombre'] }] }),
        SalaOperaciones.findAll({ where: { id_cuenta }, include: [{ model: Categoria, attributes: ['categoria'] }] }),
        Honorario.scope('conInterno').findAll({ where: { id_cuenta }, include: [{ model: Medico, attributes: ['nombre'] }] }),
        DetalleHabitaciones.findAll({ where: { id_cuenta, estado: 1 }, order: [['ingreso', 'ASC']] }),
    ]);

    const idsHab = [...new Set(detalles.map(d => d.id_habitacion).filter(Boolean))];
    const habs = idsHab.length ? await Habitaciones.findAll({ where: { id: idsHab }, attributes: ['id', 'numero', ...TARIFAS_HAB] }) : [];
    const habMap = Object.fromEntries(habs.map(h => [h.id, h]));

    const num = (v) => parseFloat(v) || 0;
    const clase = (prod) => (prod && prod.presentacione && prod.presentacione.nombre) || '';
    const items = [];
    const add = (it) => items.push({ clase: '', cantidad: 1, ...it, cantidad: num(it.cantidad ?? 1), precio: num(it.precio ?? it.total), total: num(it.total) });

    for (const d of detalles) {
        const hab = habMap[d.id_habitacion];
        const c = costoDetalleHabitacion(d, hab, opc);
        add({
            fecha: fmtUTC(d.ingreso), categoria: d.tipo_habitacion === 'Intensivo' ? 'INTENSIVO' : 'HABITACIÓN',
            descripcion: `${d.tipo_habitacion || ''} (${c.nota})`,
            entrada: fmtUTC(d.ingreso), salida: d.salida ? fmtGT(d.salida) : 'Sigue ocupada',
            tipo: d.tipo_habitacion || '', numero: hab ? hab.numero : '', nota: c.nota,
            cantidad: c.cantidad, precio: d.costo_base, total: c.costo,
        });
    }
    for (const m of medicamentos) {
        // Flag invertido por convencion del sistema: anestesico=0 es anestesico, 1 es medicamento.
        add({ fecha: fmtUTC(m.createdAt), categoria: Number(m.medicamento.anestesico) === 0 ? 'ANESTÉSICOS' : 'MEDICAMENTOS',
              descripcion: m.medicamento.nombre, clase: clase(m.medicamento), cantidad: m.cantidad, precio: m.precio_venta, total: m.total });
    }
    for (const q of quirurgicos) {
        // Sin producto: paquete, u "Otros" (cargo manual, nombre en la descripcion).
        const nombre = q.quirurgico ? q.quirurgico.nombre
            : q.id_paquete ? `PAQUETE ${q.paquete ? q.paquete.nombre : ''}`.trim()
            : String(q.descripcion || '').split(' En el area de')[0];
        add({ fecha: fmtUTC(q.createdAt), categoria: 'MATERIAL MÉDICO QUIRÚRGICO', descripcion: nombre,
              clase: q.quirurgico ? clase(q.quirurgico) : q.id_paquete ? 'Paquete' : 'Otros', cantidad: q.cantidad, precio: q.precio_venta, total: q.total });
    }
    for (const c of comunes) {
        add({ fecha: fmtUTC(c.createdAt), categoria: 'MATERIAL COMÚN', descripcion: c.comune ? c.comune.nombre : c.descripcion,
              clase: clase(c.comune), cantidad: c.cantidad, precio: c.precio_venta, total: c.total });
    }
    for (const c of servicios) {
        const desc = c.servicio ? c.servicio.descripcion : c.descripcion;
        const precio = num(c.cantidad) ? num(c.subtotal) / num(c.cantidad) : (c.servicio ? c.servicio.precio : 0);
        const categoria = esOxigeno(c) ? 'OXÍGENO'
            : (c.servicio && SERVICIOS_PERSONAL_SALA.includes(Number(c.servicio.id)) ? 'PERSONAL DE SALA DE OPERACIONES' : 'OTROS SERVICIOS');
        add({ fecha: fmtUTC(c.createdAt), categoria, descripcion: desc, cantidad: c.cantidad, precio, total: c.subtotal });
    }
    for (const o of sala) {
        add({ fecha: fmtUTC(o.createdAt), categoria: 'SALA DE OPERACIONES',
              descripcion: [o.categoria_sala_operacione?.categoria, o.descripcion].filter(Boolean).join(' - '),
              sala: o.categoria_sala_operacione?.categoria ?? o.descripcion ?? '',
              duracion: o.horas ? `${num(o.horas)} hora(s)` : '', total: o.total });
    }
    for (const h of honorarios) {
        const interno = esInterno(h);
        add({ fecha: fmtUTC(h.createdAt || h.updatedAt), categoria: interno ? 'EMERGENCIAS MÉDICO INTERNO' : 'HONORARIOS',
              descripcion: `${h.medico ? h.medico.nombre : ''}${h.descripcion ? '/' + h.descripcion : ''}`, total: h.total });
    }
    return items;
}


// --- Detalle de manejo (Gerencia: los 3 de manejo) ---
// Aplana una fila con sus includes (medicamento.nombre -> medicamento_nombre) y formatea
// las fechas de auditoria en hora GT. `salida` de habitacion ya es hora GT (fmtGT).
const FECHAS_UTC = ['createdAt', 'updatedAt', 'ingreso'];
function filaManejo(fila, primeros = {}) {
    const out = { ...primeros };
    const aplanar = (obj, prefijo) => {
        for (const [k, v] of Object.entries(obj)) {
            const clave = prefijo ? `${prefijo}_${k}` : k;
            if (v && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v)) aplanar(v, clave);
            else if (Array.isArray(v)) continue;
            else if (FECHAS_UTC.includes(k)) out[clave] = fmtUTC(v);
            else if (k === 'salida') out[clave] = fmtGT(v);
            else out[clave] = v;
        }
    };
    aplanar(fila && fila.toJSON ? fila.toJSON() : fila, '');
    return out;
}
const sinAcentos = (t) => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Descuento aprobado de una cuenta (solicitud_descuento = 1), porcentaje o monto fijo.
// Monto fijo: el porcentaje se informa equivalente sobre el total.
const descuentoDe = (cuenta) => {
    const monto = montoDescuento(cuenta);
    const total = parseFloat(cuenta && cuenta.total) || 0;
    return {
        descuentoPorcentaje: monto && total ? Math.round(monto / total * 10000) / 100 : 0,
        descuentoAplicado: monto,
    };
};

module.exports = {
    itemsDeCuenta,
    labsDeAdmision,
    costoDetalleHabitacion,
    costoPorCategoria,
    TARIFAS_HAB,
    opcionesCosto,

    async create(req, res) {
        try {
            let form = req.body.form;
    
            const cuentas = await Cuenta.findAll({
                where: {
                    id_expediente: form.id
                },
                order: [['createdAt', 'DESC']]
            });
    
            let cuentaSeleccionada = null;
            for (const cuenta of cuentas) {
                if (cuenta.dataValues.estado === 1) {
                    cuentaSeleccionada = cuenta;
                    break;
                }
            }
    
            if (!cuentaSeleccionada) {
                return res.status(400).json({ msg: 'No se encontró ninguna cuenta activa para este expediente' });
            }
    
            const id_cuenta = cuentaSeleccionada.dataValues.id;
            let totalCuenta = cuentaSeleccionada.dataValues.total || 0;
            let subtotal = (parseFloat(form.cantidad) * parseFloat(form.servicio.precio));
            let nuevoTotal = (parseFloat(totalCuenta) + parseFloat(subtotal)) || 0;
            let pendientePago = (parseFloat(nuevoTotal) - parseFloat(cuentaSeleccionada.dataValues.total_pagado)) || 0;
    
            const datos = {
                cantidad: form.cantidad,
                descripcion: form.descripcion,
                subtotal: subtotal,
                estado: 1,
                id_servicio: form.servicio.id,
                id_cuenta: id_cuenta,
                created_by: req.user?.user ?? req.body.user
            };

            await cuentaSeleccionada.update({ total: parseFloat(nuevoTotal), pendiente_de_pago: parseFloat(pendientePago) });
    
            // Crea el nuevo consumo
            const nuevoConsumo = await Consumo.create(datos);
            res.send(nuevoConsumo);
        } catch (error) {
            console.error('Error al procesar la solicitud:', error);
            return res.status(500).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },    

    list(req, res) {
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

        var condition = busqueda ? { [Op.or]: [{ contenido: { [Op.like]: `%${busqueda}%` } }] } : null ;

        Consumo.findAndCountAll({ where: condition,order:[[`${criterio}`,`${order}`]],limit,offset})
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

    find (req, res) {
        const id = req.params.id;

        return Consumo.findByPk(id)
        .then(marca => res.status(200).send(marca))
        .catch(error => res.status(400).send(error))
    },

    update (req, res) {
        let form = req.body.form
        Consumo.update(
            { 
                cantidad: form.cantidad,
                descripcion: form.descripcion,
                subtotal: form.servicio.precio,
                estado: 1,
                id_servicio: form.servicio.id,
                id_cuenta: form.id_cuenta,
                updated_by: req.user?.user ?? req.body.user,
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
    },

    activate (req, res) {
        Consumo.update(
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

    deactivate (req, res) {
        Consumo.update(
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

    // Control de Servicios: historial de servicios cargados a pacientes (igual que
    // Control de Consumos / Honorarios). Une consumo + cuenta + expediente + servicio.
    async listControl (req, res) {
        const Page = req.query.page - 1;
        const Size = req.query.limit;
        const Criterio = req.query.criterio || 'createdAt';
        const Order = req.query.order || 'DESC';
        const FechaDesde = req.query.fechaDesde;
        const FechaHasta = req.query.fechaHasta;
        const busqueda = req.query.search;

        const limit = Size ? +Size : 5;
        const offset = Page ? Page * limit : 0;

        try {
            const whereClause = {};
            if (FechaDesde && FechaHasta) {
                whereClause.createdAt = {
                    [Op.between]: [
                        moment(FechaDesde).startOf('day').toDate(),
                        moment(FechaHasta).endOf('day').toDate()
                    ]
                };
            }

            const cuentaWhere = busqueda
                ? { [Op.or]: [
                    { numero: { [Op.like]: `%${busqueda}%` } },
                    { '$cuenta.expediente.nombres$': { [Op.like]: `%${busqueda}%` } },
                    { '$cuenta.expediente.apellidos$': { [Op.like]: `%${busqueda}%` } },
                    { '$servicio.descripcion$': { [Op.like]: `%${busqueda}%` } }
                ] }
                : {};

            const data = await Consumo.unscoped().findAndCountAll({
                include: [
                    {
                        model: Cuenta,
                        attributes: ['numero'],
                        include: [{ model: Expediente, attributes: ['nombres', 'apellidos'] }]
                    },
                    { model: Servicio, attributes: ['id', 'descripcion', 'unidadDeMedida'] }
                ],
                attributes: ['id', 'cantidad', 'subtotal', 'descripcion', 'createdAt', 'created_by', 'updated_by', 'estado'],
                where: { ...whereClause, ...cuentaWhere },
                order: [[Criterio, Order]],
                limit,
                offset,
                subQuery: false
            });

            const totalItems = data.count;
            const totalPages = Math.ceil(totalItems / limit);
            const filas = data.rows.map(item => {
                const r = item.get({ plain: true });
                return {
                    id: r.id,
                    numero_cuenta: r.cuenta ? r.cuenta.numero : '',
                    nombre_completo: r.cuenta && r.cuenta.expediente
                        ? `${r.cuenta.expediente.nombres} ${r.cuenta.expediente.apellidos}` : '',
                    nombre_servicio: r.servicio ? r.servicio.descripcion : (r.descripcion || ''),
                    cantidad: r.cantidad,
                    subtotal: r.subtotal,
                    fecha_consumo: r.createdAt,
                    created_by: r.created_by,
                    updated_by: r.updated_by,
                    estado: r.estado
                };
            });

            res.send({
                total: totalItems,
                last_page: totalPages,
                current_page: Page + 1,
                from: Page,
                to: totalPages,
                data: filas
            });
        } catch (error) {
            console.log(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

    // Elimina (desactiva) un servicio cargado. No hay inventario que reponer; al
    // quedar estado=0 deja de sumar en los totales (que se calculan en vivo).
    // Gerencia (1) y Administracion (3) en cualquier area; medicos internos (11) solo en Emergencia.
    async deactivateControl (req, res) {
        const rol = Number(req.user?.id_tipo_usuario);
        if (![1, 3, 11].includes(rol)) {
            return res.status(403).json({ msg: 'Solo Gerencia o Administración pueden eliminar servicios' });
        }
        try {
            const id = req.body.delete?.id;
            if (!id) return res.status(400).json({ msg: 'Falta el servicio' });
            const responsable = req.user?.user ?? req.body.delete.responsable;
            const consumo = await Consumo.findByPk(id);
            if (!consumo) return res.status(404).send('El servicio no existe');
            if (rol === 11) {
                const cuenta = await Cuenta.findByPk(consumo.id_cuenta, { attributes: ['id_expediente'] });
                const exp = cuenta && await Expediente.findByPk(cuenta.id_expediente, { attributes: ['estado'] });
                if (!exp || Number(exp.estado) !== 5) {
                    return res.status(403).json({ msg: 'Los médicos internos solo pueden eliminar servicios en Emergencia' });
                }
            }
            consumo.estado = 0;
            consumo.updated_by = responsable;
            await consumo.save();
            return res.send('Servicio eliminado correctamente');
        } catch (error) {
            console.log(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },
    
    get(req, res) {
        Consumo.findAll({
            where: {
                estado: 1
            }
        })
        .then(data => {
            res.send(data);
        })
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },

    getSearch (req, res) {
        var busqueda = req.query.search;
        var condition = busqueda?{ [Op.or]:[ {contenido: { [Op.like]: `%${busqueda}%` }}],[Op.and]:[{estado:1}] } : {estado:1} ;
        Consumo.findAll({
            where: condition})
        .then(data => {
            res.send(data);
        })
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },

    async getId (req, res) {
        const id = req.query.id;
        const cuentas = await Cuenta.findAll({
            where: {
                id_expediente: id
            },
            order: [['createdAt', 'DESC']]
        })
        let cuentaSeleccionada = null;
        for (const cuenta of cuentas) {
          if (cuenta.dataValues.estado == 1) {
            cuentaSeleccionada = cuenta;
            break;
          }
        }

        if (!cuentaSeleccionada) {
            return res.status(400).json({ msg: 'No se encontró ninguna cuenta activa para este expediente' });
          }
        const id_cuenta = cuentaSeleccionada.dataValues.id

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

        const page=req.query.page-1;
        const size=req.query.limit;
        const criterio=req.query.criterio;
        const order=req.query.order;
        
        const { limit, offset } = getPagination(page, size);

        try {
            const data = await Consumo.findAndCountAll({ include: [
                {
                    model: Servicio,
                    require: true
                },
                {
                    model: Cuenta,
                    require: true
                }
            ], where: {
                id_cuenta: id_cuenta,
                estado: { [Op.ne]: 0 }, // sin los eliminados
            }, order:[[`${criterio}`,`${order}`]],limit,offset})

            const response = getPagingData(data, page, limit);

            // Para los servicios de personal (id_servicio 9-14) se adjunta el
            // personal de sala que ayudo (detalle_personals, unido por id_servicio).
            const filas = response.referido.map(r => r.get ? r.get({ plain: true }) : r);
            const serviciosPersonal = [...new Set(
                filas.filter(f => f.id_servicio >= 9 && f.id_servicio <= 14).map(f => f.id_servicio)
            )];
            if (serviciosPersonal.length) {
                const detalles = await DetallePersonal.findAll({
                    where: { id_servicio: { [Op.in]: serviciosPersonal } },
                    include: [{ model: Personal, attributes: ['id', 'nombre'] }]
                });
                const porServicio = {};
                detalles.forEach(d => {
                    const p = d.get({ plain: true });
                    if (!p.personal) return;
                    (porServicio[p.id_servicio] = porServicio[p.id_servicio] || []).push(p.personal.nombre);
                });
                filas.forEach(f => {
                    f.personal = (f.id_servicio >= 9 && f.id_servicio <= 14)
                        ? [...new Set(porServicio[f.id_servicio] || [])].join(', ')
                        : '';
                });
            } else {
                filas.forEach(f => { f.personal = ''; });
            }

            // Fecha en hora GT, nombre de quien lo registro y total de todos los servicios de la cuenta.
            const users = [...new Set(filas.map(f => f.created_by).filter(Boolean))];
            const [usuarios, totalServicios] = await Promise.all([
                users.length ? db.usuarios.findAll({ where: { user: users }, attributes: ['user', 'nombre', 'apellidos'] }) : [],
                Consumo.sum('subtotal', { where: { id_cuenta, estado: { [Op.ne]: 0 } } }),
            ]);
            const nombreDe = Object.fromEntries(usuarios.map(u => [u.user, `${u.nombre || ''} ${u.apellidos || ''}`.trim() || u.user]));
            filas.forEach(f => {
                f.fecha_hora = fmtUTC(f.createdAt);
                f.registrado_por = nombreDe[f.created_by] || f.created_by || '';
            });

            res.send({total:response.totalItems,last_page:response.totalPages, current_page: page+1, from:response.currentPage,to:response.totalPages,data:filas,
                total_servicios: (Math.round((parseFloat(totalServicios) || 0) * 100) / 100).toFixed(2)});
        } catch (error) {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

    async  obtenerConsumosPorIdCuenta(req, res) {
        const id = req.params.id;

        try {
            const cuentas = await Cuenta.findAll({
                where: { id_expediente: id },
                order: [['createdAt', 'DESC']]
            });
    
            let cuentaSeleccionada = cuentas.length > 0 ? cuentas[0] : null;
    
            if (!cuentaSeleccionada) {
                return res.status(401).json({ msg: 'No se encontró ninguna cuenta activa para este expediente' });
            }
    
            const id_cuenta = cuentaSeleccionada.dataValues.id;

            const cuenta_lab = await Cuenta_Lab.findAll({
                where: { id_expediente: id },
                order: [['createdAt', 'DESC']]
            });
    
            let cuenta_lab_Seleccionada = null;
            for (const cuenta of cuenta_lab) {
                if (cuenta.dataValues.estado === 1) {
                    cuenta_lab_Seleccionada = cuenta;
                    break;
                }
            }
    
            // Si no hay cuenta activa de laboratorio, usar valores por defecto
            const id_cuenta_lab = cuenta_lab_Seleccionada ? cuenta_lab_Seleccionada.dataValues.id : null;

            //CONSUMO SERVICIOS
            const consumos = await Consumo.findAll({
                where: { id_cuenta: id_cuenta },
                include: [{
                    model: Servicio,
                    attributes: ['descripcion', 'precio']
                }],
                attributes: ['id', 'cantidad', 'descripcion', 'subtotal', 'estado', 'createdAt', 'updatedAt']
            });

            //CONSUMO MATERIAL COMUNES
            const consumosComunes = await MovimientoComun.findAll({
                where: { id_cuenta: id_cuenta },
                include: [{
                    model: Comun, 
                    attributes: ['nombre']
                }],
                attributes: ['id', 'descripcion', 'cantidad', 'precio_venta', 'total', 'estado', 'createdAt', 'updatedAt']
            });

            //CONSUMO DE MEDICAMENTOS
            const consumosMedicamentos = await MovimientoMedicamentos.findAll({
                where: { id_cuenta: id_cuenta },
                include: [{
                    model: Medicamento, 
                    attributes: ['nombre']
                }],
                attributes: ['id', 'descripcion', 'cantidad', 'precio_venta', 'total', 'estado', 'createdAt', 'updatedAt']
            });

            //CONSUMO DE MATERIAL QUIRURGICO
            const consumosQuirurgicos = await MovimientoQuirurgico.findAll({
                where: { id_cuenta: id_cuenta },
                include: [{
                    model: Quirurgico, 
                    attributes: ['nombre']
                }],
                attributes: ['id', 'descripcion', 'cantidad', 'precio_venta', 'total', 'estado', 'createdAt', 'updatedAt']
            });

            //EXAMENES
            const examenes = await Examenes.findAll({
                where: { id_cuenta: id_cuenta_lab },
                include: [{
                    model: ExamenAlmacenado,
                    attributes: ['nombre']
                }],
                attributes: ['id', 'expediente', 'cui', 'comision', 'total', 'correo', 'whatsapp', 'numero_muestra', 'referido', 'id_encargado', 'pagado', 'por_pagar', 'estado', 'createdAt', 'updatedAt']
            });

            //SERVICIO SALA OPERACIONES
            const sala_operaciones = await SalaOperaciones.findAll({
                where: { id_cuenta: id_cuenta },
                include: [{
                    model: Categoria,
                    attributes: ['categoria']
                }],
                attributes: ['id', 'descripcion', 'horas', 'total', 'id_cuenta', 'createdAt', 'updatedAt', 'id_categoria']
            });
    
            // AGRUPANDO OBJETOS PARA GENERAR EL REPORTE
            const reporte = {
                Consumo: consumos,
                'Consumo Comun': consumosComunes,
                'Consumo Medicamentos': consumosMedicamentos,
                'Consumo Quirurgicos': consumosQuirurgicos,
                Examenes: examenes,
                ServicioSalaOperaciones: sala_operaciones
            };
    
            return res.status(200).json(reporte);
    
        } catch (error) {
            console.error('Error al obtener los datos:', error);
            return res.status(500).json({ msg: 'Error al obtener los datos', error: error.message });
        }
    },

    async historialCuenta(req, res) {
        const id = req.params.id;
    
        try {
            const cuentas = await Cuenta.findAll({
                where: { id_expediente: id },
                order: [['createdAt', 'DESC']]
            });
    
            if (cuentas.length === 0) {
                return res.status(400).json({ msg: 'No se encontró ninguna cuenta para este expediente' });
            }

            const expediente = await Expediente.findByPk(id, { attributes: ['nombres', 'apellidos'] });
            const nombrePaciente = expediente
                ? `${expediente.nombres ?? ''} ${expediente.apellidos ?? ''}`.trim()
                : '';

            const cuenta_lab = await Cuenta_Lab.findAll({
                where: { id_expediente: id },
                order: [['createdAt', 'DESC']]
            });

            const historial = {
                nombrePaciente,
                Consumo: [],
                'Consumo Comun': [],
                'Consumo Medicamentos': [],
                'Consumo Quirurgicos': [],
                Examenes: [],
                ServicioSalaOperaciones: []
            };

            for (const cuenta of cuentas) {
                const id_cuenta = cuenta.dataValues.id;
    
                // CONSUMO SERVICIOS
                const consumos = await Consumo.findAll({
                    where: { id_cuenta: id_cuenta },
                    include: [{
                        model: Servicio,
                        attributes: ['descripcion', 'precio']
                    }],
                    attributes: ['id', 'cantidad', 'descripcion', 'subtotal', 'estado', 'createdAt', 'updatedAt']
                });
    
                // CONSUMO MATERIAL COMUNES
                const consumosComunes = await MovimientoComun.findAll({
                    where: { id_cuenta: id_cuenta },
                    include: [{
                        model: Comun, 
                        attributes: ['nombre']
                    }],
                    attributes: ['id', 'descripcion', 'cantidad', 'precio_venta', 'total', 'estado', 'createdAt', 'updatedAt']
                });
    
                // CONSUMO DE MEDICAMENTOS
                const consumosMedicamentos = await MovimientoMedicamentos.findAll({
                    where: { id_cuenta: id_cuenta },
                    include: [{
                        model: Medicamento, 
                        attributes: ['nombre']
                    }],
                    attributes: ['id', 'descripcion', 'cantidad', 'precio_venta', 'total', 'estado', 'createdAt', 'updatedAt']
                });
    
                // CONSUMO DE MATERIAL QUIRURGICO
                const consumosQuirurgicos = await MovimientoQuirurgico.findAll({
                    where: { id_cuenta: id_cuenta },
                    include: [{
                        model: Quirurgico, 
                        attributes: ['nombre']
                    }],
                    attributes: ['id', 'descripcion', 'cantidad', 'precio_venta', 'total', 'estado', 'createdAt', 'updatedAt']
                });

                // SERVICIO SALA OPERACIONES
                const sala_operaciones = await SalaOperaciones.findAll({
                    where: { id_cuenta: id_cuenta },
                    include: [{
                        model: Categoria,
                        attributes: ['categoria']
                    }],
                    attributes: ['id', 'descripcion', 'horas', 'total', 'id_cuenta', 'createdAt', 'updatedAt', 'id_categoria']
                });
    
                historial.Consumo.push(...consumos);
                historial['Consumo Comun'].push(...consumosComunes);
                historial['Consumo Medicamentos'].push(...consumosMedicamentos);
                historial['Consumo Quirurgicos'].push(...consumosQuirurgicos);
                historial.ServicioSalaOperaciones.push(...sala_operaciones);
            }

            for (const cuenta of cuenta_lab) {

                 // Si no hay cuenta activa de laboratorio, usar valores por defecto
                const id_cuenta_lab = cuenta ? cuenta.dataValues.id : null;
            
                    
                // EXAMENES
                const examenes = await Examenes.findAll({
                    where: { id_cuenta: id_cuenta_lab},
                    include: [{
                        model: ExamenAlmacenado,
                        attributes: ['nombre']
                    }],
                    attributes: ['id', 'expediente', 'cui', 'comision', 'total', 'correo', 'whatsapp', 'numero_muestra', 'referido', 'id_encargado', 'pagado', 'por_pagar', 'estado', 'createdAt', 'updatedAt']
                });

                historial.Examenes.push(...examenes);

            }

            return res.status(200).json(historial);
    
        } catch (error) {
            console.error('Error al obtener los datos:', error);
            return res.status(500).json({ msg: 'Error al obtener los datos', error: error.message });
        }
    },

    // Todo lo registrado en una cuenta, sin resumir, para los 3 de manejo de Gerencia.
    // ?id_cuenta=X elige la cuenta; sin el, la mas reciente del expediente.
    async detalleManejo(req, res) {
        try {
            const { id } = req.params;
            const expediente = await Expediente.findByPk(id);
            if (!expediente) return res.status(404).json({ msg: 'Expediente no encontrado' });
            const cuentas = await Cuenta.findAll({ where: { id_expediente: id }, order: [['createdAt', 'DESC']] });
            if (!cuentas.length) return res.status(404).json({ msg: 'El paciente no tiene cuentas' });
            const cuenta = cuentas.find(c => String(c.id) === String(req.query.id_cuenta)) || cuentas[0];
            const id_cuenta = cuenta.id;
            const pres = { model: db.presentaciones, attributes: ['nombre'] };
            const catalogo = ['nombre', 'precio_costo', 'precio_venta'];

            // Laboratorio: va por cuenta de laboratorio del expediente; se toma el periodo de
            // esta cuenta (desde que se abrio hasta que se abrio la siguiente).
            const siguiente = cuentas.filter(c => new Date(c.createdAt) > new Date(cuenta.createdAt)).pop();
            const periodo = { [Op.gte]: cuenta.createdAt, ...(siguiente ? { [Op.lt]: siguiente.createdAt } : {}) };

            const [medicamentos, quirurgicos, comunes, servicios, sala, honorarios, detalles, examenes, notas, traslados] = await Promise.all([
                MovimientoMedicamentos.findAll({ where: { id_cuenta }, include: [{ model: Medicamento, attributes: [...catalogo, 'anestesico', 'controlado'], include: [pres] }], order: [['createdAt', 'ASC']] }),
                MovimientoQuirurgico.findAll({ where: { id_cuenta }, include: [{ model: Quirurgico, attributes: catalogo, include: [pres] }, { model: db.paquetes, attributes: ['nombre', 'total'] }], order: [['createdAt', 'ASC']] }),
                MovimientoComun.findAll({ where: { id_cuenta }, include: [{ model: Comun, attributes: catalogo, include: [pres] }], order: [['createdAt', 'ASC']] }),
                Consumo.unscoped().findAll({ where: { id_cuenta }, include: [{ model: Servicio, attributes: ['descripcion', 'precio'] }], order: [['createdAt', 'ASC']] }),
                SalaOperaciones.findAll({ where: { id_cuenta }, include: [{ model: Categoria, attributes: ['categoria'] }], order: [['createdAt', 'ASC']] }),
                Honorario.unscoped().findAll({ where: { id_cuenta }, include: [{ model: Medico, attributes: ['nombre'] }], order: [['createdAt', 'ASC']] }),
                DetalleHabitaciones.findAll({ where: { id_cuenta }, include: [{ model: Habitaciones, attributes: ['numero', 'tipo', 'costo_diario', 'costo_ambulatorio', 'costo_estudio_de_sueno', 'costo_quimioterapia'] }], order: [['ingreso', 'ASC']] }),
                Examenes.findAll({
                    include: [{ model: Cuenta_Lab, required: true, where: { id_expediente: id }, attributes: ['id', 'estado', 'total_pagado'] }, { model: ExamenAlmacenado, attributes: ['nombre', 'precio_normal', 'precio_sobrecargo'] }, { model: db.encargados, attributes: ['nombres', 'apellidos'] }],
                    where: { createdAt: periodo }, order: [['createdAt', 'ASC']],
                }),
                db.notas.findAll({ where: { id_expediente: id, createdAt: periodo }, include: [{ model: Medico, attributes: ['nombre'] }], order: [['createdAt', 'ASC']] }),
                Logs.findAll({ where: { id_expediente: id, createdAt: periodo }, order: [['createdAt', 'ASC']] }),
            ]);

            // Flag invertido del sistema: anestesico = 0 es anestesico.
            const esAnest = (m) => m.medicamento && Number(m.medicamento.anestesico) === 0;
            const prod = (m, campo) => ({ producto: m[campo] ? m[campo].nombre : (m.descripcion || ''), presentacion: m[campo]?.presentacione?.nombre ?? '' });

            const opc = await opcionesCosto(cuenta);
            const habitaciones = detalles.map(d => {
                const c = costoDetalleHabitacion(d, d.habitacione, opc);
                return filaManejo(d, {
                    habitacion: d.habitacione ? d.habitacione.numero : '',
                    tipo: d.tipo_habitacion || (d.habitacione ? d.habitacione.tipo : ''),
                    situacion: d.salida ? 'EGRESÓ' : 'SIGUE OCUPADA',
                    dias_cobrados: c.cantidad, calculo: c.nota, costo_habitacion: c.costo,
                });
            });

            const servicio = (c) => filaManejo(c, { servicio: c.servicio ? c.servicio.descripcion : c.descripcion });
            const grupo = (txt) => servicios.filter(c => sinAcentos(c.servicio ? c.servicio.descripcion : c.descripcion).includes(txt));
            const calentador = grupo('calent'), oxigeno = grupo('oxig'), ventilador = grupo('ventil');
            const otros = servicios.filter(c => ![...calentador, ...oxigeno, ...ventilador].includes(c));

            const c = cuenta.toJSON();
            return res.json({
                paciente: `${expediente.nombres ?? ''} ${expediente.apellidos ?? ''}`.trim(),
                expediente: expediente.expediente ?? '',
                cuentas: cuentas.map(x => ({ id: x.id, numero: x.numero, ingreso: `${x.fecha_ingreso ?? ''} ${x.hora_ingreso ?? ''}`.trim(),
                    egreso: x.fecha_egreso ? `${x.fecha_egreso} ${x.hora_egreso ?? ''}`.trim() : '', estado: ESTADO_CUENTA[x.estado] ?? String(x.estado) })),
                id_cuenta,
                medicamentos: medicamentos.filter(m => !esAnest(m)).map(m => filaManejo(m, prod(m, 'medicamento'))),
                anestesicos: medicamentos.filter(esAnest).map(m => filaManejo(m, prod(m, 'medicamento'))),
                quirurgicos: quirurgicos.map(q => filaManejo(q, q.quirurgico ? prod(q, 'quirurgico') : { producto: `PAQUETE ${q.paquete ? q.paquete.nombre : ''}`.trim(), presentacion: 'Paquete' })),
                comunes: comunes.map(m => filaManejo(m, prod(m, 'comune'))),
                servicios: {
                    calentador: calentador.map(servicio), oxigeno: oxigeno.map(servicio),
                    ventilador: ventilador.map(servicio), otros: otros.map(servicio),
                },
                laboratorio: examenes.map(e => filaManejo(e, { examen: e.examenes_almacenado ? e.examenes_almacenado.nombre : '' })),
                honorarios: honorarios.filter(h => !esInterno(h)).map(h => filaManejo(h, { medico: h.medico ? h.medico.nombre : '' })),
                interno: honorarios.filter(esInterno).map(h => filaManejo(h, { medico: h.medico ? h.medico.nombre : '' })),
                sala: sala.map(o => filaManejo(o, { sala: o.categoria_sala_operacione ? o.categoria_sala_operacione.categoria : '' })),
                habitaciones,
                notas: {
                    ingreso: { fecha_ingreso: c.fecha_ingreso, hora_ingreso: c.hora_ingreso, tipo_paciente: c.tipo_paciente,
                        motivo_de_consulta: c.motivo, diagnostico: c.descripcion, tratamiento: c.otros,
                        registrado_por: c.created_by, registrado_el: fmtUTC(c.createdAt) },
                    egreso: { fecha_egreso: c.fecha_egreso, hora_egreso: c.hora_egreso, observaciones_de_egreso: c.motivo_egreso,
                        estado_de_la_cuenta: ESTADO_CUENTA[c.estado] ?? String(c.estado),
                        actualizado_por: c.updated_by, actualizado_el: fmtUTC(c.updatedAt) },
                    cuenta: filaManejo(cuenta),
                    enfermeria: notas.map(n => filaManejo(n, { medico: n.medico ? n.medico.nombre : '' })),
                    traslados: traslados.map(t => filaManejo(t)),
                },
            });
        } catch (error) {
            console.error('Error en detalleManejo:', error);
            return res.status(500).json({ msg: 'Error al obtener el detalle', error: error.message });
        }
    },

    // Detalle completo para Excel/PDF. ?todas=1 -> todas las cuentas del expediente
    // (historial); si no, solo la cuenta mas reciente (cuenta parcial).
    async detalleCompleto(req, res) {
        const { id } = req.params;
        const todas = req.query.todas === '1';
        try {
            const expediente = await Expediente.findByPk(id);
            if (!expediente) return res.status(404).json({ msg: 'Expediente no encontrado' });

            const cuentas = await Cuenta.findAll({ where: { id_expediente: id }, order: [['createdAt', todas ? 'ASC' : 'DESC']] });
            const seleccion = todas ? cuentas : cuentas.slice(0, 1);

            const detalleCuentas = [];
            for (const c of seleccion) {
                const items = await itemsDeCuenta(c.id);
                detalleCuentas.push({
                    id: c.id,
                    numero: c.numero,
                    ingreso: `${c.fecha_ingreso ?? ''} ${c.hora_ingreso ?? ''}`.trim(),
                    egreso: c.fecha_egreso ? `${c.fecha_egreso} ${c.hora_egreso ?? ''}`.trim() : '',
                    estado: ESTADO_CUENTA[c.estado] ?? String(c.estado),
                    totalPagado: parseFloat(c.total_pagado) || 0,
                    totalRegistrado: parseFloat(c.total) || 0,
                    items,
                    total: items.reduce((a, i) => a + i.total, 0),
                });
            }

            // Laboratorio: va por cuenta de laboratorio, no por cuenta del hospital.
            const labs = await Cuenta_Lab.findAll({ where: todas ? { id_expediente: id } : { id_expediente: id, estado: 1 }, attributes: ['id'] });
            const examenes = labs.length ? await Examenes.findAll({
                where: { id_cuenta: { [Op.in]: labs.map(l => l.id) } },
                include: [{ model: ExamenAlmacenado, attributes: ['nombre'] }],
                order: [['createdAt', 'ASC']],
            }) : [];
            const itemsLab = examenes.map(e => ({
                fecha: fmtUTC(e.createdAt), categoria: 'LABORATORIO', descripcion: e.examenes_almacenado?.nombre ?? '',
                orden: e.numero_muestra || e.id, clase: '',
                cantidad: 1, precio: parseFloat(e.total) || 0, total: parseFloat(e.total) || 0,
            }));

            const dentro = ESTADOS_DENTRO.includes(Number(expediente.estado));
            // Intensivo (4/94) se distingue; quirofano y emergencia cuentan como hospitalizado.
            const situacion = !dentro ? 'FUERA DEL HOSPITAL (EGRESADO)'
                : [4, 94].includes(Number(expediente.estado)) ? 'EN INTENSIVO' : 'HOSPITALIZADO';
            // Habitacion actual: la que sigue abierta (sin salida) en la cuenta activa.
            const activa = cuentas.find(c => Number(c.estado) === 1);
            const detalleAbierto = dentro && activa ? await DetalleHabitaciones.findOne({
                where: { id_cuenta: activa.id, salida: null },
                include: [{ model: Habitaciones, attributes: ['numero'] }],
                order: [['ingreso', 'DESC']],
            }) : null;
            const ultima = cuentas[0] && todas ? cuentas[cuentas.length - 1] : cuentas[0];
            const totalCuentas = detalleCuentas.reduce((a, c) => a + c.total, 0);
            const totalLab = itemsLab.reduce((a, i) => a + i.total, 0);

            return res.status(200).json({
                paciente: {
                    nombre: `${expediente.nombres ?? ''} ${expediente.apellidos ?? ''}`.trim(),
                    expediente: expediente.expediente ?? '',
                    medico: expediente.id_medico ? ((await Medico.findByPk(expediente.id_medico, { attributes: ['nombre'] }))?.nombre ?? '') : '',
                    situacion,
                    habitacion: detalleAbierto?.habitacione?.numero ?? '',
                    egreso: !dentro && ultima?.fecha_egreso ? `${ultima.fecha_egreso} ${ultima.hora_egreso ?? ''}`.trim() : '',
                },
                generado: moment.utc().utcOffset(-360).format('DD/MM/YYYY HH:mm'),
                cuentas: detalleCuentas,
                examenes: itemsLab,
                totalCuentas,
                totalLab,
                // El laboratorio se cobra en su caja: no entra al total del hospital.
                totalGeneral: totalCuentas,
                totalPagado: detalleCuentas.reduce((a, c) => a + c.totalPagado, 0),
            });
        } catch (error) {
            console.error('Error al obtener el detalle completo:', error);
            return res.status(500).json({ msg: 'Error al obtener el detalle de la cuenta', error: error.message });
        }
    },

    async getDataSumario(req, res) {
        const { id } = req.params;
        
        try {
            let fecha_ingreso = await Expediente.findOne({
                where: { id: id },
                order: [['createdAt', 'DESC']],
                attributes: ['fecha_ingreso_reciente', 'hora_ingreso_reciente', 'otras_hospitalizaciones'],
            });

            const idMedico = await Expediente.findOne({
                where: { id: id },
                order: [['createdAt', 'DESC']],
                attributes: ['id_medico'],
            });

            const cuentaSeleccionada = await Cuenta.findOne({
                where: { id_expediente: id },
                order: [['createdAt', 'DESC']],
            });
            
            if (!cuentaSeleccionada) {
                return res.status(401).json({ msg: 'No se encontró ninguna cuenta activa para este expediente.' });
            }

            const id_cuenta = cuentaSeleccionada.id;

            // Un expediente puede tener varias cuentas de laboratorio activas a la vez;
            // hay que sumar los examenes de todas, no solo de la mas reciente.
            const cuentasLabSeleccionadas = await Cuenta_Lab.findAll({
                where: { id_expediente: id, estado: 1 },
                order: [['createdAt', 'DESC']],
                attributes: ['id'],
            });

            const ids_cuenta_lab = cuentasLabSeleccionadas.map(c => c.id);

            const [
                consumos,
                consumosComunes,
                consumosMedicamentos,
                consumosAnestesicos,
                consumosQuirurgicos,
                examenes,
                salaOperaciones,
                honorarios,
                detallesHabitacion,
            ] = await Promise.all([

                Consumo.findAll({
                    where: { id_cuenta },
                    include: [{ model: Servicio, attributes: ['descripcion', 'precio'] }],
                    attributes: ['id', 'cantidad', 'descripcion', 'subtotal', 'estado', 'createdAt', 'updatedAt'],
                }),

                MovimientoComun.findAll({
                    where: { id_cuenta: id_cuenta, estado: 1 },
                    include: [{ model: Comun, attributes: ['nombre'] }],
                    attributes: ['id', 'descripcion', 'cantidad', 'precio_venta', 'total', 'estado', 'createdAt', 'updatedAt'],
                }),

                MovimientoMedicamentos.findAll({
                    where: { id_cuenta: id_cuenta, estado: 1 },
                    include: [{ model: Medicamento, attributes: ['nombre'], where: { anestesico: { [Op.eq]: 1 } } }],
                    attributes: ['id', 'descripcion', 'cantidad', 'precio_venta', 'total', 'estado', 'createdAt', 'updatedAt'],
                }),

                MovimientoMedicamentos.findAll({
                    where: { id_cuenta: id_cuenta, estado: 1 },
                    include: [{ model: Medicamento, attributes: ['nombre'], where: { anestesico: { [Op.eq]: 0 } } }],
                    attributes: ['id', 'descripcion', 'cantidad', 'precio_venta', 'total', 'estado', 'createdAt', 'updatedAt'],
                }),

                MovimientoQuirurgico.findAll({
                    where: { id_cuenta: id_cuenta, estado: 1 },
                    include: [{ model: Quirurgico, attributes: ['nombre'] }],
                    attributes: ['id', 'descripcion', 'cantidad', 'precio_venta', 'total', 'estado', 'createdAt', 'updatedAt'],
                }),

                ids_cuenta_lab.length
                    ? Examenes.findAll({
                        where: { id_cuenta: { [Op.in]: ids_cuenta_lab }, estado: { [Op.ne]: 4 } },
                        include: [{ model: ExamenAlmacenado, attributes: ['nombre'] }],
                        attributes: [
                            'id', 'expediente', 'cui', 'comision', 'total', 'correo', 'whatsapp',
                            'numero_muestra', 'referido', 'id_encargado', 'pagado', 'por_pagar',
                            'estado', 'createdAt', 'updatedAt',
                        ],
                    })
                    : [],

                SalaOperaciones.findAll({
                    where: { id_cuenta },
                    include: [{ model: Categoria, attributes: ['categoria'] }],
                    attributes: ['id', 'descripcion', 'horas', 'total', 'id_cuenta', 'createdAt', 'updatedAt', 'id_categoria'],
                }),

                Honorario.scope('conInterno').findAll({
                    where: { id_cuenta },
                    attributes: ['id', 'id_medico', 'descripcion', 'total', 'updatedAt', 'estado'],
                    include: [{ model: Medico, attributes: ['nombre'] }],
                }),

                DetalleHabitaciones.findAll({
                    where: { id_cuenta, estado: 1 },
                    attributes: ['tipo_habitacion', 'costo_base', 'ingreso', 'salida', 'id_habitacion'],
                }),
            ]);

            // SEPARAR HONORARIOS NORMALES DE EMERGENCIA MÉDICO INTERNO
            const { honorariosNormales, EmergenciasMedicoInterno, medicoInterno } = separarInterno(honorarios);

            // NOMBRE DEL MEDICO
            let nombremedico = 'NO ASIGNADO';
            if (idMedico) {
                const nombreMedico = await Medico.findOne({
                    where: { id: idMedico.id_medico },
                    attributes: ['nombre'],
                });
                nombremedico = nombreMedico?.nombre ?? 'NO ASIGNADO';
            }

            // NUMERO HABITACION
            let numerohabitacion = 'NO ASIGNADO';
            if (id) {
                const numeroHabitacion = await Habitaciones.findOne({
                    where: { ocupante: id },
                    order: [['createdAt', 'DESC']],
                    attributes: ['numero'],
                });
                numerohabitacion = numeroHabitacion?.numero ?? 'NO ASIGNADO';
            }

            // FECHA A ENVIAR
            let formato = fecha_ingreso.fecha_ingreso_reciente + 'T' + fecha_ingreso.hora_ingreso_reciente;
            const fechaFormateada = formato;

            // Tarifas de las habitaciones para detectar ambulatorio (esDetalleAmbulatorio).
            const idsHabitacionSumario = [...new Set(detallesHabitacion.map(d => d.id_habitacion).filter(Boolean))];
            const habitacionesMapSumario = {};
            if (idsHabitacionSumario.length > 0) {
                const habsSumario = await Habitaciones.findAll({
                    where: { id: idsHabitacionSumario },
                    attributes: ['id', ...TARIFAS_HAB],
                });
                habsSumario.forEach(h => { habitacionesMapSumario[h.id] = h; });
            }

            let costoTotal = 0.0;
            let costoIntensivo = 0.0;
            // Dias de estancia = dias cobrados (corte 2 PM), no resta de fechas.
            let diasEstancia = 0;
            const opcSumario = await opcionesCosto(cuentaSeleccionada);
            for (const detalle of detallesHabitacion) {
                const cobro = costoDetalleHabitacion(detalle, habitacionesMapSumario[detalle.id_habitacion], opcSumario);
                const costoTotalInterno = cobro.costo;
                diasEstancia += cobro.cantidad;

                if (detalle.tipo_habitacion === 'Intensivo') {
                    costoIntensivo += costoTotalInterno;
                } else {
                    costoTotal += costoTotalInterno;
                }
            }

            const reporte = {
                consumos,
                consumosComunes,
                consumosMedicamentos,
                consumosAnestesicos,
                consumosQuirurgicos,
                examenes,
                salaOperaciones,
                honorarios: honorariosNormales,
                EmergenciasMedicoInterno,
                medicoInterno,
                nombremedico,
                numerohabitacion,
                fechaFormateada,
                fechaEgreso: cuentaSeleccionada.fecha_egreso ?? null,
                horaEgreso:  cuentaSeleccionada.hora_egreso  ?? null,
                ...descuentoDe(cuentaSeleccionada),
                costoTotal,
                costoIntensivo,
                diasEstancia,
                tipoPaciente: cuentaSeleccionada.tipo_paciente || 'Hospitalización',
                otrasHospitalizaciones: fecha_ingreso.otras_hospitalizaciones
            };

            return res.status(200).json(reporte);
        } catch (error) {
            console.error('Error al obtener los datos:', error);
            return res.status(500).json({ msg: 'Error al obtener los datos', error: error.message });
        }
    },
    
    // Anula el derecho de emergencia (habitacion "Emergencia": base + horas extra) de la
    // cuenta sin pagar mas reciente del paciente. Gerencia (1), Administracion (3) y
    // medicos internos (11). Si la cuenta ya tiene egreso, su total ya lo incluia y se descuenta.
    async anularDerechoEmergencia(req, res) {
        if (!req.body.id_expediente) return res.status(400).json({ msg: 'Falta el expediente' });
        if (![1, 3, 11].includes(Number(req.user?.id_tipo_usuario))) {
            return res.status(403).json({ msg: 'Solo Gerencia, Administración o médicos internos pueden anular el derecho de emergencia' });
        }
        const t = await db.sequelize.transaction();
        try {
            const cuenta = await Cuenta.findOne({
                where: { id_expediente: req.body.id_expediente, estado: { [Op.ne]: 0 } },
                order: [['createdAt', 'DESC']], transaction: t, lock: t.LOCK.UPDATE,
            });
            const detalle = cuenta && await DetalleHabitaciones.findOne({
                where: { id_cuenta: cuenta.id, tipo_habitacion: 'Emergencia', estado: 1 }, transaction: t,
            });
            if (!detalle) {
                await t.rollback();
                return res.status(409).json({ msg: 'El paciente no tiene derecho de emergencia pendiente (ya se anuló o ya se pagó)' });
            }
            const { costo } = costoDetalleHabitacion(detalle, null, await opcionesCosto(cuenta));
            await detalle.update({ estado: 0, updated_by: req.user.user }, { transaction: t });
            if (cuenta.fecha_egreso) {
                const menos = (v) => Math.round(Math.max(0, (parseFloat(v) || 0) - costo) * 100) / 100;
                await cuenta.update({ total: menos(cuenta.total), pendiente_de_pago: menos(cuenta.pendiente_de_pago), updated_by: req.user.user }, { transaction: t });
            }
            await t.commit();
            return res.json({ msg: `Derecho de emergencia anulado (Q${costo.toFixed(2)})`, monto: costo });
        } catch (error) {
            await t.rollback();
            console.error(error);
            return res.status(500).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

    async getHojaEmergencia(req, res) {
        const { id } = req.params;

        try {
            const expediente = await Expediente.findOne({
                where: { id },
                attributes: [
                    'id', 'nombres', 'apellidos', 'nacimiento', 'telefono',
                    'direccion', 'fecha_ingreso_reciente', 'hora_ingreso_reciente',
                    'id_medico', 'nombre_factura', 'nit_factura'
                ],
            });

            if (!expediente) {
                return res.status(404).json({ msg: 'Expediente no encontrado' });
            }

            const cuenta = await Cuenta.findOne({
                where: { id_expediente: id },
                order: [['createdAt', 'DESC']],
                attributes: ['id', 'motivo', 'motivo_egreso', 'observaciones_emergencia', 'descripcion', 'otros', 'fecha_ingreso', 'hora_ingreso', 'fecha_egreso', 'hora_egreso', 'numero_emergencia', 'createdAt', 'created_by'],
            });

            if (!cuenta) {
                return res.status(404).json({ msg: 'No se encontró cuenta para este expediente' });
            }

            // Correlativo de la hoja de emergencia: NNN-AAAA (reinicia cada año).
            const anioHoja = new Date(cuenta.createdAt).getFullYear();
            const numeroHoja = cuenta.numero_emergencia
                ? `${String(cuenta.numero_emergencia).padStart(3, '0')}-${anioHoja}`
                : '';

            const id_cuenta = cuenta.id;

            // Laboratorio de la admision (pagado o no): la Cuenta Total lo muestra completo.
            const cuentasLab = await labsDeAdmision(id);
            const ids_cuenta_lab = cuentasLab.map(c => c.id);

            let nombreMedico = 'NO ASIGNADO';
            if (expediente.id_medico) {
                const medico = await Medico.findOne({
                    where: { id: expediente.id_medico },
                    attributes: ['nombre'],
                });
                nombreMedico = medico?.nombre ?? 'NO ASIGNADO';
            }

            // Médico interno = el usuario que ingresó la emergencia (created_by de la cuenta).
            let medicoInterno = cuenta.created_by ?? '';
            if (cuenta.created_by) {
                const usuario = await db.usuarios.findOne({
                    where: { user: cuenta.created_by },
                    attributes: ['nombre', 'apellidos'],
                });
                if (usuario) {
                    medicoInterno = `${usuario.nombre ?? ''} ${usuario.apellidos ?? ''}`.trim() || cuenta.created_by;
                }
            }

            const [
                consumosMedicamentos,
                consumosAnestesicos,
                consumosQuirurgicos,
                consumosComunes,
                consumosServicios,
                examenes,
                honorarios,
                honorariosEmergencia,
                detallesHabitacion,
            ] = await Promise.all([
                MovimientoMedicamentos.findAll({
                    where: { id_cuenta, estado: 1 },
                    include: [{ model: Medicamento, attributes: ['nombre'], where: { anestesico: { [Op.eq]: 1 } }, required: true }],
                    attributes: ['total'],
                }),
                MovimientoMedicamentos.findAll({
                    where: { id_cuenta, estado: 1 },
                    include: [{ model: Medicamento, attributes: ['nombre'], where: { anestesico: { [Op.eq]: 0 } }, required: true }],
                    attributes: ['total'],
                }),
                MovimientoQuirurgico.findAll({
                    where: { id_cuenta, estado: 1 },
                    attributes: ['total'],
                }),
                MovimientoComun.findAll({
                    where: { id_cuenta, estado: 1 },
                    attributes: ['total'],
                }),
                Consumo.findAll({
                    where: { id_cuenta },
                    include: [{ model: Servicio, attributes: ['descripcion'] }],
                    attributes: ['subtotal', 'descripcion'],
                }),
                ids_cuenta_lab.length
                    ? Examenes.findAll({
                        where: { id_cuenta: { [Op.in]: ids_cuenta_lab }, estado: { [Op.ne]: 4 } },
                        include: [{ model: ExamenAlmacenado, attributes: ['nombre'] }],
                        attributes: ['id', 'total'],
                    })
                    : [],
                Honorario.findAll({
                    where: {
                        id_cuenta,
                        estado: { [Op.ne]: 100 },
                        descripcion: { [Op.ne]: 'pago a medico interno por emergencia' }
                    },
                    attributes: ['total'],
                }),
                Honorario.scope('conInterno').findAll({
                    where: {
                        id_cuenta,
                        descripcion: 'pago a medico interno por emergencia'
                    },
                    attributes: ['total'],
                }),
                DetalleHabitaciones.findAll({
                    where: { id_cuenta, estado: 1 },
                    attributes: ['tipo_habitacion', 'costo_base', 'ingreso', 'salida'],
                }),
            ]);

            // Suma segura contra null/undefined/NaN
            const sumar = (arr, campo) =>
                arr.reduce((acc, item) => {
                    const val = parseFloat(item[campo]);
                    return acc + (isNaN(val) ? 0 : val);
                }, 0);

            // Costo de habitación tipo Emergencia: mismo cálculo que la cuenta (costoDetalleHabitacion).
            const opcEmergencia = await opcionesCosto(cuenta);
            let costoEmergencia = 0.0;
            for (const detalle of detallesHabitacion) {
                if (detalle.tipo_habitacion === 'Emergencia') {
                    costoEmergencia += costoDetalleHabitacion(detalle, null, opcEmergencia).costo;
                }
            }

            const totalMedicamentos      = sumar(consumosMedicamentos,  'total');
            const totalAnestesicos       = sumar(consumosAnestesicos,   'total');
            const totalQuirurgico        = sumar(consumosQuirurgicos,   'total');
            const totalComun             = sumar(consumosComunes,       'total');
            // El oxigeno (servicio) va en su propio rubro, fuera de OTROS.
            const serviciosOxigeno       = consumosServicios.filter(esOxigeno);
            const totalOxigeno           = sumar(serviciosOxigeno,      'subtotal');
            const totalOtros             = sumar(consumosServicios.filter(c => !esOxigeno(c)), 'subtotal');
            const totalExamenes          = sumar(examenes,              'total');
            const totalHonorarios        = sumar(honorarios,            'total');
            const totalDerechoEmergencia = sumar(honorariosEmergencia,  'total') + costoEmergencia;

            const nombresExamenes = examenes
                .map(e => e.examenes_almacenado?.nombre)
                .filter(Boolean)
                .join(', ');

            const nacimiento = new Date(expediente.nacimiento);
            const hoy = new Date();
            let edad = hoy.getFullYear() - nacimiento.getFullYear();
            const m = hoy.getMonth() - nacimiento.getMonth();
            if (m < 0 || (m === 0 && hoy.getDate() < nacimiento.getDate())) edad--;

            const toFixed2 = (n) => parseFloat((isNaN(n) ? 0 : n).toFixed(2));

            const subtotalConsumos = totalMedicamentos + totalQuirurgico + totalAnestesicos + totalComun + totalOxigeno + totalOtros;
            // Laboratorio se informa aparte (se paga en su caja); no entra al total del hospital.
            const totalAPagar      = subtotalConsumos + totalDerechoEmergencia + totalHonorarios;

            return res.status(200).json({
                numeroHoja,
                idEmergencia: cuenta.id,
                nombreFactura: expediente.nombre_factura ?? '',
                nitFactura:    expediente.nit_factura    ?? '',
                nombre:       `${expediente.nombres ?? ''} ${expediente.apellidos ?? ''}`.trim(),
                edad:         isNaN(edad) ? 0 : edad,
                direccion:    expediente.direccion  ?? '',
                telefono:     expediente.telefono   ?? '',
                fechaIngreso: expediente.fecha_ingreso_reciente ?? cuenta.fecha_ingreso ?? '',
                horaIngreso:  expediente.hora_ingreso_reciente  ?? cuenta.hora_ingreso  ?? '',

                motivo:        cuenta.motivo        ?? '',
                diagnostico:   cuenta.descripcion   ?? '',
                tratamiento:   cuenta.otros         ?? '',
                observaciones: cuenta.observaciones_emergencia ?? '',
                medico:        nombreMedico,
                medicoInterno: medicoInterno,
                seHospitaliza: false,

                examenes: nombresExamenes,

                totalMedicamentos:       toFixed2(totalMedicamentos),
                totalQuirurgico:         toFixed2(totalQuirurgico),
                totalAnestesicos:        toFixed2(totalAnestesicos),
                totalComun:              toFixed2(totalComun),
                totalOxigeno:            toFixed2(totalOxigeno),
                totalOtros:              toFixed2(totalOtros),
                totalExamenes:           toFixed2(totalExamenes),
                totalHonorarios:         toFixed2(totalHonorarios),
                totalDerechoEmergencia:  toFixed2(totalDerechoEmergencia),
                totalAPagar:             toFixed2(totalAPagar),
            });

        } catch (error) {
            console.error('Error al obtener hoja de emergencia:', error);
            return res.status(500).json({ msg: 'Error al obtener datos de hoja de emergencia', error: error.message });
        }
    },

    async getCuentaParcial(req, res) {
        const { id } = req.params;

        try {
            const expediente = await Expediente.findOne({
                where: { id },
                attributes: ['id', 'nombres', 'apellidos', 'fecha_ingreso_reciente', 'hora_ingreso_reciente', 'id_medico'],
            });

            if (!expediente) {
                return res.status(404).json({ msg: 'Expediente no encontrado' });
            }

            const cuenta = await Cuenta.findOne({
                where: { id_expediente: id },
                order: [['createdAt', 'DESC']],
            });

            if (!cuenta) {
                return res.status(404).json({ msg: 'No se encontró cuenta para este expediente' });
            }

            const id_cuenta = cuenta.id;

            // Laboratorio de la admision (pagado o no): la Cuenta Total lo muestra completo.
            const cuentasLab = await labsDeAdmision(id);
            const ids_cuenta_lab = cuentasLab.map(c => c.id);

            let nombremedico = 'NO ASIGNADO';
            if (expediente.id_medico) {
                const medico = await Medico.findOne({
                    where: { id: expediente.id_medico },
                    attributes: ['nombre'],
                });
                nombremedico = medico?.nombre ?? 'NO ASIGNADO';
            }

            let numerohabitacion = 'NO ASIGNADO';
            const habitacion = await Habitaciones.findOne({
                where: { ocupante: id },
                order: [['createdAt', 'DESC']],
                attributes: ['numero'],
            });
            numerohabitacion = habitacion?.numero ?? 'NO ASIGNADO';

            const [
                consumos,
                consumosComunes,
                consumosMedicamentos,
                consumosAnestesicos,
                consumosQuirurgicos,
                examenes,
                salaOperaciones,
                honorarios,
                detallesHabitacion,
            ] = await Promise.all([
                Consumo.findAll({
                    where: { id_cuenta },
                    include: [{ model: Servicio, attributes: ['descripcion', 'precio'] }],
                    attributes: ['id', 'cantidad', 'descripcion', 'subtotal', 'estado'],
                }),
                MovimientoComun.findAll({
                    where: { id_cuenta, estado: 1 },
                    include: [{ model: Comun, attributes: ['nombre'] }],
                    attributes: ['id', 'descripcion', 'cantidad', 'precio_venta', 'total', 'estado'],
                }),
                MovimientoMedicamentos.findAll({
                    where: { id_cuenta, estado: 1 },
                    include: [{ model: Medicamento, attributes: ['nombre'], where: { anestesico: { [Op.eq]: 1 } }, required: true }],
                    attributes: ['id', 'descripcion', 'cantidad', 'precio_venta', 'total', 'estado'],
                }),
                MovimientoMedicamentos.findAll({
                    where: { id_cuenta, estado: 1 },
                    include: [{ model: Medicamento, attributes: ['nombre'], where: { anestesico: { [Op.eq]: 0 } }, required: true }],
                    attributes: ['id', 'descripcion', 'cantidad', 'precio_venta', 'total', 'estado'],
                }),
                MovimientoQuirurgico.findAll({
                    where: { id_cuenta, estado: 1 },
                    include: [{ model: Quirurgico, attributes: ['nombre'] }],
                    attributes: ['id', 'descripcion', 'cantidad', 'precio_venta', 'total', 'estado'],
                }),
                ids_cuenta_lab.length
                    ? Examenes.findAll({
                        where: { id_cuenta: { [Op.in]: ids_cuenta_lab }, estado: { [Op.ne]: 4 } },
                        include: [{ model: ExamenAlmacenado, attributes: ['nombre'] }],
                        attributes: ['id', 'total', 'estado'],
                    })
                    : [],
                SalaOperaciones.findAll({
                    where: { id_cuenta },
                    include: [{ model: Categoria, attributes: ['categoria'] }],
                    attributes: ['id', 'descripcion', 'horas', 'total'],
                }),
                Honorario.scope('conInterno').findAll({
                    where: { id_cuenta },
                    attributes: ['id', 'id_medico', 'descripcion', 'total'],
                    include: [{ model: Medico, attributes: ['nombre'] }],
                }),
                DetalleHabitaciones.findAll({
                    where: { id_cuenta, estado: 1 },
                    attributes: ['tipo_habitacion', 'costo_base', 'ingreso', 'salida', 'id_habitacion'],
                }),
            ]);

            const { honorariosNormales, EmergenciasMedicoInterno, medicoInterno } = separarInterno(honorarios);

            // Cargar habitaciones para saber cuáles son ambulatorias
            const idsHabitacion = [...new Set(detallesHabitacion.map(d => d.id_habitacion).filter(Boolean))];
            const habitacionesMap = {};
            if (idsHabitacion.length > 0) {
                const habs = await Habitaciones.findAll({
                    where: { id: idsHabitacion },
                    attributes: ['id', ...TARIFAS_HAB],
                });
                habs.forEach(h => { habitacionesMap[h.id] = h; });
            }

            let costoTotal = 0.0;
            let costoIntensivo = 0.0;
            // Dias de estancia = dias cobrados (corte 2 PM), no resta de fechas.
            let diasEstancia = 0;
            const opcParcial = await opcionesCosto(cuenta);
            for (const detalle of detallesHabitacion) {
                const cobro = costoDetalleHabitacion(detalle, habitacionesMap[detalle.id_habitacion], opcParcial);
                const costo = cobro.costo;
                diasEstancia += cobro.cantidad;

                if (detalle.tipo_habitacion === 'Intensivo') {
                    costoIntensivo += costo;
                } else {
                    costoTotal += costo;
                }
            }

            const fechaFormateada = expediente.fecha_ingreso_reciente
                ? `${expediente.fecha_ingreso_reciente}T${expediente.hora_ingreso_reciente || '00:00:00'}`
                : null;

            // Ultima habitacion utilizada en esta cuenta: sirve para mostrar numero
            // y tipo de servicio (Privada / Semi-privada / etc.) incluso si el
            // paciente ya egreso (ahi 'ocupante' queda vacio). No depende de estado.
            let tipoServicio = 'NO ASIGNADO';
            const ultimoDetalleHab = await DetalleHabitaciones.findOne({
                where: { id_cuenta },
                order: [['ingreso', 'DESC']],
                attributes: ['tipo_habitacion', 'id_habitacion'],
            });
            if (ultimoDetalleHab) {
                tipoServicio = ultimoDetalleHab.tipo_habitacion || 'NO ASIGNADO';
                if (ultimoDetalleHab.id_habitacion) {
                    const habUsada = await Habitaciones.findByPk(ultimoDetalleHab.id_habitacion, { attributes: ['numero'] });
                    if (habUsada && habUsada.numero) numerohabitacion = habUsada.numero;
                }
            }

            return res.status(200).json({
                nombremedico,
                numerohabitacion,
                tipoServicio,
                fechaFormateada,
                // Fecha/hora de egreso (hora GT) para los informes de cuenta total.
                fechaEgreso: cuenta.fecha_egreso ?? null,
                horaEgreso:  cuenta.hora_egreso  ?? null,
                ...descuentoDe(cuenta),
                costoTotal:     parseFloat(costoTotal.toFixed(2)),
                costoIntensivo: parseFloat(costoIntensivo.toFixed(2)),
                diasEstancia,
                consumos:               consumos.map(i => ({ ...i.toJSON(), subtotal: parseFloat(i.subtotal || 0) || 0 })),
                consumosComunes:        consumosComunes.map(i => ({ ...i.toJSON(), total: parseFloat(i.total || 0) || 0 })),
                consumosMedicamentos:   consumosMedicamentos.map(i => ({ ...i.toJSON(), total: parseFloat(i.total || 0) || 0 })),
                consumosAnestesicos:    consumosAnestesicos.map(i => ({ ...i.toJSON(), total: parseFloat(i.total || 0) || 0 })),
                consumosQuirurgicos:    consumosQuirurgicos.map(i => ({ ...i.toJSON(), total: parseFloat(i.total || 0) || 0 })),
                examenes:               examenes.map(i => ({ ...i.toJSON(), total: parseFloat(i.total || 0) || 0 })),
                salaOperaciones:        salaOperaciones.map(i => ({ ...i.toJSON(), total: parseFloat(i.total || 0) || 0 })),
                honorarios:             honorariosNormales.map(i => ({ ...i.toJSON(), total: parseFloat(i.total || 0) || 0 })),
                EmergenciasMedicoInterno,
                medicoInterno,
            });

        } catch (error) {
            console.error('Error al obtener cuenta parcial:', error);
            return res.status(500).json({ msg: 'Error al obtener datos de cuenta parcial', error: error.message });
        }
    },
};

