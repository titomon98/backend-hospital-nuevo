'use strict'
const Sequelize     = require('sequelize');
const db = require("../../models");
const CampoExamenes = db.campo_examenes;
const Op = db.Sequelize.Op;


// Campo opcional numerico: '' / null -> null.
const numOpc = (v) => (v === '' || v === null || v === undefined || isNaN(parseFloat(v)) ? null : parseFloat(v));

module.exports = {
    create(req, res) {
        let form = req.body
        const datos = {
            nombre: form.nombre,
            valor_minimo: numOpc(form.valor_minimo),
            valor_maximo: numOpc(form.valor_maximo),
            unidades: form.unidades ?? '',
            referencia: form.referencia || null,
            id_examenes_almacenados: form.id_examenes_almacenados,
            created_by: req.user?.user ?? req.body.user
        };

        CampoExamenes.create(datos)
        .then(tipo => {
            res.send(tipo);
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

        var condition = busqueda ? { [Op.or]: [{ nombre: { [Op.like]: `%${busqueda}%` } }] } : null ;

        CampoExamenes.findAndCountAll({ where: condition,order:[[`${criterio}`,`${order}`]],limit,offset})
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
        console.log('Hola')
        let form = req.body
        CampoExamenes.update(
            { 
                nombre: form.nombre,
                valor_minimo: numOpc(form.valor_minimo),
                valor_maximo: numOpc(form.valor_maximo),
                unidades: form.unidades ?? '',
                referencia: form.referencia || null,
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
        Contrato.update(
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
        Contrato.update(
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
    getByExamen (req, res) {
        CampoExamenes.findAll({
            where:{
                id_examenes_almacenados: req.query.id_examenes_almacenados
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

    getByExamenesId(req, res) {
        const id_examenes_almacenados = req.query.id;
    
        return CampoExamenes.findAll({
            where: {
                id_examenes_almacenados: id_examenes_almacenados
            },
            attributes: ['id','nombre', 'valor_minimo', 'valor_maximo', 'unidades', 'referencia', 'id_examenes_almacenados'],
            order: [['id', 'ASC']]
        })
        .then(data => {
            res.send(data);
        })
        .catch(error => {
            console.log(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },
};

