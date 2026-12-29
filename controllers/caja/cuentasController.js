'use strict'
const Sequelize = require('sequelize');
const db = require("../../models");
const { ordenDe } = require("../../utils/ordenLista");
const tiempo = require("../../utils/tiempo");
const { montoDescuento } = require("../../utils/descuento");
const { itemsDeCuenta, labsDeAdmision } = require("./consumosController");
const { cobradasDelDia } = require("./ventaLibreController");
const { rangoCorteUtc } = require("../../utils/corteCaja");
const nombresUsuarios = require("../../utils/nombresUsuarios");
const Cuenta = db.cuentas;
const Expediente = db.expedientes;
const detallePagoCuentas = db.detalle_pago_cuentas;
const Seguro = db.seguros;
const PagoSeguro = db.lab_pago_seguros;
const Op = db.Sequelize.Op;
const MovimientoMedicamento = db.detalle_consumo_medicamentos;
const MovimientoComun = db.detalle_consumo_comunes;
const MovimientoQuirurgico = db.detalle_consumo_quirugicos;
const Medicamento = db.medicamentos;
const DetalleHabitacion = db.detalle_habitaciones

// Calcula el desglose de una cuenta para el corte/tabla: honorarios, laboratorio cobrado
// aqui con el cobro anterior y el total de hospital = total_pagado - ambos.
// Devuelve strings con 2 decimales. Se usa en listPay y listCortesPerDate.
async function desgloseCuenta(c, plain) {
    const honorarios = await db.detalle_honorarios.sum('total', {
        where: { id_cuenta: c.id, estado: { [Op.ne]: 100 } }
    }) || 0;

    // El laboratorio se cobra en su caja (lab_cuentas); aqui solo cuenta lo que se
    // haya cobrado de laboratorio en la caja del hospital con el cobro anterior.
    const laboratorio = parseFloat(plain.pagado_laboratorio) || 0;

    const totalPagado = parseFloat(plain.total_pagado) || 0;
    return {
        total_honorarios: parseFloat(honorarios).toFixed(2),
        total_laboratorio: parseFloat(laboratorio).toFixed(2),
        total_hospital: Math.max(0, totalPagado - parseFloat(honorarios) - parseFloat(laboratorio)).toFixed(2)
    };
}

// Totales REALES por categoria de una cuenta (para el cobro separado):
//   honorarios  = suma de detalle_honorarios (excluye anulados, estado 100)
//   laboratorio = suma de examenes de la cuenta de laboratorio del ingreso
//   hospital    = resto del total de la cuenta (total - honorarios - laboratorio)
async function totalesPorCategoria(cuenta) {
    const honorarios = parseFloat(await db.detalle_honorarios.sum('total', {
        where: { id_cuenta: cuenta.id, estado: { [Op.ne]: 100 } }
    }) || 0);

    // La cuenta del hospital no incluye laboratorio (los examenes viven en lab_cuentas y
    // se cobran en su caja). Aqui solo se informa el laboratorio de la admision.
    const labs = await labsDeAdmision(cuenta.id_expediente);
    let laboratorio = 0;
    let laboratorioAbierto = 0;
    for (const l of labs) {
        const examenes = parseFloat(await db.examenes_realizados.sum('total', { where: { id_cuenta: l.id, estado: { [Op.ne]: 4 } } }) || 0);
        laboratorio += examenes;
        if (Number(l.estado) === 1) laboratorioAbierto += Math.max(0, examenes - (parseFloat(l.total_pagado) || 0));
    }
    // Abonos a laboratorio hechos antes en la caja del hospital (cobro anterior).
    const laboratorioPendiente = Math.max(0, laboratorioAbierto - (parseFloat(cuenta.pagado_laboratorio) || 0));

    const hospital = Math.max(0, (parseFloat(cuenta.total) || 0) - honorarios);
    return { hospital, honorarios, laboratorio, laboratorioPendiente };
}

// Desglose de cobro: hospital y honorarios se cobran en la caja del hospital;
// laboratorio en la caja del laboratorio (aqui solo se informa su estado).
async function desgloseDe(cuenta) {
    const tot = await totalesPorCategoria(cuenta);
    const cat = (total, pagado) => ({
        total: +(Number(total) || 0).toFixed(2),
        pagado: +(Number(pagado) || 0).toFixed(2),
        pendiente: +Math.max(0, (Number(total) || 0) - (Number(pagado) || 0)).toFixed(2)
    });
    // El descuento validado se resta de la parte de hospital (honorarios son del medico).
    const descuento = +Math.min(montoDescuento(cuenta), tot.hospital).toFixed(2);
    const hospital = cat(tot.hospital - descuento, cuenta.pagado_hospital);
    const honorarios = cat(tot.honorarios, cuenta.pagado_honorarios);
    const laboratorio = {
        total: +tot.laboratorio.toFixed(2),
        pendiente: +tot.laboratorioPendiente.toFixed(2),
        pagado: +Math.max(0, tot.laboratorio - tot.laboratorioPendiente).toFixed(2)
    };
    const pendientes = [
        ...(hospital.pendiente > 0 ? ['hospital'] : []),
        ...(honorarios.pendiente > 0 ? ['honorarios'] : []),
        ...(laboratorio.pendiente > 0 ? ['laboratorio'] : [])
    ];
    return { id_cuenta: cuenta.id, descuento, hospital, honorarios, laboratorio, pendientes, solvente: pendientes.length === 0 };
}

// Cierra la cuenta (estado 0, expediente solvente) solo si hospital, honorarios y
// laboratorio estan pagados. Lo llama tambien la caja del laboratorio al cobrar.
async function cerrarCuentaSiSolvente(cuenta, transaction) {
    const d = await desgloseDe(cuenta);
    if (d.solvente && Number(cuenta.estado) !== 0) {
        await cuenta.update({ estado: 0 }, { transaction });
        await Expediente.update({ solvencia: 1 }, { where: { id: cuenta.id_expediente }, transaction });
    }
    return d;
}

