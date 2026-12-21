'use strict'
const Sequelize     = require('sequelize');
const db = require("../../models");
const Examenes = db.examenes_almacenados;
const Op = db.Sequelize.Op;

// Borrado lógico de un examen del catálogo: inactivo no se puede elegir, el historial se conserva.
async function cambiarEstado(req, res, estado) {
    try {
        const [n] = await Examenes.update(
            { estado, updated_by: req.user?.user ?? req.body.user },
            { where: { id: req.body.id } }
        );
        if (!n) return res.status(404).json({ msg: 'No se encontró el examen' });
        return res.status(200).send(estado ? 'El examen ha sido activado' : 'El examen ha sido desactivado');
    } catch (error) {
        console.log(error);
        return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
    }
}

module.exports = {
    create(req, res) {
        let form = req.body
        console.log(form)
        const datos = {
            nombre: form.nombre,
            precio_normal: form.precio_normal,
            precio_costo: form.precio_costo,
            precio_sobrecargo: form.precio_sobrecargo,
            tipo_examen: form.tipo_examen,
            created_by: req.user?.user ?? req.body.user
        };

        Examenes.create(datos)
        .then(tipo => {
            res.send(tipo);
        })
        .catch(error => {
            console.log(error)
            console.log(form)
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

        // estado opcional: pestañas Activos (1) / Inactivos (0); sin estado (Excel) trae todos.
        const estado = req.query.estado;
        const condition = {
            ...(busqueda ? { nombre: { [Op.like]: `%${busqueda}%` } } : {}),
            ...(estado === '0' || estado === '1' ? { estado: Number(estado) } : {}),
        };

        Examenes.findAndCountAll({ where: condition,order:[[`${criterio}`,`${order}`]],limit,offset})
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

        return Contrato.findByPk(id)
        .then(marca => res.status(200).send(marca))
        .catch(error => res.status(400).send(error))
    },

    update (req, res) {
        let form = req.body
        Examenes.update(
            { 
                nombre: form.nombre,
                precio_normal: form.precio_normal,
                precio_sobrecargo: form.precio_sobrecargo,
                precio_costo: form.precio_costo,
                tipo_examen: form.tipo_examen,
                updated_by: req.user?.user ?? req.body.user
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
        return cambiarEstado(req, res, 1);
    },

    deactivate (req, res) {
        return cambiarEstado(req, res, 0);
    },
    get (req, res) {
        Contrato.findAll({attributes: ['id', 'contrato']})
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
        var condition = busqueda?{ [Op.or]:[ {contrato: { [Op.like]: `%${busqueda}%` }}],[Op.and]:[{estado:1}] } : {estado:1} ;
        Contrato.findAll({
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

