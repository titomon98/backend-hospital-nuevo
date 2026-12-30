'use strict'
const Sequelize     = require('sequelize');
const db = require("../../models");
const Habitaciones = db.habitaciones;
const DetalleHabitaciones = db.detalle_habitaciones;
const Op = db.Sequelize.Op;
const Cuenta = db.cuentas;
const tiempo = require("../../utils/tiempo");
const { costoPorCategoria } = require("../caja/consumosController");

module.exports = {
    create(req, res) {
        let form = req.body.form
        const datos = {
            nombre: form.nombre,
            created_by: req.user?.user ?? req.body.user,
            estado: 1
        };

        Habitaciones.create(datos)
        .then(tipo => {
            res.send(tipo);
        })
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
                    
    },

 
    async list(req, res) {
        try {
            // ---- Helper functions ----
            const getPagination = (page, size) => {
            const limit = size ? +size : 15; // default 10 per page
            const offset = page ? (page - 1) * limit : 0;
            return { limit, offset };
            };
        
            const getPagingData = (data, page, limit) => {
            const { count: totalItems, rows: items } = data;
            const currentPage = page ? +page : 1;
            const totalPages = Math.ceil(totalItems / limit);
        
            return { totalItems, items, totalPages, currentPage };
            };
        
            // ---- Query params ----
            const busqueda = req.query.search || '';
            const page = parseInt(req.query.page) || 1;
            const size = parseInt(req.query.limit) || 10;
            const criterio = req.query.criterio || 'id';
            const order = req.query.order || 'ASC';
        
            const { limit, offset } = getPagination(page, size);
        
            // ---- Condition ----
            const condition = busqueda
            ? { [Op.or]: [{ tipo: { [Op.like]: `%${busqueda}%` } }] }
            : null;
        
            // ---- Query ----
            const data = await Habitaciones.findAndCountAll({
            where: condition,
            order: [[criterio, order]],
            limit,
            offset,
            });
        
            const response = getPagingData(data, page, limit);
        
            // ---- Final Response ----
            res.json({
            total: response.totalItems,
            per_page: limit,
            last_page: response.totalPages,
            current_page: response.currentPage,
            from: offset + 1,
            to: offset + response.items.length,
            data: response.items,
            });
        } catch (error) {
            console.error(error);
            res.status(400).json({
            msg: 'Ha ocurrido un error, por favor intente más tarde',
            error: error.message,
            });
        }
    },


    find (req, res) {
        const id = req.params.id;

        return Habitaciones.findByPk(id)
        .then(marca => res.status(200).send(marca))
        .catch(error => res.status(400).send(error))
    },

    // El cambio de tarifa tambien pasa a los pacientes que siguen en la habitacion (detalle
    // abierto y cuenta sin egreso), segun la categoria de cada uno. Las estancias ya cerradas no cambian.
    async update (req, res) {
        const form = req.body.form
        const updated_by = req.user?.user ?? req.body.user
        try {
            const cuentas = await db.sequelize.transaction(async (transaction) => {
                await Habitaciones.update({
                    numero: form.numero,
                    tipo: form.tipo,
                    costo_ambulatorio: form.costo_ambulatorio,
                    costo_diario: form.costo_diario,
                    costo_estudio_de_sueno: form.costo_estudio_de_sueno,
                    costo_quimioterapia: form.costo_quimioterapia,
                    updated_by,
                }, { where: { id: form.id }, transaction })
                const habitacion = await Habitaciones.findByPk(form.id, { transaction })
                const abiertos = await DetalleHabitaciones.findAll({
                    where: { id_habitacion: form.id, estado: 1, salida: null },
                    include: [{ model: Cuenta, required: true, where: { fecha_egreso: null, estado: { [Op.ne]: 0 } }, attributes: ['id', 'tipo_paciente'] }],
                    transaction
                })
                let cambiadas = 0
                for (const d of abiertos) {
                    const costo = parseFloat(costoPorCategoria(habitacion, d.cuenta.tipo_paciente) ?? habitacion.costo_diario)
                    if (isNaN(costo) || costo === parseFloat(d.costo_base)) continue
                    await d.update({ costo_base: costo, updated_by }, { transaction })
                    cambiadas++
                }
                return cambiadas
            })
            return res.status(200).json({ msg: 'El registro ha sido actualizado', cuentas_actualizadas: cuentas })
        } catch (error) {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' })
        }
    },

    activate (req, res) {
        Habitaciones.update(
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
        Habitaciones.update(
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
    
    async inUse (req, res) {
        const restarHoras = (fecha, horas) => {
            let nuevaFecha = new Date(fecha); // Crear una nueva instancia de fecha
            nuevaFecha.setHours(nuevaFecha.getHours() - horas);
            return nuevaFecha;
        };

        const habitacion = await Habitaciones.findOne({
            where: {
              id: req.body.id
            }
          });

        const cuenta = await Cuenta.findOne({
            where: { id_expediente: req.body.ocupante, estado: 1 },
            order: [['createdAt', 'DESC']],
        });

        const createHabitacion = {
            id_cuenta: cuenta.id,
            tipo_habitacion: habitacion.tipo,
            id_habitacion: habitacion.id,
            estado: 1,
            costo_base: costoPorCategoria(habitacion, cuenta.tipo_paciente) ?? habitacion.costo_diario,
            // UTC real, igual que el resto de rutas de ingreso (ver utils/tiempo).
            ingreso: new Date(),
            salida: null,
            createdAt: new Date(),
            updatedAt: restarHoras(new Date(), 6),
            created_by: req.user?.user ?? req.body.user
        }
        // Una sola habitacion abierta por cuenta: el traslado cierra la anterior ahora
        // (salida en hora GT, ver utils/tiempo). Si ya tiene esta misma abierta (doble
        // clic), no se crea otra.
        const abiertas = await DetalleHabitaciones.findAll({ where: { id_cuenta: cuenta.id, estado: 1, salida: null } });
        const otras = abiertas.filter(d => d.id_habitacion !== habitacion.id).map(d => d.id);
        if (otras.length) {
            await DetalleHabitaciones.update({ salida: tiempo.ahora(), updated_by: createHabitacion.created_by }, { where: { id: otras } });
        }
        if (otras.length === abiertas.length) await DetalleHabitaciones.create(createHabitacion)

        // El paciente deja libre cualquier otra habitacion que tuviera ocupada (traslado).
        await Habitaciones.update(
            { estado: 1, ocupante: null },
            { where: { ocupante: req.body.ocupante, id: { [Op.ne]: habitacion.id } } }
        )
        await Habitaciones.update(
            { 
                estado: 2,
                ocupante: req.body.ocupante
            },
            { where: { 
                id: req.body.id
            }}
        )
        .then(marca => res.status(200).send('El registro ha sido activado'))
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },

    available(req, res) {
        return Habitaciones.update(
            { 
                estado: 1,
                ocupante_previo: req.body.ocupante,
                ocupante: null
            },
            { 
                where: { ocupante: req.body.ocupante }
            }
        )
        .then(() => {
            return res.status(200).send('El registro ha sido activado');
        })
        .catch(error => {
            console.log(error);
            return res.status(400).json({
                msg: 'Ha ocurrido un error, por favor intente más tarde'
            });
        });
    },

    getSearch (req, res) {
        var busqueda = req.query;
        console.log(busqueda)
        if (busqueda.tipo === '1') {
            Habitaciones.findAll({
                where: {
                    estado: 1,
                    tipo: 'Semi-privada'
                }
            })
            .then(data => {
                res.send(data);
            })
            .catch(error => {
                console.log(error)
                return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
            });
        }
        else {
            Habitaciones.findAll({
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
        }
        
    },

    get (req, res) {
        var busqueda = req.query.tipo
        if (busqueda === '1') {
            return Habitaciones.findAll({
                where: {
                    estado: 1,
                    tipo: 'Semi-privada'
                }
            })
            .then(tipo => {
                res.status(200).send(tipo);
            })
            .catch(error =>  {
                console.error('Error al obtener habitaciones:', error);
                res.status(402).send(error);
            })
        }
        return Habitaciones.findAll({
            where: {
                estado: 1
            }
        })
        .then(tipo => {
            res.status(200).send(tipo);
        })
        .catch(error =>  {
            console.error('Error al obtener habitaciones:', error);
            res.status(402).send(error);
        })
    },

    getAll (req, res) {
        return Habitaciones.findAll({ where: { estado: { [Op.ne]: 0 } } })
        .then(tipo => res.status(200).send(tipo))
        .catch(error => res.status(400).send(error));
    },
};