// Reingreso tras una cuenta parcial: cierra la habitacion de `cuenta` en el corte y
// abre una cuenta NUEVA en cero con la misma habitacion y tarifa desde ese corte.
// (detalle_habitaciones: salida en wall-clock GT, ingreso en UTC real.)
async function abrirCuentaDesdeCorte(cuenta, fechaCorte, horaCorte, usuario, t) {
    const salidaCorte = tiempo.desdeFormulario(fechaCorte, horaCorte);
    const detalleAnterior = await DetalleHabitacion.findOne({
        where: { id_cuenta: cuenta.id, estado: 1 },
        order: [['ingreso', 'DESC']],
        transaction: t
    });
    await DetalleHabitacion.update(
        { salida: salidaCorte },
        { where: { id_cuenta: cuenta.id, estado: 1, salida: null }, transaction: t }
    );
    const nueva = await Cuenta.create({
        numero: 1,
        fecha_ingreso: fechaCorte,
        hora_ingreso: horaCorte,
        motivo: cuenta.motivo ?? null,
        motivo_egreso: null,
        descripcion: null,
        otros: null,
        total: 0,
        estado: 1,
        total_pagado: 0,
        pendiente_de_pago: 0,
        descuento: 0,
        solicitud_descuento: 3,
        subtotal: 0,
        tipo: cuenta.tipo,
        tipo_paciente: cuenta.tipo_paciente ?? null,
        id_expediente: cuenta.id_expediente,
        created_by: usuario,
        updated_by: usuario,
    }, { transaction: t });
    await nueva.update({ numero: nueva.id }, { transaction: t });
    if (detalleAnterior) {
        await DetalleHabitacion.create({
            id_cuenta: nueva.id,
            id_habitacion: detalleAnterior.id_habitacion,
            tipo_habitacion: detalleAnterior.tipo_habitacion,
            estado: 1,
            costo_base: detalleAnterior.costo_base,
            ingreso: new Date(salidaCorte.getTime() + 6 * 60 * 60 * 1000),
            salida: null,
            created_by: usuario,
            updated_by: usuario,
        }, { transaction: t });
    }
    return nueva;
}

// Cuentas cerradas (y ventas libres) del corte de caja del dia `fecha`. El corte
// es de 3 PM a 3 PM (ver utils/corteCaja); updatedAt se guarda en UTC.
async function cortesDelDia(fecha) {
    const cuentas = await Cuenta.findAll({
        include: [
            { model: Expediente, include: [{ model: db.medicos, as: 'medico' }] },
            { model: db.detalle_pago_cuentas }
        ],
        where: {
            estado: 0,
            [Op.or]: [
                { fecha_cobro: rangoCorteUtc(fecha) },
                { fecha_cobro: null, updatedAt: rangoCorteUtc(fecha) }
            ]
        }
    });
    // El corte de hospital debe reflejar SOLO los consumos de hospital. El total
    // de la cuenta incluye, además, honorarios médicos y exámenes de laboratorio
    // (se suman al egresar). Aquí los restamos para dejar solo lo de hospital:
    //   total_hospital = total_pagado - honorarios - laboratorio
    // Honorarios: ligados directo a la cuenta. Laboratorio: en la lab_cuenta de la
    // admisión (misma que cobró el egreso). Honorarios y lab van en sus propios cortes.
    const rows = await Promise.all(cuentas.map(async (c) => {
        const plain = c.get({ plain: true });

        const honorarios = await db.detalle_honorarios.sum('total', {
            where: { id_cuenta: c.id, estado: { [Op.ne]: 100 } }
        }) || 0;

        // Laboratorio: se cobra en su caja (lab_cuentas), no en esta cuenta. Solo se
        // descuenta lo cobrado de laboratorio aqui con el cobro anterior.
        const laboratorio = parseFloat(plain.pagado_laboratorio) || 0;

        const totalPagado = parseFloat(plain.total_pagado) || 0;
        const totalHospital = Math.max(0, totalPagado - parseFloat(honorarios) - parseFloat(laboratorio));

        plain.total_honorarios = parseFloat(honorarios).toFixed(2);
        plain.total_laboratorio = parseFloat(laboratorio).toFixed(2);
        plain.total_hospital = totalHospital.toFixed(2);
        // Descuento validado (ya rebajado de lo cobrado): mismo tope que desgloseDe.
        plain.total_descuento = Math.min(montoDescuento(plain), Math.max(0, (parseFloat(plain.total) || 0) - parseFloat(honorarios))).toFixed(2);

        // Categoría del paciente para el corte. Se usa el campo cuentas.tipo_paciente
        // (guardado al asignar habitación / reingreso / emergencia). Para cuentas
        // viejas sin ese campo, se cae a la deducción por costo (Emergencia por tipo
        // de habitación; el resto comparando costo_base con las columnas de costo).
        let categoria = plain.tipo_paciente || null;
        if (!categoria) {
            categoria = 'Hospitalización';
            const detalleHab = await db.detalle_habitaciones.findOne({
                where: { id_cuenta: c.id },
                order: [['id', 'ASC']]
            });
            if (detalleHab) {
                if (detalleHab.tipo_habitacion === 'Emergencia') {
                    categoria = 'Emergencia';
                } else if (detalleHab.id_habitacion) {
                    const hab = await db.habitaciones.findByPk(detalleHab.id_habitacion);
                    if (hab) {
                        const base = parseFloat(detalleHab.costo_base);
                        if (parseFloat(hab.costo_ambulatorio) === base) categoria = 'Ambulatorio';
                        else if (parseFloat(hab.costo_estudio_de_sueno) === base) categoria = 'Estudio de sueño';
                        else if (parseFloat(hab.costo_quimioterapia) === base) categoria = 'Quimioterapia';
                        else categoria = 'Hospitalización';
                    }
                }
            }
        }
        plain.categoria = categoria;

        // Número de factura de la cuenta (si existe).
        const factura = await db.facturas.findOne({
            where: { id_cuenta_hospital: c.id },
            attributes: ['numero'],
            order: [['id', 'DESC']]
        });
        plain.numero_factura = (factura && factura.numero) ? factura.numero : null;
        return plain;
    }));

    // Quien cobro cada rubro (los pagos sin categoria cubren ambos).
    const filas = rows.concat(await cobradasDelDia(fecha));
    const nombres = await nombresUsuarios(filas.flatMap((f) => f.detalle_pago_cuentas.map((p) => p.created_by)));
    return filas.map((f) => {
        const cobro = (categoria) => [...new Set(f.detalle_pago_cuentas
            .filter((p) => p.created_by && (!p.categoria || p.categoria === categoria))
            .map((p) => nombres[p.created_by] || p.created_by))].join(', ') || 'Sin registro';
        return { ...f, cobrado_por: cobro('hospital'), cobrado_por_honorarios: cobro('honorarios') };
    });
}

