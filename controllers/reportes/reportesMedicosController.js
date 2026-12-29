'use strict';

const Sequelize = require('sequelize');
const { Op} = require('sequelize');
const db = require('../../models');
const HonorariosMedicos = db.detalle_honorarios
const HonorariosPagados = db.voucher_honorarios
const Cuentas = db.cuentas
const Expedientes = db.expedientes
const Medicos = db.medicos;
// Rango de fechas sin conversion de zona: fecha_creacion (voucher) y updatedAt de honorarios
// ya estan en hora GT; con { [Op.between]: [...] } Sequelize les sumaria 6 horas.
const entreGT = (columna, desde, hasta) => Sequelize.where(Sequelize.col(columna), { [Op.between]: [`${desde} 00:00:00`, `${hasta} 23:59:59`] });

// Reparte cada honorario pagado entre las vias de pago de su voucher (proporcional al
// desglose). Asi el "Total entregado" cuadra con los honorarios pagados del listado.
// Sin voucher o sin desglose (pagos viejos) se cuenta como efectivo.
const repartirPorVoucher = (pagados, vouchers) => {
    const porId = new Map(vouchers.map((v) => [v.id, v]));
    const r = { efectivo: 0, transferenciaMedico: 0, transferenciaPaciente: 0, manejoCuenta: 0 };
    pagados.forEach((h) => {
        const monto = parseFloat(h.total) || 0;
        const v = porId.get(h.id_voucher) || {};
        const ef = parseFloat(v.pago_efectivo) || 0;
        const th = parseFloat(v.pago_transferencia_hospital) || 0;
        const tp = parseFloat(v.pago_transferencia_paciente) || 0;
        const mc = parseFloat(v.manejo_cuenta) || 0; // retenido por el hospital, no entregado
        const tot = ef + th + tp + mc;
        if (!tot) { r.efectivo += monto; return; }
        r.manejoCuenta += monto * mc / tot;
        r.efectivo += monto * ef / tot;
        r.transferenciaMedico += monto * th / tot;
        r.transferenciaPaciente += monto * tp / tot;
    });
    return r;
};
module.exports = {
    async reporteHonorarios(req, res) {
      const { fechaInicio, fechaFin, porCobro } = req.query;
      try {
        // porCobro=1 (corte de honorarios de caja): los honorarios de las cuentas cobradas
        // (facturadas) en el dia, los mismos que suman el "Por total". Se quedan en ese dia
        // aunque el voucher se haga otro dia; Pagado = ya tiene voucher (de cualquier fecha).
        let deCobro = null;
        let cobroDe = new Map(); // id_cuenta -> quien cobro sus honorarios
        if (porCobro === '1') {
            const { cortesDelDia } = require('../caja/cuentasController');
            const cortes = await cortesDelDia(fechaInicio);
            cobroDe = new Map(cortes.map((c) => [c.id, c.cobrado_por_honorarios]));
            const ids = cortes.map((c) => c.id).filter(Boolean);
            deCobro = ids.length ? await HonorariosMedicos.findAll({
                where: { id_cuenta: ids, estado: { [Op.ne]: 100 } },
                attributes: ['id', 'id_cuenta', 'id_medico', 'estado', 'id_voucher', 'descripcion', 'lugar', 'total', 'createdAt', 'updatedAt'],
            }) : [];
        }
        // Dias del corte en hora de Guatemala. createdAt esta en UTC real (+6h); el
        // pago (voucher) guarda updatedAt ya en hora GT.
        const inicioUTC = new Date(`${fechaInicio}T06:00:00Z`);
        const finUTC = new Date(new Date(`${fechaFin}T06:00:00Z`).getTime() + 24 * 3600 * 1000 - 1000);
        const honorarios = deCobro || await HonorariosMedicos.findAll({
            where: {
                [Op.or]: [
                    // ingresados en el periodo
                    { createdAt: { [Op.between]: [inicioUTC, finUTC] } },
                    // pagados en el periodo, aunque se hayan ingresado otro dia
                    { estado: 0, updatedAt: { [Op.between]: [`${fechaInicio} 00:00:00`, `${fechaFin} 23:59:59`] } },
                ],
            },
            attributes: ['id', 'id_cuenta', 'id_medico', 'estado', 'descripcion', 'lugar', 'total', 'createdAt', 'updatedAt'],
        });

        // Pagado EN el periodo (updatedAt del pago, hora GT). Si se pago despues, en el
        // corte de su dia de ingreso sale como sin pagar; asi el dinero cuenta una sola vez.
        const pagoDesde = new Date(`${fechaInicio}T00:00:00Z`).getTime();
        const pagoHasta = new Date(`${fechaFin}T23:59:59Z`).getTime();
        const enPeriodo = (h) => new Date(h.updatedAt).getTime() >= pagoDesde && new Date(h.updatedAt).getTime() <= pagoHasta;
        const pagadoEnPeriodo = (h) => Number(h.estado) === 0 && (!!deCobro || enPeriodo(h));

        const idsCuentas = honorarios.map((item) => item.id_cuenta);
        const cuentas = await Cuentas.findAll({
            where: {
                id: {
                    [Op.in]: idsCuentas,
                },
            },
            attributes: ['id', 'id_expediente'],
            raw: true,
        });

        const idsExpedientes = cuentas.map((cuenta) => cuenta.id_expediente);
        const expedientes = await Expedientes.findAll({
            where: {
                id: {
                    [Op.in]: idsExpedientes,
                },
            },
            attributes: ['id', 'nombres', 'apellidos', 'expediente'],
            raw: true,
        });

        const ids = honorarios.map((honorario) => honorario.id_medico);
        const medicos = await Medicos.findAll({
            where: {
                id: ids,
            },
            attributes: ['id', 'nombre'],
        });

        const expedientesMap = expedientes.reduce((map, expediente) => {
            map[expediente.id] = expediente;
            return map;
        }, {});

        const medicosMap = medicos.reduce((map, medico) => {
            map[medico.id] = medico.nombre;
            return map;
        }, {});

        const honorariosFormateados = honorarios.map((detalle) => {
            const cuenta = cuentas.find((cuenta) => cuenta.id === detalle.id_cuenta);
            const expediente = cuenta ? expedientesMap[cuenta.id_expediente] : null;
            const nombreMedico = medicosMap[detalle.id_medico] || 'Nombre no especificado';

            return {
                id: detalle.id,
                id_medico: detalle.id_medico,
                nombre_medico: nombreMedico,
                paciente: expediente
                    ? `${expediente.nombres} ${expediente.apellidos}`
                    : 'Desconocido',
                expediente: expediente ? expediente.expediente : null,
                lugar: detalle.lugar,
                cobrado_por: cobroDe.get(detalle.id_cuenta) || 'Sin registro',
                descripcion: detalle.descripcion,
                total_honorario: parseFloat(detalle.total),
                estado: pagadoEnPeriodo(detalle) ? 'Pagado' : 'Sin pagar',
                fecha: new Intl.DateTimeFormat('es-ES', {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                }).format(new Date(detalle.updatedAt)),
            };
        });

        const sinPagar = honorariosFormateados.filter((h) => h.estado === 'Sin pagar');
        const pagados = honorariosFormateados.filter((h) => h.estado === 'Pagado');

        const groupAndSortByMedico = (data) => {
            const grouped = data.reduce((map, item) => {
                if (!map[item.id_medico]) {
                    map[item.id_medico] = [];
                }
                map[item.id_medico].push(item);
                return map;
            }, {});

            return Object.values(grouped)
                .sort((a, b) => b.reduce((sum, h) => sum + h.total_honorario, 0) - 
                                a.reduce((sum, h) => sum + h.total_honorario, 0))
                .flat();
        };

        const sinPagarOrdenado = groupAndSortByMedico(sinPagar);
        const pagadosOrdenado = groupAndSortByMedico(pagados);

        // Resumen de pagos: desglose por vía de pago más el total aún pendiente.
        // Corte de caja (porCobro): de los mismos honorarios pagados del listado.
        // Si no, de los vouchers emitidos en la fecha.
        const totalPendiente = sinPagar.reduce((s, h) => s + (h.total_honorario || 0), 0);
        let resumenPagos;
        if (deCobro) {
            const pagadosCobro = deCobro.filter((h) => Number(h.estado) === 0);
            const idsVoucher = [...new Set(pagadosCobro.map((h) => h.id_voucher).filter(Boolean))];
            const vouchers = idsVoucher.length ? await HonorariosPagados.findAll({
                where: { id: idsVoucher },
                attributes: ['id', 'pago_efectivo', 'pago_transferencia_hospital', 'pago_transferencia_paciente', 'manejo_cuenta'],
                raw: true,
            }) : [];
            resumenPagos = { ...repartirPorVoucher(pagadosCobro, vouchers), totalPendiente };
        } else {
            const vouchersDia = await HonorariosPagados.findAll({
                where: entreGT('fecha_creacion', fechaInicio, fechaFin),
                attributes: ['pago_efectivo', 'pago_transferencia_hospital', 'pago_transferencia_paciente', 'manejo_cuenta'],
                raw: true,
            });
            const suma = (c) => vouchersDia.reduce((s, v) => s + (parseFloat(v[c]) || 0), 0);
            resumenPagos = {
                efectivo: suma('pago_efectivo'),
                transferenciaMedico: suma('pago_transferencia_hospital'),
                transferenciaPaciente: suma('pago_transferencia_paciente'),
                manejoCuenta: suma('manejo_cuenta'),
                totalPendiente,
            };
        }

        res.json({
            sinPagar: sinPagarOrdenado,
            pagados: pagadosOrdenado,
            resumenPagos: resumenPagos,
        });
      } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Error al generar el reporte de honorarios' });
      }
    },

    async reporteMedicoMasHonorarios(req, res) {
      const { fechaInicio, fechaFin } = req.query;
    
      try {
        const honorarios = await HonorariosPagados.findAll({
          where: {
            updatedAt: {
              [Op.between]: [`${fechaInicio} 00:00:00`, `${fechaFin} 23:59:59`],
            },
          },
          attributes: ['id_medico', 'nombre_medico', 'cantidad_pagada', 'fecha_creacion'],
        });
    
        if (!honorarios.length) {
          return res.status(404).json({
            mensaje: "No se encontraron honorarios en el rango de fechas especificado.",
          });
        }
    
        const honorariosPorMedico = honorarios.reduce((acumulador, honorario) => {
          const { id_medico, nombre_medico, cantidad_pagada, fecha_creacion } = honorario;
          if (!acumulador[id_medico]) {
            acumulador[id_medico] = {
              nombre_medico,
              total_honorarios: 0,
              fechas: [],
            };
          }
          acumulador[id_medico].total_honorarios += parseFloat(cantidad_pagada);
          acumulador[id_medico].fechas.push(fecha_creacion);
          return acumulador;
        }, {});
    
        const medicosOrdenados = Object.entries(honorariosPorMedico)
          .map(([id_medico, { nombre_medico, total_honorarios, fechas }]) => ({
            id_medico,
            nombre_medico,
            total_honorarios,
            fechas,
          }))
          .sort((a, b) => b.total_honorarios - a.total_honorarios);
    
        const reporte = medicosOrdenados.map((medico) => {
          return {
            nombre_medico: medico.nombre_medico || 'Nombre no especificado',
            total_honorarios: medico.total_honorarios,
            fechas: medico.fechas.map((fecha) => {
              const formattedDate = new Intl.DateTimeFormat('es-ES', {
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
              }).format(new Date(fecha));
              return formattedDate;
            }),
          };
        });
    
        const medicoConMasHonorarios = reporte[0] || null;
    
        res.json({
          medicoConMasHonorarios,
          listaDeMedicos: reporte,
        });
      } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Error al generar el reporte de honorarios' });
      }
    }    
    
};