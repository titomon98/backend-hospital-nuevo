'use strict'
const db = require('../models');

// { usuario: 'Nombre Apellidos' } de los usuarios indicados (sin nombre, el mismo usuario).
module.exports = async (usuarios) => {
    const user = [...new Set(usuarios.filter(Boolean))];
    if (!user.length) return {};
    const filas = await db.usuarios.findAll({ where: { user }, attributes: ['user', 'nombre', 'apellidos'], raw: true });
    return Object.fromEntries(filas.map((u) => [u.user, `${u.nombre || ''} ${u.apellidos || ''}`.trim() || u.user]));
};
