'use strict'
const Sequelize     = require('sequelize');
const db = require("../../models");
const Ingreso = db.ingresos;
const DetalleIngreso = db.detalle_ingresos;
const Usuarios = db.usuarios;
const Op = db.Sequelize.Op;
const { moverExistencia, aviso } = require('../../utils/movimientoInventario');

// Confirmar un ingreso (1) suma sus productos a la existencia general; anularlo (0) los resta si
// ya se habian sumado. detalle.pertenencia = 'general' marca los que si se sumaron: los
// confirmados antes de este cambio nunca sumaron y no deben restar.
const cambiarEstado = (estado) => async (req, res) => {
    const usuario = req.user?.user ?? req.body.user;
    try {
        const msgs = await db.sequelize.transaction(async (t) => {
            const ingreso = await Ingreso.findByPk(req.body.id, { transaction: t, lock: t.LOCK.UPDATE });
            if (!ingreso) throw aviso('No se encontró el ingreso');
            if (Number(ingreso.estado) === estado) throw aviso(estado ? 'Este ingreso ya fue confirmado' : 'Este ingreso ya está anulado');
            const detalles = await DetalleIngreso.findAll({ where: { id_ingreso: ingreso.id }, transaction: t });
            const hechos = [];
            for (const d of detalles) {
                const sumado = d.pertenencia === 'general';
                if (sumado !== Boolean(estado)) {
                    const tipo = d.id_medicamento ? 'medicamento' : d.id_quirurgico ? 'quirurgico' : 'comun';
                    const { msg } = await moverExistencia({
                        tipo, id: d[`id_${tipo}`], cantidad: d.cantidad, usuario,
                        movimiento: estado ? 'ENTRADA' : 'SALIDA',
                        descripcion: `${estado ? 'Ingreso' : 'Anulación de ingreso'} No. ${ingreso.id} (factura o referencia: ${ingreso.factura || 'ninguna'}) por ${usuario}`.slice(0, 255),
                    }, t);
                    hechos.push(msg);
                }
                await d.update({ estado, pertenencia: estado ? 'general' : null }, { transaction: t });
            }
            await ingreso.update({ estado, updated_by: usuario }, { transaction: t });
            return hechos;
        });
        return res.send({ msg: `Ingreso ${estado ? 'confirmado' : 'anulado'}. ${msgs.join('. ')}`.trim() });
    } catch (error) {
        if (!error.aviso) console.log(error);
        return res.status(400).json({ msg: error.aviso || 'Ha ocurrido un error, por favor intente más tarde' });
    }
};

module.exports = {
    // Queda PENDIENTE (estado 2): la existencia se suma al confirmarlo en el listado de ingresos.
    async create(req, res) {
        const form = req.body;
        const usuario = req.user?.user ?? req.body.user;
        const detalles = form.detalle || [];
        if (!detalles.length || detalles.some((d) => !(parseInt(d.cantidad) > 0))) {
            return res.status(400).json({ msg: 'Agregue al menos un producto, con cantidad mayor a 0' });
        }
        try {
            const ingreso = await db.sequelize.transaction(async (t) => {
                const nuevo = await Ingreso.create({
                    factura: form.factura, fecha: form.fecha, descripcion: form.descripcion,
                    id_usuario: req.user.user_id, total: form.total, estado: 2,
                    created_by: usuario, updated_by: usuario,
                }, { transaction: t });
                await DetalleIngreso.bulkCreate(detalles.map((d) => ({
                    cantidad: d.cantidad, descripcion: d.descripcion, vencimiento: d.vencimiento,
                    subtotal: d.total, estado: 2, id_ingreso: nuevo.id,
                    [d.is_medicine ? 'id_medicamento' : d.is_quirurgico ? 'id_quirurgico' : 'id_comun']: d.id_medicine,
                })), { transaction: t });
                return nuevo;
            });
            return res.send(ingreso);
        } catch (error) {
            console.log(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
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

        var condition = busqueda ? { [Op.or]: [{ descripcion: { [Op.like]: `%${busqueda}%` } }] } : null ;

        Ingreso.findAndCountAll({ 
            include: [
                {
                    model: DetalleIngreso,
                    require: true,
                },
                {
                    model: Usuarios,
                    require: true,
                },
            ],
            where: condition,order:[[`${criterio}`,`${order}`]],limit,offset})
        .then(data => {

        const response = getPagingData(data, page, limit);

        res.send({total:response.totalItems,last_page:response.totalPages, current_page: page+1, from:response.currentPage,to:response.totalPages,data:response.referido});
        })
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },


    find (req, res) {
        const id = req.params.id;

        return Ingreso.findByPk(id)
        .then(ingreso => res.status(200).send(ingreso))
        .catch(error => res.status(400).send(error))
    },

    update (req, res) {
        let form = req.body.form
        Ingreso.update(
            { 
                factura: form.factura,
                fecha: form.fecha,
                descripcion: form.descripcion,
                updated_by: req.user?.user ?? req.body.user,
            },
            { where: { 
                id: form.id 
            } }
        )
        .then(ingreso => res.status(200).send('El registro ha sido actualizado'))
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },

    activate: cambiarEstado(1),
    deactivate: cambiarEstado(0),
    confirm: cambiarEstado(1),

    get (req, res) {
        Ingreso.findAll({attributes: ['id', 'nombre']})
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
        var condition = busqueda?{ [Op.or]:[ {nombre: { [Op.like]: `%${busqueda}%` }}],[Op.and]:[{estado:1}] } : {estado:1} ;
        Ingreso.findAll({
            include: [
                {
                    model: DetalleIngreso,
                    require: true,
                },
                {
                    model: Usuarios,
                    require: true,
                },
            ],
            where: condition})
        .then(data => {
            res.send(data);
        })
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    }
};

