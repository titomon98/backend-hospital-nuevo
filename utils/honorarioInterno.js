const db = require('../models');
const { Op } = db.Sequelize;

// Q25 del medico interno (usuario rol 11 con id_medico: casilla 'Es medico interno' en Usuarios). Se cobran al
// trasladar desde Emergencia y cuando el propio interno ingresa o reingresa al paciente directo a hospital.
// La cuenta lo reconoce por esta descripcion.
const DESCRIPCION = 'pago a medico interno por emergencia';

const conMedico = (user) =>
    user ? db.usuarios.findOne({ where: { user, id_tipo_usuario: 11, id_medico: { [Op.gt]: 0 } } }) : null;

const cobrar = (interno, id_cuenta, created_by, transaction) => db.detalle_honorarios.create({
    id_medico: interno.id_medico,
    id_cuenta,
    estado: 1,
    lugar: 'Emergencia interno',
    descripcion: DESCRIPCION,
    total: 25.00,
    createdAt: new Date(),
    updatedAt: new Date(),
    created_by,
}, { transaction });

const cobrarPorIngreso = async (user, id_cuenta, transaction) => {
    const interno = await conMedico(user);
    if (interno) await cobrar(interno, id_cuenta, user, transaction);
};

module.exports = { conMedico, cobrar, cobrarPorIngreso };
