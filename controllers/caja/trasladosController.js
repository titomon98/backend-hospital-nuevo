'use strict'
const Sequelize     = require('sequelize');
const db = require("../../models");
const Expediente = db.expedientes;
const Cuenta = db.cuentas;
const Habitaciones = db.habitaciones;
const Medicos = db.medicos
const Logs = db.log_traslados;
const DetalleCuentas = db.detalle_cuentas;
const Op = db.Sequelize.Op;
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

const Usuario = db.usuarios;
const DetalleHonorarios = db.detalle_honorarios;

module.exports = { 
    async trasladarEmergenciaAHospital(req, res) {
        // Idempotente: el traslado se "reclama" al inicio pasando el expediente de
        // Emergencias (5) a su destino en un solo UPDATE condicionado. Un segundo clic ya
        // no lo encuentra en 5 y no duplica el honorario de Q25 ni el cargo de habitacion.
        const [reclamado] = await Expediente.update(
            { estado: req.body.estado },
            { where: { id: req.body.id, estado: 5 } }
        );
        if (!reclamado) {
            return res.status(409).json({ msg: 'El paciente ya fue trasladado' });
        }
        // Las salidas tempranas de abajo antes no movian al paciente: se respeta eso.
        const volverAEmergencias = () => Expediente.update({ estado: 5 }, { where: { id: req.body.id } });
        try {
            const moment = require('moment');

            const dat = [
                'egreso por fallecimiento',
                'Hospitalización',
                'Egreso por alta médica',
                'Quirófano',
                'Cuidados Intensivos',
                'Emergencias',  // índice 5 ← el que aplica
            ];

            // 🔹 PROCESO DE COBRO (cierre de emergencia)
            const logs = await Logs.findAll({
                where: {
                    id_expediente: req.body.id,
                    destino: dat[req.body.estado_anterior], // dat[5] = 'Emergencias'
                },
                order: [['createdAt', 'DESC']],
                limit: 1,
            });

            if (logs.length > 0) {
                const registroMasReciente = logs[0];

                if (!registroMasReciente.id_habitacionDestino) {
                    await volverAEmergencias();
                    return res.status(200).json({ msg: 'No se encontró habitación' });
                }

                const habitacionSeleccionada = await Habitaciones.findOne({
                    where: { id: registroMasReciente.id_habitacionDestino },
                });

                if (!habitacionSeleccionada) {
                    await volverAEmergencias();
                    return res.status(200).json({ msg: 'No se encontró habitación' });
                }

                const cuentas = await Cuenta.findAll({
                    where: { id_expediente: req.body.id, estado: 1 },
                    order: [['createdAt', 'DESC']],
                });

                if (cuentas.length === 0) {
                    await volverAEmergencias();
                    return res.status(400).json({ msg: 'No se encontró ninguna cuenta activa' });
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

            // 🔹 ACTUALIZAR CUENTA
            const cuentas = await Cuenta.findAll({
                where: { id_expediente: req.body.id, estado: 1 }
            });

            await DetalleHabitaciones.destroy({
                where: {
                    id_cuenta: cuentas[0].id,
                    tipo_habitacion: 'Emergencia'
                }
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

            // Médico interno: quien traslada o, si no es médico (enfermería, administración), quien
            // ingresó la emergencia, igual que en la hoja de emergencia. Antes solo el primero, y si
            // no tenía médico ligado no se cobraba ni se avisaba.
            const conMedico = (user) => user ? Usuario.findOne({ where: { user, id_medico: { [Op.gt]: 0 } } }) : null;
            const interno = (await conMedico(req.user.user)) || (await conMedico(cuentas[0].created_by));

            if (interno) {
                await DetalleHonorarios.create({
                    id_medico: interno.id_medico,
                    id_cuenta: cuentas[0].id,
                    estado: 1,
                    lugar: 'Emergencia interno',
                    descripcion: 'pago a medico interno por emergencia',
                    total: 25.00,
                    createdAt: new Date(),
                    updatedAt: new Date(),
                    created_by: req.user?.user ?? req.body.user
                });
            }

            // 🔹 ACTUALIZAR EXPEDIENTE
            await Expediente.update(
                { estado: req.body.estado }, // estado: 1 (Hospitalización)
                { where: { id: req.body.id } }
            );

            return res.status(200).json({
                msg: 'Estado actualizado correctamente',
                aviso: interno ? null : `No se cobró el médico interno (Q25.00): ni ${req.user.user} ni ${cuentas[0].created_by || 'quien ingresó la emergencia'} tienen un médico asignado en su usuario.`
            });

        } catch (error) {
            console.error(error);
            // Si fallo a medias, el paciente vuelve a Emergencias para poder reintentar.
            await volverAEmergencias().catch(() => {});
            return res.status(500).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

};