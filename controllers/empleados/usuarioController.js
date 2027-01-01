'use strict'
const Sequelize     = require('sequelize');
const db = require("../../models");
const Usuario = db.usuarios;
const Tipo = db.tipo_usuarios;
const Op = db.Sequelize.Op;
const bcrypt = require('bcryptjs')
const { TURNO_24X48, diasDeCiclo, hoyGT, fechaGT } = require('../../utils/turnos');
// Dia del ciclo 24x48 de hoy -> respuesta a '¿cuando entro?' (y su desfase en dias).
// El indice uq_usuarios_user impide repetir el nombre de usuario (sin distinguir mayusculas).
const USUARIO_REPETIDO = { message: 'Ese nombre de usuario ya existe. Elija otro.', msg: 'Ese nombre de usuario ya existe. Elija otro.' };
const esRepetido = (err) => err && err.name === 'SequelizeUniqueConstraintError';
const GRUPOS = { 0: 'hoy', 1: 'ayer', 2: 'manana' };
const DESFASE = { ayer: -1, hoy: 0, manana: 1 };

module.exports = {
    create(req, res) {
        let form = req.body.form
        var salt = bcrypt.genSaltSync(10);
        var hash = bcrypt.hashSync(form.password, salt);
        const datos = {
            user: String(form.user || '').trim(),
            password: hash,
            estado: 1,
            id_tipo_usuario: form.userType.id,
            nombre: form.nombre || '',
            apellidos: form.apellidos || '',
            telefono: form.telefono || '',
            correo: form.correo || '',
            // El select manda el medico completo ({ id, nombre }): parseInt del objeto daba 0 y al interno no se le cobraba su honorario.
            id_medico: parseInt(form.medico?.id ?? form.medico) || 0
          };

        Usuario.create(datos)
        .then(usuario => {
        const { password, ...sinPassword } = usuario.get({ plain: true });
        res.send(sinPassword);

        })
        .catch(err => {
        if (esRepetido(err)) return res.status(409).json(USUARIO_REPETIDO);
        res.status(500).send({
            message:
            err.message || "Ocurrió un error"
        });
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
        const columna = req.query.columna;

        if(columna == '1'){
            var condition = busqueda ? { [Op.or]: [{ user: { [Op.like]: `%${busqueda}%` } }] } : null ;
            var conditionType = null;
        } else if(columna == '2'){
            var condition = null
            var conditionType = busqueda ? { [Op.or]: [{ nombre: { [Op.like]: `%${busqueda}%` } }] } : null ;
        }


        const { limit, offset } = getPagination(page, size);

        // var condition = busqueda ? { [Op.or]: [{ user: { [Op.like]: `%${busqueda}%` } }] } : null ;

        Usuario.findAndCountAll({
            attributes: { exclude: ['password'] },
            include: [
                {
                    model: Tipo,
                    require: true,
                    where: conditionType
                }
            ],
            where: condition,order:[[`${criterio}`,`${order}`]],limit,offset})
        .then(data => {

        console.log('data: '+JSON.stringify(data))
        const response = getPagingData(data, page, limit);

        console.log('response: '+JSON.stringify(response))
        // current_page lo necesita la paginacion (sin el salian "NaN"); from/to son filas.
        res.send({total:response.totalItems,last_page:response.totalPages,current_page:page+1,from:response.totalItems ? offset+1 : 0,to:offset+response.referido.length,data:response.referido});
        })
        .catch(err => {
            res.status(500).send({
            message:
            err.message || "Ha ocurrido un error."
            });
        });
    },


    find (req, res) {
        const id = req.params.id;

        return Usuario.findByPk(id, { attributes: { exclude: ['password'] } })
        .then(usuario => res.status(200).send(usuario))
        .catch(error => res.status(400).send(error))
    },

    update (req, res) {
        let form = req.body.form
        if (!form || !form.id || !form.user || !form.password || !form.userType?.id) {
            return res.status(400).json({ msg: 'Usuario, contraseña y tipo de usuario son requeridos' })
        }
        var salt = bcrypt.genSaltSync(10);
        var hash = bcrypt.hashSync(form.password, salt);
        Usuario.update(
            { 
                user: String(form.user).trim(),
                password: hash,
                id_tipo_usuario: form.userType.id
            },
            { where: { 
                id: form.id 
            } }
        )
        .then(usuario => res.status(200).send('El registro ha sido actualizado'))
        .catch(error => esRepetido(error) ? res.status(409).json(USUARIO_REPETIDO) : res.status(400).send(error))
    },

    activate (req, res) {
        Usuario.update(
            { estado: 1 },
            { where: { 
                id: req.body.id 
            } }
        )
        .then(usuario => res.status(200).send('El registro ha sido activado'))
        .catch(error => res.status(400).send(error))
    },

    // Turnos 24x48: usuarios activos que los llevan y cuando entraron (ayer / hoy / mañana).
    async turnos (req, res) {
        try {
            const usuarios = await Usuario.findAll({
                where: { id_tipo_usuario: TURNO_24X48, estado: 1 },
                attributes: ['id', 'user', 'nombre', 'apellidos', 'turno_referencia'],
                include: [{ model: Tipo, attributes: ['nombre'] }],
                order: [['id_tipo_usuario', 'ASC'], ['nombre', 'ASC']]
            });
            const hoy = hoyGT();
            res.json(usuarios.map((u) => ({ ...u.get({ plain: true }),
                grupo: u.turno_referencia ? GRUPOS[diasDeCiclo(u.turno_referencia, hoy)] : null })));
        } catch (error) {
            console.log(error);
            res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

    // Guarda [{ id, grupo: 'ayer' | 'hoy' | 'manana' | null }]: la referencia es el dia en que entro.
    async guardarTurnos (req, res) {
        try {
            const lista = Array.isArray(req.body.turnos) ? req.body.turnos : [];
            await db.sequelize.transaction(async (t) => {
                for (const { id, grupo } of lista) {
                    const turno_referencia = grupo in DESFASE ? fechaGT(DESFASE[grupo]) : null;
                    await Usuario.update({ turno_referencia },
                        { where: { id, id_tipo_usuario: TURNO_24X48 }, transaction: t });
                }
            });
            res.send('Turnos guardados');
        } catch (error) {
            console.log(error);
            res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

    deactivate (req, res) {
        Usuario.update(
            { estado: 0 },
            { where: { 
                id: req.body.id 
            } }
        )
        .then(usuario =>res.status(200).send('El registro ha sido desactivado'))
        .catch(error => res.status(400).send(error))
    },
    
    get (req, res) {
        Usuario.findAll({attributes: ['id', 'nombre']})
        .then(data => {
            res.send(data);
        })
        .catch(err => {
            res.status(500).send({
            message:
            err.message || "Ha ocurrido un error."
            });
        });
    },

    get_tipo_usuario(req, res) {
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
        const order=req.query.order;


        const { limit, offset } = getPagination(page, size);

        var condition = busqueda ? { [Op.or]: [{ nombre: { [Op.like]: `%${busqueda}%` } }] } : null ;

        Tipo_usuario.findAndCountAll({ where: condition,limit,offset})
        .then(data => {

        console.log('data: '+JSON.stringify(data))
        const response = getPagingData(data, page, limit);

        console.log('response: '+JSON.stringify(response))
        // current_page lo necesita la paginacion (sin el salian "NaN"); from/to son filas.
        res.send({total:response.totalItems,last_page:response.totalPages,current_page:page+1,from:response.totalItems ? offset+1 : 0,to:offset+response.referido.length,data:response.referido});
        })
        .catch(err => {
            res.status(500).send({
            message:
            err.message || "Ha ocurrido un error."
            });
        });
    },

    getSearch (req, res) {
        Usuario.findAll({attributes: ['id', 'nombre']})
        .then(data => {
            res.send(data);
        })
        .catch(err => {
            res.status(500).send({
            message:
            err.message || "Ha ocurrido un error."
            });
        });
    },

};

