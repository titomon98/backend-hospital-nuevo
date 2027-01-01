const db = require('../models');
const { Op } = db.Sequelize;

// Q25 del medico interno (usuario rol 11 con id_medico: casilla 'Es medico interno' en Usuarios). Se cobran al
// trasladar desde Emergencia y cuando el propio interno ingresa o reingresa al paciente directo a hospital.
// Solo en Hospitalizacion: en ambulatorio, quimioterapia y estudio de sueño la fila queda anulada (100) y
// ajustarPorTipo la activa o anula si despues cambian el tipo de paciente.
// Se guardan en detalle_honorarios, pero cuentan como gasto de hospital (ver defaultScope del modelo).
// La cuenta los reconoce por esta descripcion.
const DESCRIPCION = 'pago a medico interno por emergencia';

const LUGAR = 'Emergencia interno';
const estadoPorTipo = (tipo) => (tipo === 'Hospitalización' ? 1 : 100);

const conMedico = (user) =>
    user ? db.usuarios.findOne({ where: { user, id_tipo_usuario: 11, id_medico: { [Op.gt]: 0 } } }) : null;

const cobrar = (interno, id_cuenta, created_by, transaction, estado = 1) => db.detalle_honorarios.create({
    id_medico: interno.id_medico,
    id_cuenta,
    estado,
    lugar: LUGAR,
    descripcion: DESCRIPCION,
    total: 25.00,
    createdAt: new Date(),
    updatedAt: new Date(),
    created_by,
}, { transaction });

const cobrarPorIngreso = async (user, cuenta, transaction) => {
    const interno = await conMedico(user);
    if (interno) await cobrar(interno, cuenta.id, user, transaction, estadoPorTipo(cuenta.tipo_paciente));
};

const ajustarPorTipo = (id_cuenta, tipo, updated_by, transaction) => db.detalle_honorarios.unscoped().update(
    { estado: estadoPorTipo(tipo), updated_by },
    { where: { id_cuenta, lugar: LUGAR, estado: { [Op.in]: [1, 100] } }, transaction }
);

module.exports = { conMedico, cobrar, cobrarPorIngreso, ajustarPorTipo };