module.exports = {
    cortesDelDia,
    desgloseDe,
    cerrarCuentaSiSolvente,
    create(req, res) {
        let form = req.body
        const datos = {
            numero: form.numero,
            fecha_ingreso: form.fecha_ingreso,
            motivo: form.motivo,
            descripcion: form.descripcion,
            otros: form.otros,
            total: form.total,
            estado: 1,
            id_expediente: form.id_expediente,
            created_by: req.user?.user ?? req.body.user,
            descuento: 0.0,
            solicitud_descuento: 3,
            tipo: form.tipo_cuenta
         };

        Cuenta.create(datos)
        .then(tipo => {
            return tipo.update({ numero: tipo.id });
        })
        .then(updatedTipo => {
            console.log(updatedTipo);
            res.send(updatedTipo);
        })
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
                    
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

        //var condition = busqueda ? { [Op.or]:[{ '$Expediente.expediente$': { [Op.like]: `%${busqueda}%` } }, { '$Expediente.nombres$': { [Op.like]: `%${busqueda}%` } }, { '$Expediente.apellidos$': { [Op.like]: `%${busqueda}%` } }] } : null ;
        var condition = {estado: 1}
        console.log(busqueda)
        Cuenta.findAndCountAll({ 
            include: [
                {
                    model: Expediente,
                }
            ],
            where: condition,order:[[`${criterio}`,`${order}`]],limit,offset})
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

    listNoPay(req, res) {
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
        // Las emergencias tienen su propia pestaña (?emergencia=1).
        var condition = req.query.emergencia === '1'
            ? { estado: 1, tipo_paciente: 'Emergencia' }
            : { estado: 1, [Op.or]: [{ tipo_paciente: null }, { tipo_paciente: { [Op.ne]: 'Emergencia' } }] }

        const estadosExcluidos = [1, 3, 4, 5];

        Cuenta.findAndCountAll({
            include: [
                {
                    model: Expediente,
                    where: {
                       estado: {
                         [Op.notIn]: estadosExcluidos
                       },
                       // Los pacientes de seguro van a "Seguros por cobrar", no aquí.
                       es_seguro: 0
                    },
                    required: true
                }
            ],
            where: condition,order:[[`${criterio}`,`${order}`]],limit,offset})
        .then(async data => {
        // Estado de pago por fila: que falta pagar (hospital, honorarios, laboratorio).
        // Una cuenta egresada que ya esta pagada completa (hospital, honorarios y
        // laboratorio) se cierra aqui y deja de listarse: cubre los cobros hechos
        // por flujos que no la cerraban y las cuentas corregidas a mano.
        // ponytail: efecto en un GET; si se unifica el cierre en todos los cobros, quitar.
        const filas = [];
        for (const c of data.rows) {
            const d = await desgloseDe(c);
            if (d.solvente && c.fecha_egreso) {
                await cerrarCuentaSiSolvente(c);
                continue;
            }
            // pendiente_de_pago calculado (con descuento): el campo guardado puede estar desfasado.
            filas.push({ ...c.toJSON(), pendientes_pago: d.pendientes, descuento_monto: d.descuento,
                pendiente_de_pago: +(d.hospital.pendiente + d.honorarios.pendiente).toFixed(2) });
        }
        data = { count: data.count - (data.rows.length - filas.length), rows: filas };
        const response = getPagingData(data, page, limit);

        console.log('response: '+JSON.stringify(response))
        res.send({total:response.totalItems,last_page:response.totalPages, current_page: page+1, from:response.currentPage,to:response.totalPages,data:response.referido});
        })
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },

    listNoPayParcial(req, res) {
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
        var condition = { estado:10}


        Cuenta.findAndCountAll({ 
            include: [
                {
                    model: Expediente,
                    // La cuenta congelada (10) se cobra aqui aunque el paciente siga en su area.
                    required: true
                }
            ],
            where: condition,order:[[`${criterio}`,`${order}`]],limit,offset})
        .then(data => {

        console.log('data: '+JSON.stringify(data.rows))
        const response = getPagingData(data, page, limit);

        console.log('response: '+JSON.stringify(response))
        res.send({total:response.totalItems,last_page:response.totalPages, current_page: page+1, from:response.currentPage,to:response.totalPages,data:response.referido});
        })
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },

    async listCortesPerDate(req, res) {
        try {
            res.send(await cortesDelDia(req.query.fecha_corte.split(' ')[0]));
        } catch (error) {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

    listNoPayDiscountRequest(req, res) {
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

        const busqueda = req.query.search || "";
        const page = req.query.page - 1;
        const size = req.query.limit;
        const criterio = req.query.criterio;
        const order = req.query.order;
        const { limit, offset } = getPagination(page, size);

        let condition = {
            estado: 1,
            [Op.and]: [
                {
                [Op.or]: [
                    // Egresados con cuenta por cobrar.
                    {
                        "$expediente.solvencia$": 0,
                        "$expediente.estado$": { [Op.in]: [0, 6, 7, 8, 9] },
                        solicitud_descuento: { [Op.in]: [2, 3, 4] },
                    },
                    // Solicitudes hechas desde enfermeria con el paciente aun internado, y
                    // descuentos validados de cuentas aun sin pagar (para poder quitarlos).
                    { solicitud_descuento: { [Op.in]: [1, 2] } },
                ]
                }
            ]
        };

        // si viene algo en búsqueda, lo agrego al Op.and
        if (busqueda) {
            condition[Op.and].push({
                [Op.or]: [
                { numero: { [Op.like]: `%${busqueda}%` } }, // está en Cuenta
                { "$expediente.nombres$": { [Op.like]: `%${busqueda}%` } }, // viene de Expediente
                { "$expediente.apellidos$": { [Op.like]: `%${busqueda}%` } } // viene de Expediente
                ]
            });
        }

        Cuenta.findAndCountAll({
            include: [
                {
                    model: Expediente,
                }
            ],
            where: condition,
            order: [[`${criterio}`, `${order}`]],
            limit,
            offset
        })
            .then(async data => {
                // Pendiente real (hospital + honorarios) para que gerencia vea cuanto se debe.
                const filas = [];
                for (const c of data.rows) {
                    // Paciente aun internado: total en vivo (cuenta.total se calcula al egreso). No se guarda.
                    if (!c.fecha_egreso) c.setDataValue('total', +(await itemsDeCuenta(c.id)).reduce((acc, it) => acc + (Number(it.total) || 0), 0).toFixed(2));
                    const d = await desgloseDe(c);
                    filas.push({ ...c.toJSON(), descuento_monto: d.descuento,
                        pendiente_de_pago: +(d.hospital.pendiente + d.honorarios.pendiente).toFixed(2) });
                }
                const response = getPagingData({ count: data.count, rows: filas }, page, limit);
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
                console.log(error);
                return res
                    .status(400)
                    .json({ msg: "Ha ocurrido un error, por favor intente más tarde" });
            });
    },

    listPay(req, res) {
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

        // La tabla del corte de hospital filtra por FECHA DE EGRESO del paciente.
        const fechaEgreso = req.query.fecha_egreso;
        var condition = { estado: 0 };
        if (fechaEgreso) condition.fecha_egreso = fechaEgreso;
        // Busca por numero de cuenta o por nombre del paciente.
        if (busqueda) condition[Op.or] = [
            { id: { [Op.like]: `%${busqueda}%` } },
            Sequelize.where(Sequelize.fn('CONCAT', Sequelize.col('expediente.nombres'), ' ', Sequelize.fn('COALESCE', Sequelize.col('expediente.apellidos'), '')), { [Op.like]: `%${busqueda}%` })
        ];
        Cuenta.findAndCountAll({
            include: [
                // Medico tratante: se muestra en el detalle de la factura.
                { model: Expediente, include: [{ model: db.medicos, as: 'medico', attributes: ['id', 'nombre'] }] }
            ],
            where: condition,order: ordenDe(criterio, order, Expediente, ['id', 'numero', 'motivo', 'total', 'total_pagado', 'pendiente_de_pago', 'fecha_egreso', 'createdAt']),limit,offset})
        .then(async data => {
            const response = getPagingData(data, page, limit);
            // Agregar el desglose (hospital / honorarios / laboratorio) a cada fila.
            const filas = await Promise.all(response.referido.map(async (c) => {
                const plain = c.get({ plain: true });
                const d = await desgloseCuenta(c, plain);
                plain.total_hospital = d.total_hospital;
                plain.total_honorarios = d.total_honorarios;
                plain.total_laboratorio = d.total_laboratorio;
                plain.fecha_cobro = plain.fecha_cobro || plain.updatedAt; // UTC
                return plain;
            }));
            res.send({total:response.totalItems,last_page:response.totalPages, current_page: page+1, from:response.currentPage,to:response.totalPages,data:filas});
        })
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },

    find (req, res) {
        const id = req.params.id;

        return Cuenta.findByPk(id)
        .then(cuenta => res.status(200).send(cuenta))
        .catch(error => res.status(400).send(error))
    },

    findByExp (req, res) {
        const id = req.params.id

        return Cuenta.find(id_expediente => id_expediente === id)
        .then(cuenta => res.status(200).send(cuenta))
        .catch(error => res.status(400).send(error))
    },

    update (req, res) {
        let form = req.body.form
        Cuenta.update(
            { 
                numero: form.numero,
                fecha_ingreso: form.fecha_ingreso,
                motivo: form.motivo,
                descripcion: form.descripcion,
                otros: form.otros,
                total: form.total,
                estado: form.estado,
                updated_by: req.user?.user ?? req.body.user
            },
            { where: { 
                id: form.id 
            } }
        )
        .then(cuenta => res.status(200).send('El registro ha sido actualizado'))
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },

    updateMotivoIngreso(req, res) {
        console.log(req.body)
        Cuenta.update(
            { motivo: req.body.motivo },
            { where: { 
                id_expediente: req.body.id,
                estado: 1 
            } }
        )
        .then(cuenta => res.status(200).send('La nota de ingreso ha sido actualizada'))
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },

    updateMotivoEgreso(req, res) {
        Cuenta.update(
            // undefined (otras areas): Sequelize no toca la columna.
            { motivo_egreso: req.body.motivo_egreso, observaciones_emergencia: req.body.observaciones_emergencia },
            { where: { 
                id_expediente: req.body.id,
                estado: 1
            } }
        )
        .then(cuenta => res.status(200).send('El motivo de egreso ha sido actualizado'))
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },

    activate (req, res) {
        Cuenta.update(
            { estado: 1 },
            { where: { 
                id: req.body.id 
            } }
        )
        .then(cuenta => res.status(200).send('El registro ha sido activado'))
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },

    deactivate (req, res) {
        if (req.body.tipo === 'finiquito'){
            Cuenta.update(
                { 
                    estado: 0,
                    total_pagado: req.body.total_pagado,
                    pendiente_de_pago: req.body.pendiente_de_pago
                },
                // Idempotente: solo se finiquita una cuenta que no este cerrada.
                { where: {
                    id: req.body.id,
                    estado: { [Op.ne]: 0 }
                } }
            )
            .then(([actualizadas]) =>{
                if (!actualizadas) {
                    return res.status(409).json({ msg: 'Esta cuenta ya fue pagada' });
                }
                Expediente.update(
                    {solvencia: 1},
                    {where: {
                        id: req.body.id_expediente
                    }}
                ).catch((error)=>{console.error(error)})
                detallePagoCuentas.create(
                    {
                        efectivo: req.body.efectivo,
                        tarjeta: req.body.tarjeta,
                        recargoTarjeta: req.body.recargoTarjeta,
                        deposito: req.body.deposito,
                        cheque: req.body.cheque,
                        seguro: req.body.seguro,
                        transferencia: req.body.transferencia,
                        total: req.body.total,
                        tipo: req.body.tipo,
                        id_cuenta: req.body.id,
                        created_by: req.user?.user ?? null
                    })
                .then(detalle_cuenta =>{
                    console.log(detalle_cuenta)
                    console.log(req.body.seguro)
                    console.log(req.body.id_seguro)
                    if ( parseInt(req.body.seguro)>0){
                    
                        Seguro.update(
                            { 
                                solvente: 0
                            },
                            { where: { 
                                id: req.body.id_seguro
                            } }
                        )
                        .then((seg)=>{
                            console.log(seg)
                        })
                        .catch((errSeg)=>{
                            console.log("---------------pagoSeguros")
                            console.error(errSeg)
                        })
    
                        PagoSeguro.create(
                            {
                                id_detalle_pago_cuenta: detalle_cuenta.id,
                                monto: req.body.seguro,
                                id_seguro: req.body.id_seguro,
                                total: req.body.seguro,
                                pagado: 0,
                                por_pagar: req.body.seguro
                            })
                            .then((pagoseg)=>{
                                res.status(200).send('El registro ha sido desactivado')
                            }

                            )
                            .catch((errSeg)=>{
                                console.error(errSeg)
                            })
                        
                    }else{
                        res.status(200).send('El registro ha sido desactivado')
                    }

                })
                .catch(error=>{
                    console.log(error)
                    return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
                })
                
            })
            .catch(error => {
                console.log(error)
                return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
            });
        } else {
            // Idempotente: el abono solo se aplica si lo pagado sigue siendo lo que vio la
            // pantalla (total_pagado - este abono). Un segundo clic ya no cuadra y no
            // duplica el pago en el corte.
            const pagadoAntes = parseFloat(req.body.total_pagado) - (parseFloat(req.body.total) || 0);
            // Sin total_pagado en la peticion (otros usos del endpoint) no se puede comparar.
            const condicionPagado = Number.isFinite(pagadoAntes)
                ? (pagadoAntes < 0.005
                    ? { [Op.or]: [{ total_pagado: pagadoAntes.toFixed(2) }, { total_pagado: null }] }
                    : { total_pagado: pagadoAntes.toFixed(2) })
                : {};
            Cuenta.update(
                { 
                    total_pagado: req.body.total_pagado,
                    pendiente_de_pago: req.body.pendiente_de_pago
                },
                { where: { 
                    id: req.body.id,
                    estado: { [Op.ne]: 0 },
                    ...condicionPagado
                } }
            )
            .then(([actualizadas]) =>{
                if (!actualizadas) {
                    return res.status(409).json({ msg: 'La cuenta cambió o este abono ya se registró. Actualice e intente de nuevo.' });
                }
                detallePagoCuentas.create(
                    {
                        efectivo: req.body.efectivo,
                        tarjeta: req.body.tarjeta,
                        recargoTarjeta: req.body.recargoTarjeta,
                        deposito: req.body.deposito,
                        cheque: req.body.cheque,
                        seguro: req.body.seguro,
                        transferencia: req.body.transferencia,
                        total: req.body.total,
                        tipo: req.body.tipo,
                        id_cuenta: req.body.id,
                        created_by: req.user?.user ?? null
                    })
                .then(detalle_cuenta =>res.status(200).send('El registro ha sido desactivado'))
                .catch(error=>{
                    console.log(error)
                    return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
                })
            })
            .catch(error => {
                console.log(error)
                return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
            });
        }
    },

    onPay (req, res) {
        Cuenta.update(
            { 
                estado: 0,
                tipo_de_pago: req.body.tipo
             },
            { where: { 
                id: req.body.id 
            } }
        )
        .then(cuenta =>res.status(200).send('La cuenta ha sido pagada'))
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },

    get (req, res) {
        return Cuenta.findAll()
        .then(data => {
            res.send(data);
        })
        .catch(error => {
            console.log(error)
            res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },

    getByAccount (req, res) {
        Cuenta.findAll({
            where:{
                id: req.query.id,
                estado: 0,
                pendiente_de_pago: 0
            },
            include: [{ model: db.detalle_pago_cuentas, as: 'detalle_pago_cuentas' }] 
        })
        .then(data => {
            res.send(data);
        })
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },
    
    getByExp (req, res) {
        console.log(req.query)
        console.log("HOLA")
        return Cuenta.findAll({
            where: {
                id_expediente: req.query.id,
                estado: 1
            }
        })
            .then(tipo => res.status(200).send(tipo))
            .catch(error => {
                console.log(error)
                res.status(400).send(error)
            })
    },

    // Gerencia quita un descuento ya validado mientras la cuenta no este pagada (1 abierta,
    // 10 parcial). Queda en 3 (sin descuento) para poder solicitar otro; se registra en la bitacora.
    async quitarDescuento(req, res) {
        if (Number(req.user?.id_tipo_usuario) !== 1) return res.status(403).json({ msg: 'Solo gerencia puede quitar descuentos' });
        const usuario = req.user?.user ?? null;
        const t = await db.sequelize.transaction();
        try {
            const cuenta = await Cuenta.findByPk(req.body.id, { transaction: t });
            if (!cuenta) { await t.rollback(); return res.status(404).json({ msg: 'Cuenta no encontrada' }); }
            const anterior = { descuento: cuenta.descuento, tipo_descuento: cuenta.tipo_descuento };
            const [filas] = await Cuenta.update(
                { solicitud_descuento: 3, descuento: 0, tipo_descuento: 0, updated_by: usuario },
                { where: { id: cuenta.id, solicitud_descuento: 1, estado: { [Op.in]: [1, 10] } }, transaction: t }
            );
            if (!filas) { await t.rollback(); return res.status(409).json({ msg: 'La cuenta no tiene un descuento validado o ya fue pagada' }); }
            // Egresada: el pendiente vuelve a incluir lo descontado (sin egreso lo calcula el egreso).
            if (cuenta.fecha_egreso) {
                await cuenta.reload({ transaction: t });
                const d = await desgloseDe(cuenta);
                await cuenta.update({ pendiente_de_pago: +(d.hospital.pendiente + d.honorarios.pendiente).toFixed(2) }, { transaction: t });
            }
            const exp = await Expediente.findByPk(cuenta.id_expediente, { attributes: ['nombres', 'apellidos'], transaction: t });
            await db.logs_descuentos_quitados.create({
                area: 'Hospital', id_cuenta: cuenta.id, id_expediente: cuenta.id_expediente,
                nombre_paciente: exp ? `${exp.nombres} ${exp.apellidos}` : null,
                ...anterior, created_by: usuario,
            }, { transaction: t });
            await t.commit();
            return res.status(200).json({ msg: 'Descuento quitado' });
        } catch (error) {
            await t.rollback();
            console.log(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

    // Descuento de hospital. solicitud_descuento: 2 = caja lo solicita, 1 = gerencia lo
    // valida (puede cambiar tipo y valor), 0 = negado. tipo_descuento: 0 = %, 1 = monto Q.
    // Validar solo guarda el descuento: desgloseDe lo resta de lo que cobra la caja.
    async DiscountRequest (req, res) {
        const form = req.body.form || {};
        const solicitud = Number(form.solicitud_descuento);
        try {
            const cuenta = await Cuenta.findByPk(form.id);
            if (!cuenta) return res.status(404).json({ msg: 'Cuenta no encontrada' });

            if (solicitud === 0) {
                await cuenta.update({ solicitud_descuento: 0, descuento: 0, tipo_descuento: 0 });
                return res.status(200).send('El registro ha sido actualizado');
            }
            if (solicitud !== 1 && solicitud !== 2) return res.status(400).json({ msg: 'Solicitud de descuento no valida' });

            const tipo = Number(form.tipo_descuento) === 1 ? 1 : 0;
            const valor = parseFloat(form.descuento);
            // Sin egreso cuenta.total aun no esta calculado: total en vivo.
            const total = cuenta.fecha_egreso
                ? (parseFloat(cuenta.total) || 0)
                : (await itemsDeCuenta(cuenta.id)).reduce((acc, it) => acc + (Number(it.total) || 0), 0);
            if (!(valor > 0)) return res.status(400).json({ msg: 'El descuento debe ser mayor a 0' });
            if (tipo === 0 && valor > 100) return res.status(400).json({ msg: 'El porcentaje no puede ser mayor a 100' });
            if (tipo === 1 && valor > total) return res.status(400).json({ msg: `El descuento no puede ser mayor al total de la cuenta (Q${total.toFixed(2)})` });

            // Idempotente: no se vuelve a solicitar ni validar un descuento ya validado (1).
            const [filas] = await Cuenta.update(
                { solicitud_descuento: solicitud, descuento: valor, tipo_descuento: tipo },
                { where: { id: cuenta.id, [Op.or]: [{ solicitud_descuento: null }, { solicitud_descuento: { [Op.ne]: 1 } }] } }
            );
            if (!filas) return res.status(409).json({ msg: 'Este descuento ya fue validado' });

            // Sin egreso el pendiente lo calcula el egreso (ya resta el descuento).
            if (solicitud === 1 && cuenta.fecha_egreso) {
                await cuenta.reload();
                const d = await desgloseDe(cuenta);
                await cuenta.update({ pendiente_de_pago: +(d.hospital.pendiente + d.honorarios.pendiente).toFixed(2) });
            }
            return res.status(200).send('El registro ha sido actualizado');
        } catch (error) {
            console.log(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

    async getSearch(req, res) {
        const idExpediente = parseInt(req.query.search, 10)// Obtener el id_expediente de la consulta
        console.log("ID Expediente recibido:", idExpediente); 
        try {
          const cuenta = await Cuenta.findAll({
            where: { id_expediente: idExpediente },
            order: [['createdAt', 'DESC']], // Buscar por id_expediente
            include: [{ model: db.expedientes, as: 'expediente' }] 
          });

          let cuentaSeleccionada = null;
          for (const cuentas of cuenta) {
            if (cuentas.dataValues.estado == 1) {
              cuentaSeleccionada = cuentas;
              break;
            }
          }
          if (!cuentaSeleccionada) {
            return res.status(400).json({ msg: 'No se encontró ninguna cuenta activa para este expediente' });
          }
            console.log("Cuenta encontrada:", cuentaSeleccionada);
          if (cuentaSeleccionada) {
            res.send(cuentaSeleccionada); // Enviar la cuenta encontrada
          } else {
            res.status(400).json({ msg: 'No se encontró ninguna cuenta para este expediente' });
          }
        } catch (error) {
            console.error("Error en getSearch:", error);
          return res.status(500).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
      },

    async getTotales(req, res) {
        const idCuenta = req.query.id
        const area = req.params.area;
        if (idCuenta) {

            const condition = {
                [Op.and]: [
                  { id_cuenta: idCuenta },
                  { descripcion: { [Op.like]: `%${area}%` } },
                  { estado: { [Op.eq]: 1 } }
                ]
            };

            const dataMedicamento = await MovimientoMedicamento.findAll({
                include: {
                  model: Medicamento,
                  required: true,
                  where: { anestesico: { [Op.eq]: 1 } } //Para el futuro, por una extraña razón las condiciones están al revés
                },
                where: condition,
                attributes: ['total']
            });

            const dataAnestesico = await MovimientoMedicamento.findAll({
                include: {
                  model: Medicamento,
                  required: true,
                  where: { anestesico: { [Op.eq]: 0 } } //Para el futuro, por una extraña razón las condiciones están al revés
                },
                where: condition,
                attributes: ['total']
            });

            let totalMedicamentos = 0.0
            let totalAnestesicos = 0.0

            dataMedicamento.forEach(element => {
                totalMedicamentos += parseFloat(element.total)
            });

            dataAnestesico.forEach(element => {
                totalAnestesicos += parseFloat(element.total)
            });

            
            const totalComun = (await MovimientoComun.sum('total', {
                where: { 
                    id_cuenta: idCuenta,
                    estado: 1,
                    descripcion: { [Op.like]: `%${area}%` }
                }
            })) || 0;
            
            const totalQuirurgico = (await MovimientoQuirurgico.sum('total', {
                where: { 
                    id_cuenta: idCuenta,
                    estado: 1,
                    descripcion: { [Op.like]: `%${area}%` }
                }
            }) || 0);
    
            const totales = {
                totalMedicamentos: totalMedicamentos,
                totalComun: totalComun,
                totalQuirurgico: totalQuirurgico,
                totalAnestesicos: totalAnestesicos
            }
            
            return res.status(200).json(totales);
        }
        res.status(400).json({ msg: 'No se encontró ninguna cuenta para este expediente' });
        
    },

    // "Pagar cuenta parcial" desde el area: congela lo que el paciente debe hasta ahora
    // (la cuenta actual pasa a estado 10 con su total, para cobrarse en caja) y en el
    // mismo momento lo reingresa: abre una cuenta NUEVA en cero, con la misma habitacion,
    // desde este corte. El paciente sigue en su area con la cuenta nueva.
    // Transaccional e idempotente (un segundo clic no congela ni abre otra cuenta).
    async ingresoParcialPago(req, res) {
        const { id } = req.params; // id del expediente
        const usuario = req.user?.user ?? null;
        const t = await db.sequelize.transaction();
        try {
            const cuenta = await Cuenta.findOne({
                where: { id_expediente: id, estado: 1 },
                order: [['createdAt', 'DESC']],
                transaction: t,
                lock: t.LOCK.UPDATE,
            });
            if (!cuenta) {
                await t.rollback();
                return res.status(404).json({ msg: 'El paciente no tiene una cuenta activa' });
            }
            // Un segundo clic llega despues del primero: la cuenta activa ya es la nueva,
            // recien abierta y en cero; no se vuelve a congelar.
            const recienAbierta = Number(cuenta.total) === 0 && (Date.now() - new Date(cuenta.createdAt).getTime()) < 60 * 1000;
            if (recienAbierta) {
                await t.rollback();
                return res.status(200).json({ msg: 'La cuenta ya está en cuenta parcial' });
            }
            // Sin total del cliente (Panel de administracion) se calcula como la cuenta total.
            const totalApagar = parseFloat(req.body.TotalApagar) > 0
                ? parseFloat(req.body.TotalApagar)
                : +(await itemsDeCuenta(cuenta.id)).reduce((a, i) => a + i.total, 0).toFixed(2);
            if (!(totalApagar > 0)) {
                // No se congela una cuenta en Q0.
                await t.rollback();
                return res.status(400).json({ msg: 'La cuenta no tiene cargos para enviar a cuenta parcial' });
            }

            const corte = tiempo.ahora().toISOString(); // wall-clock GT
            const fechaCorte = corte.slice(0, 10);
            const horaCorte = corte.slice(11, 19);
            await cuenta.update({
                estado: 10,
                total: totalApagar,
                pendiente_de_pago: totalApagar,
                fecha_egreso: fechaCorte,
                hora_egreso: horaCorte,
                updated_by: usuario,
            }, { transaction: t });
            const nueva = await abrirCuentaDesdeCorte(cuenta, fechaCorte, horaCorte, usuario, t);

            await t.commit();
            return res.status(200).json({ msg: 'Cuenta parcial generada', id_cuenta_parcial: cuenta.id, id_cuenta_nueva: nueva.id });
        } catch (error) {
            await t.rollback();
            console.log(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

    // Cobro en caja de la cuenta parcial congelada: registra el pago (corte y metodos de
    // pago) y la cierra. El paciente ya tiene su cuenta nueva desde el corte.
    // Cuentas parciales del flujo anterior (expediente en 9x, sin cuenta nueva): al pagar
    // se abre la cuenta nueva y el paciente vuelve a su area (estado - 90).
    async pagarCuentaParcial(req, res) {
        const { id } = req.params;
        const usuario = req.user?.user ?? req.body.user ?? null;
        const t = await db.sequelize.transaction();
        try {
            const cuenta = await Cuenta.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
            if (!cuenta) {
                await t.rollback();
                return res.status(404).json({ msg: 'Cuenta no encontrada' });
            }
            if (Number(cuenta.estado) !== 10) {
                await t.rollback();
                return res.status(409).json({ msg: 'Esta cuenta parcial ya fue pagada' });
            }

            // Lo que se cobra: hospital + honorarios pendientes (el laboratorio va en su caja).
            const desglose = await desgloseDe(cuenta);
            const pendienteH = desglose.hospital.pendiente;
            const pendienteO = desglose.honorarios.pendiente;
            const metodos = ['efectivo', 'tarjeta', 'deposito', 'cheque', 'seguro', 'transferencia'];
            const disponible = Object.fromEntries(metodos.map(m => [m, parseFloat(req.body[m]) || 0]));
            const pago = metodos.reduce((a, m) => a + disponible[m], 0);
            if (Math.abs(pago - (pendienteH + pendienteO)) >= 0.01) {
                await t.rollback();
                return res.status(400).json({ msg: `El total ingresado (Q${pago.toFixed(2)}) no concuerda con el total a pagar (Q${(pendienteH + pendienteO).toFixed(2)})` });
            }

            // 1) Pagos: hospital primero, luego honorarios (igual que cobrarCategoria).
            let recargo = parseFloat(req.body.recargoTarjeta) || 0;
            const idSeguro = req.body.id_seguro;
            for (const [categoria, monto] of [['hospital', pendienteH], ['honorarios', pendienteO]]) {
                if (monto <= 0) continue;
                let falta = monto;
                const usa = {};
                for (const m of metodos) {
                    const v = Math.min(falta, disponible[m]);
                    usa[m] = +v.toFixed(2);
                    disponible[m] -= v;
                    falta -= v;
                }
                const detalle = await detallePagoCuentas.create({
                    ...usa, recargoTarjeta: recargo, total: +monto.toFixed(2),
                    tipo: 'finiquito', categoria, id_cuenta: cuenta.id, created_by: usuario
                }, { transaction: t });
                recargo = 0;
                if (usa.seguro > 0 && idSeguro) {
                    await Seguro.update({ solvente: 0 }, { where: { id: idSeguro }, transaction: t });
                    await PagoSeguro.create({
                        id_detalle_pago_cuenta: detalle.id, monto: usa.seguro, id_seguro: idSeguro,
                        total: usa.seguro, pagado: 0, por_pagar: usa.seguro
                    }, { transaction: t });
                }
            }

            // 2) Cerrar la cuenta parcial pagada.
            const ahoraGT = tiempo.ahora().toISOString();
            const fechaCorte = cuenta.fecha_egreso || ahoraGT.slice(0, 10);
            const horaCorte = (cuenta.fecha_egreso && cuenta.hora_egreso) || ahoraGT.slice(11, 19);
            const pagH = (parseFloat(cuenta.pagado_hospital) || 0) + pendienteH;
            const pagO = (parseFloat(cuenta.pagado_honorarios) || 0) + pendienteO;
            await cuenta.update({
                estado: 0,
                pagado_hospital: pagH.toFixed(2),
                pagado_honorarios: pagO.toFixed(2),
                total_pagado: (pagH + pagO + (parseFloat(cuenta.pagado_laboratorio) || 0)).toFixed(2),
                pendiente_de_pago: 0,
                fecha_egreso: fechaCorte,
                hora_egreso: horaCorte,
                updated_by: usuario
            }, { transaction: t });

            // 3) Flujo anterior: si el paciente no tiene cuenta activa, se le abre ahora y
            //    vuelve a su area.
            const activa = await Cuenta.findOne({ where: { id_expediente: cuenta.id_expediente, estado: 1 }, transaction: t });
            if (!activa) {
                await abrirCuentaDesdeCorte(cuenta, fechaCorte, horaCorte, usuario, t);
                const expediente = await Expediente.findByPk(cuenta.id_expediente, { transaction: t, lock: t.LOCK.UPDATE });
                if (expediente && expediente.estado >= 90) {
                    await expediente.update({ estado: expediente.estado - 90, updated_by: usuario }, { transaction: t });
                }
            }

            await t.commit();
            return res.status(201).json({ msg: 'Cuenta parcial pagada' });
        } catch (error) {
            await t.rollback();
            console.log(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

    // Cobro separado: hospital y honorarios (caja del hospital) y el estado del
    // laboratorio (se cobra en su caja). Solvente cuando las tres estan pagadas.
    async desgloseCobro(req, res) {
        try {
            const cuenta = await Cuenta.findByPk(req.params.id);
            if (!cuenta) return res.status(404).json({ msg: 'Cuenta no encontrada' });
            return res.json(await desgloseDe(cuenta));
        } catch (error) {
            console.log(error);
            return res.status(400).json({ msg: 'Error al obtener el desglose de cobro' });
        }
    },

    // Datos del recibo provisional (fuera de Emergencia) de la cuenta mas reciente del
    // expediente. Con egreso, el total de la cuenta (egresoNormal ya lo recalculo); sin egreso,
    // en vivo: todo lo cargado con la habitacion hasta ahora (como la cuenta detallada).
    // Menos el descuento validado, mas el laboratorio de la admision.
    // Se imprime al egresar (cualquier rol que egresa, como Emergencia); la reimpresion solo
    // esta en el Panel de Gerencia.
    async reciboProvisional(req, res) {
        try {
            const expediente = await Expediente.findByPk(req.params.id, { attributes: ['id', 'nombres', 'apellidos', 'estado', 'nombre_factura', 'nit_factura'] });
            const cuenta = expediente && await Cuenta.findOne({ where: { id_expediente: expediente.id }, order: [['createdAt', 'DESC']] });
            if (!cuenta) return res.status(404).json({ msg: 'El paciente no tiene cuenta' });
            const [items, labs, ultimo] = await Promise.all([
                cuenta.fecha_egreso ? null : itemsDeCuenta(cuenta.id),
                labsDeAdmision(expediente.id),
                DetalleHabitacion.findOne({ where: { id_cuenta: cuenta.id, estado: 1 }, order: [['ingreso', 'DESC']], attributes: ['tipo_habitacion'] }),
            ]);
            const cargos = items ? items.reduce((a, it) => a + (Number(it.total) || 0), 0) : (parseFloat(cuenta.total) || 0);
            const examenes = labs.length
                ? parseFloat(await db.examenes_realizados.sum('total', { where: { id_cuenta: labs.map((l) => l.id), estado: { [Op.ne]: 4 } } }) || 0)
                : 0;
            const tipo = ultimo && ultimo.tipo_habitacion;
            const concepto = (cuenta.tipo_paciente && cuenta.tipo_paciente !== 'Hospitalización') ? cuenta.tipo_paciente
                : ['Intensivo', 'Emergencia'].includes(tipo) ? tipo
                : [3, 93].includes(Number(expediente.estado)) ? 'Quirófano'
                : 'Hospitalización';
            return res.json({
                idCuenta: cuenta.id,
                nombre: `${expediente.nombres || ''} ${expediente.apellidos || ''}`.trim(),
                concepto,
                totalAPagar: +Math.max(0, cargos - Math.min(montoDescuento({ ...cuenta.get(), total: cargos }), cargos)).toFixed(2),
                cargos: +cargos.toFixed(2),
                solicitudDescuento: Number(cuenta.solicitud_descuento) || 0,
                descuento: parseFloat(cuenta.descuento) || 0,
                tipoDescuento: Number(cuenta.tipo_descuento) || 0,
                totalExamenes: +examenes.toFixed(2),
                nombreFactura: expediente.nombre_factura ?? '',
                nitFactura: expediente.nit_factura ?? '',
            });
        } catch (error) {
            console.log(error);
            return res.status(400).json({ msg: 'Error al generar el recibo provisional' });
        }
    },

    // Abona a hospital y/o honorarios en un solo pago. El monto se aplica primero a
    // hospital y el resto a honorarios (en el orden elegido); se registra un pago
    // por categoria con sus metodos. La cuenta se cierra solo si hospital,
    // honorarios y laboratorio quedan pagados.
    async cobrarCategoria(req, res) {
        // Sin abonos: se cobra todo lo pendiente de hospital + honorarios (igual que laboratorio).
        const categorias = ['hospital', 'honorarios'];
        const { id, id_seguro } = req.body;
        const monto = parseFloat(req.body.monto) || 0;
        if (!id) {
            return res.status(400).json({ msg: 'Cuenta no indicada' });
        }
        if (monto <= 0) {
            return res.status(400).json({ msg: 'El monto a pagar debe ser mayor a cero' });
        }
        const t = await db.sequelize.transaction();
        try {
            const cuenta = await Cuenta.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
            if (!cuenta) { await t.rollback(); return res.status(404).json({ msg: 'Cuenta no encontrada' }); }

            const antes = await desgloseDe(cuenta);
            const pendienteElegido = categorias.reduce((a, c) => a + antes[c].pendiente, 0);
            if (Math.abs(monto - pendienteElegido) >= 0.01) {
                await t.rollback();
                return res.status(400).json({ msg: `El total ingresado (Q${monto.toFixed(2)}) no concuerda con el total a pagar (Q${pendienteElegido.toFixed(2)}). Se debe pagar todo.` });
            }

            // Reparto del monto por categoria. Con por_categoria la cajera indica los metodos
            // de cada rubro (cada uno debe cuadrar con su pendiente); sin el, los metodos se
            // reparten en orden (hospital primero, efectivo primero).
            const metodos = ['efectivo', 'tarjeta', 'deposito', 'cheque', 'seguro', 'transferencia'];
            const porCategoria = req.body.por_categoria;
            const disponible = Object.fromEntries(metodos.map(m => [m, parseFloat(req.body[m]) || 0]));
            let resto = monto;
            const reparto = [];
            for (const c of categorias) {
                const aplica = Math.min(resto, antes[c].pendiente);
                resto -= aplica;
                if (aplica <= 0) continue;
                const usa = {};
                if (porCategoria) {
                    for (const m of metodos) usa[m] = +(parseFloat((porCategoria[c] || {})[m]) || 0).toFixed(2);
                    const suma = metodos.reduce((a, m) => a + usa[m], 0);
                    if (metodos.some(m => usa[m] < 0) || Math.abs(suma - aplica) >= 0.01) {
                        await t.rollback();
                        return res.status(400).json({ msg: `Los métodos de ${c === 'hospital' ? 'Hospital' : 'Honorarios'} suman Q${suma.toFixed(2)} y deben sumar Q${aplica.toFixed(2)}.` });
                    }
                } else {
                    let falta = aplica;
                    for (const m of metodos) {
                        const v = Math.min(falta, disponible[m]);
                        usa[m] = +v.toFixed(2);
                        disponible[m] -= v;
                        falta -= v;
                    }
                }
                reparto.push({ categoria: c, monto: aplica, usa });
            }

            const cambios = {};
            for (const r of reparto) {
                cambios['pagado_' + r.categoria] = (parseFloat(cuenta['pagado_' + r.categoria]) || 0) + r.monto;
            }
            const pagH = cambios.pagado_hospital ?? (parseFloat(cuenta.pagado_hospital) || 0);
            const pagO = cambios.pagado_honorarios ?? (parseFloat(cuenta.pagado_honorarios) || 0);
            const pendienteCaja = Math.max(0, antes.hospital.total + antes.honorarios.total - pagH - pagO);
            await cuenta.update({
                ...cambios,
                total_pagado: (pagH + pagO + (parseFloat(cuenta.pagado_laboratorio) || 0)).toFixed(2),
                pendiente_de_pago: pendienteCaja.toFixed(2)
            }, { transaction: t });

            const despues = await cerrarCuentaSiSolvente(cuenta, t);

            const recargo = parseFloat(req.body.recargoTarjeta) || 0;
            // El recargo va en el primer rubro pagado con tarjeta (o en el primero si ninguno).
            const conTarjeta = reparto.find(r => r.usa.tarjeta > 0) || reparto[0];
            for (const r of reparto) {
                const detalle = await detallePagoCuentas.create({
                    ...r.usa,
                    recargoTarjeta: r === conTarjeta ? recargo : 0,
                    total: r.monto,
                    tipo: despues.solvente ? 'finiquito' : 'abono',
                    categoria: r.categoria,
                    id_cuenta: id,
                    created_by: req.user?.user ?? null
                }, { transaction: t });
                // Registro de seguro (igual que en el finiquito clasico).
                if (r.usa.seguro > 0 && id_seguro) {
                    await Seguro.update({ solvente: 0 }, { where: { id: id_seguro }, transaction: t });
                    await PagoSeguro.create({
                        id_detalle_pago_cuenta: detalle.id,
                        monto: r.usa.seguro,
                        id_seguro: id_seguro,
                        total: r.usa.seguro,
                        pagado: 0,
                        por_pagar: r.usa.seguro
                    }, { transaction: t });
                }
            }

            await t.commit();
            return res.json({ ok: true, solvente: despues.solvente, categorias, desglose: despues });
        } catch (error) {
            await t.rollback();
            console.log(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error al procesar el abono' });
        }
    },
};

