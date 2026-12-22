'use strict';
const db = require('../models');
const { Op } = db.Sequelize;

// Filtro createdAt (UTC real) desde el dia del ingreso actual del paciente (fecha_ingreso_reciente,
// hora GT). Las areas no muestran notas, ordenes, recetas ni evoluciones de ingresos anteriores.
// ponytail: desde el inicio del dia (no la hora exacta) para no ocultar notas si se corrige la hora de ingreso.
async function desdeAdmisionActual(id_expediente) {
    const e = await db.expedientes.findByPk(id_expediente, { attributes: ['fecha_ingreso_reciente'] });
    if (!e || !e.fecha_ingreso_reciente) return {};
    const desde = new Date(`${e.fecha_ingreso_reciente}T00:00:00-06:00`);
    return isNaN(desde) ? {} : { createdAt: { [Op.gte]: desde } };
}

module.exports = { desdeAdmisionActual };
