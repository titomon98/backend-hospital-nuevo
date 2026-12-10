'use strict'
const Sequelize     = require('sequelize');
const db = require("../../models");
const Medico = db.medicos;
const Honorarios = db.detalle_honorarios
const Cuentas = db.cuentas
const tipoPago = db.detalle_pago_cuentas
const Expedientes = db.expedientes
const VoucherHonorarios = db.voucher_honorarios;
const Op = db.Sequelize.Op;
const { diaCorteDeUtc } = require('../../utils/corteCaja');

// Fecha de pago del voucher = dia del corte en que se cobro (facturo) la cuenta de sus
// honorarios, aunque el voucher se haga despues. Si son de varios dias, el mas reciente;
// si ninguna cuenta esta cobrada aun, hoy (hora GT).
async function fechaDePago(idsHonorarios, t) {
    const hon = await Honorarios.findAll({ where: { id: idsHonorarios }, attributes: ['id_cuenta'], raw: true, transaction: t });
    const cuentas = await Cuentas.findAll({
        where: { id: [...new Set(hon.map((h) => h.id_cuenta))], estado: 0 },
        attributes: ['fecha_cobro', 'updatedAt'], raw: true, transaction: t,
    });
    const dias = cuentas.map((c) => diaCorteDeUtc(c.fecha_cobro || c.updatedAt)).sort();
    const dia = dias.length ? dias[dias.length - 1] : new Date(Date.now() - 6 * 3600 * 1000).toISOString().slice(0, 10);
    return new Date(`${dia}T12:00:00Z`); // mediodia: la columna DATE guarda ese dia sin importar la zona
}

// Filas del voucher (paciente, expediente, tipo de pago, fecha, total) a partir de detalle_honorarios.
async function filasHonorarios(pacientes) {
    if (!pacientes.length) return [];
    const idsCuentas = pacientes.map((item) => item.id_cuenta);
    const cuentas = await Cuentas.findAll({
        where: { id: { [Op.in]: idsCuentas } },
        attributes: ['id', 'id_expediente'],
        raw: true,
    });

    const idsExpedientes = cuentas.map((cuenta) => cuenta.id_expediente);
    const expedientes = await Expedientes.findAll({
        where: { id: { [Op.in]: idsExpedientes } },
        attributes: ['id', 'nombres', 'apellidos', 'expediente'],
        raw: true,
    });

    const idsMasRecientes = await tipoPago.findAll({
        where: { id_cuenta: { [Op.in]: idsCuentas } },
        attributes: [
            'id_cuenta',
            [Sequelize.fn('MAX', Sequelize.col('updatedAt')), 'ultimoPago']
        ],
        group: ['id_cuenta'],
        raw: true,
    });

    const idsFechas = idsMasRecientes.map(item => ({
        id_cuenta: item.id_cuenta,
        updatedAt: item.ultimoPago,
    }));

    const ultimoPagos = await tipoPago.findAll({
        where: {
            [Op.or]: idsFechas.map(item => ({
                id_cuenta: item.id_cuenta,
                updatedAt: item.updatedAt,
            })),
        },
        attributes: ['id', 'id_cuenta', 'efectivo', 'tarjeta', 'deposito', 'cheque', 'seguro', 'transferencia', 'updatedAt'],
        raw: true,
    });

    const expedientesMap = expedientes.reduce((map, expediente) => {
        map[expediente.id] = expediente;
        return map;
    }, {});

    const tipoPagoMap = ultimoPagos.reduce((map, tipo) => {
        map[tipo.id_cuenta] = tipo;
        return map;
    }, {});

    const pacientesMedico = pacientes.map(detalle => {
        const cuenta = cuentas.find(c => c.id === detalle.id_cuenta);
        const expediente = cuenta ? expedientesMap[cuenta.id_expediente] : null;
        const pago = tipoPagoMap[detalle.id_cuenta] || {};
        const tipoConDinero = ['efectivo', 'tarjeta', 'deposito', 'cheque', 'seguro', 'transferencia']
            .find(tipo => pago[tipo] > 0) || 'Ninguno';

        return {
            id: detalle.id,
            paciente: expediente ? `${expediente.nombres} ${expediente.apellidos}` : 'Desconocido',
            expediente: expediente ? expediente.expediente : null,
            lugar: detalle.lugar,
            total: parseFloat(detalle.total),
            fecha: detalle.createdAt,
            tipoPago: tipoConDinero
        };
    });
    return pacientesMedico;
}

