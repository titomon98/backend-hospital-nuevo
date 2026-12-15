'use strict';
// Busqueda de paciente: nombres, apellidos, nombre completo, CUI y expediente con o sin guion.
// `tabla` es el alias SQL de expedientes en la consulta: 'expedientes' si es el modelo
// principal, 'cuenta->expediente' si viene incluido por la cuenta, etc.
const db = require('../models');
const Op = db.Sequelize.Op;

module.exports = function busquedaPaciente(busqueda, tabla = 'expedientes') {
    const q = String(busqueda || '').trim();
    if (!q) return {};
    const col = (c) => db.sequelize.col(`${tabla}.${c}`);
    const like = { [Op.like]: `%${q}%` };
    const w = (expr, cond = like) => db.sequelize.where(expr, cond);
    return { [Op.or]: [
        w(col('nombres')), w(col('apellidos')), w(col('cui')),
        w(db.sequelize.fn('CONCAT', col('nombres'), ' ', col('apellidos'))),
        w(db.sequelize.fn('REPLACE', col('expediente'), '-', ''), { [Op.like]: `%${q.replace(/-/g, '')}%` }),
    ] };
};