module.exports = {
    async create(req, res) {
        let form = req.body
        // Q0 es valido (honorarios de cortesia); negativo nunca.
        if (!Number.isFinite(Number(form.cantidad)) || Number(form.cantidad) < 0) {
            return res.status(400).json({ msg: 'La cantidad del voucher no puede ser negativa' });
        }
        const restarHoras = (fecha, horas) => {
            let nuevaFecha = new Date(fecha);
            nuevaFecha.setHours(nuevaFecha.getHours() - horas);
            return nuevaFecha;
        };
        // Desglose del pago al médico: efectivo, transferencia del hospital y del paciente.
        const efectivo = parseFloat(form.pago_efectivo) || 0;
        const transfHospital = parseFloat(form.pago_transferencia_hospital) || 0;
        const transfPaciente = parseFloat(form.pago_transferencia_paciente) || 0;
        // Manejo de cuenta (manual): se descuenta de los honorarios antes de entregar.
        const manejo = Math.round((parseFloat(form.manejo_cuenta) || 0) * 100) / 100;
        if (manejo < 0 || manejo > Number(form.cantidad)) {
            return res.status(400).json({ msg: 'El manejo de cuenta debe estar entre Q0 y la cantidad seleccionada.' });
        }
        // Lo entregado debe ser exactamente lo seleccionado menos el manejo de cuenta (al centavo).
        if (Math.round((efectivo + transfHospital + transfPaciente) * 100) !== Math.round((Number(form.cantidad) - manejo) * 100)) {
            return res.status(400).json({ msg: 'El total entregado debe ser igual a la cantidad seleccionada menos el manejo de cuenta.' });
        }
        const datos = {
            id_medico: form.medico.id,
            nombre_medico: form.medico.nombre,
            nit: form.medico.nit,
            cantidad_pagada: form.cantidad,
            cantidad_entregada: efectivo + transfHospital + transfPaciente,
            pago_efectivo: efectivo,
            pago_transferencia_hospital: transfHospital,
            pago_transferencia_paciente: transfPaciente,
            manejo_cuenta: manejo,
            fecha_creacion: restarHoras(new Date(), 6),
            createdAt: new Date(),
            updatedAt: restarHoras(new Date(), 6),
            observaciones: form.observaciones || null,
            created_by: req.user?.user ?? req.body.user
        };

        // Idempotente: solo se pagan honorarios que siguen pendientes (estado 1), en la misma
        // transaccion que el voucher. Un segundo clic ya no encuentra pendientes y no crea
        // otro voucher por el mismo dinero.
        const ids = Array.isArray(form.id_paciente) ? form.id_paciente : [form.id_paciente];
        const t = await db.sequelize.transaction();
        try {
            if (!ids.length) {
                await t.rollback();
                return res.status(409).json({ msg: 'Seleccione al menos un honorario a pagar.' });
            }
            datos.fecha_creacion = await fechaDePago(ids, t);
            const voucher = await VoucherHonorarios.create(datos, { transaction: t });
            const [pagados] = await Honorarios.update(
                { estado: 0, id_voucher: voucher.id, updatedAt: restarHoras(new Date(), 6) },
                { where: { id: { [Op.in]: ids }, id_medico: form.medico.id, estado: 1 }, transaction: t }
            );
            if (pagados !== ids.length) {
                await t.rollback();
                return res.status(409).json({ msg: 'Alguno de los honorarios elegidos ya fue pagado. Actualice la lista e intente de nuevo.' });
            }
            await t.commit();
            return res.send(voucher);
        } catch (error) {
            await t.rollback();
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

    async getSearch(req, res) {
        const restarHoras = (fecha, horas) => {
            let nuevaFecha = new Date(fecha);
            nuevaFecha.setHours(nuevaFecha.getHours() - horas);
            return nuevaFecha;
        };

        const busqueda = req.query.search;
        const condition = busqueda
            ? { [Op.or]: [{ nombre: { [Op.like]: `%${busqueda}%` } }], [Op.and]: [{ estado: 1 }] }
            : { estado: 1 };

        try {
            // Si viene fecha del query la usa, si no usa el día actual
            const fechaBase = req.query.fecha ? new Date(req.query.fecha) : restarHoras(new Date(), 6);

            const inicioDia = new Date(fechaBase);
            inicioDia.setHours(0, 0, 0, 0);

            const finDia = new Date(fechaBase);
            finDia.setHours(23, 59, 59, 999);

            const [Medicos, ultimo_id] = await Promise.all([
                Medico.findAll({ where: condition }),
                VoucherHonorarios.findOne({
                    attributes: ['id'],
                    order: [['id', 'DESC']],
                }),
            ]);

            const numero = ultimo_id ? ultimo_id.id + 1 : 1;
            res.json({ Medicos, numero, fechaActual: fechaBase, inicioDia, finDia });
        } catch (error) {
            console.error(error);
            res.status(500).json({ error: 'Error en getSearch' });
        }
    },

    async getPacientesHonorarios(req, res) {
        const idMedico = req.query.idMedico;
        const fecha = req.query.fecha;

        const [yyyy, mm, dd] = fecha
            ? fecha.split('-').map(Number)
            : [new Date().getFullYear(), new Date().getMonth() + 1, new Date().getDate()];

        const inicioDia = new Date(Date.UTC(yyyy, mm - 1, dd, 6, 0, 0, 0));
        const finDia    = new Date(Date.UTC(yyyy, mm - 1, dd + 1, 5, 59, 59, 999));

        try {
            const pacientes = await Honorarios.findAll({
                where: {
                    id_medico: idMedico,
                    estado: 1,
                    // todos=1 (voucher): todos los pendientes, para pagar hoy
                    // honorarios ingresados en otra fecha.
                    ...(req.query.todos === '1' ? {} : { createdAt: { [Op.between]: [inicioDia, finDia] } })
                },
                order: [['createdAt', 'ASC']],
                attributes: ['id', 'id_cuenta', 'total', 'lugar', 'createdAt'],
                raw: true,
            });

            if (pacientes.length === 0) {
                return res.json({ pacientes: [], Total: 0 });
            }

            const pacientesMedico = await filasHonorarios(pacientes);

            const totalHonorarios = pacientesMedico.reduce((sum, p) => sum + p.total, 0);

            res.json({ pacientes: pacientesMedico, Total: totalHonorarios });
        } catch (error) {
            console.error(error);
            res.status(500).json({ error: 'Error al obtener pacientes' });
        }
    },

    // Vouchers emitidos en un dia (fecha_creacion es hora GT).
    async listByFecha(req, res) {
        const fecha = req.query.fecha;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha || '')) return res.status(400).json({ msg: 'Fecha invalida' });
        try {
            const vouchers = await VoucherHonorarios.findAll({
                where: Sequelize.where(Sequelize.fn('DATE', Sequelize.col('fecha_creacion')), fecha),
                attributes: ['id', 'nombre_medico', 'cantidad_pagada', 'fecha_creacion', 'created_by'],
                order: [['id', 'DESC']],
            });
            return res.json(vouchers);
        } catch (error) {
            console.error(error);
            return res.status(500).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

    // Datos para reimprimir un voucher: encabezado + honorarios pagados en el.
    async detalle(req, res) {
        try {
            const voucher = await VoucherHonorarios.findOne({ where: { id: req.query.id } });
            if (!voucher) return res.status(404).json({ msg: 'Voucher no encontrado' });
            let honorarios = await Honorarios.findAll({
                where: { id_voucher: voucher.id },
                attributes: ['id', 'id_cuenta', 'total', 'lugar', 'createdAt'], order: [['createdAt', 'ASC']], raw: true,
            });
            let aproximado = false;
            if (!honorarios.length) {
                // ponytail: vouchers anteriores a id_voucher se reconstruyen por medico + hora de pago
                // (±2 min); dos vouchers del mismo medico en esa ventana se mezclarian.
                // fecha_creacion es solo fecha; el honorario guarda updatedAt = createdAt del voucher - 6 h.
                const t0 = new Date(voucher.createdAt).getTime() - 6 * 3600 * 1000;
                honorarios = await Honorarios.findAll({
                    where: {
                        id_medico: voucher.id_medico, estado: 0, id_voucher: null,
                        updatedAt: { [Op.between]: [new Date(t0 - 120000), new Date(t0 + 120000)] },
                    },
                    attributes: ['id', 'id_cuenta', 'total', 'lugar', 'createdAt'], order: [['createdAt', 'ASC']], raw: true,
                });
                aproximado = true;
            }
            return res.json({ voucher, pacientes: await filasHonorarios(honorarios), aproximado });
        } catch (error) {
            console.error(error);
            return res.status(500).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },
};
