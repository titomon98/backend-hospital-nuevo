'use strict'
// Consumos de una cuenta para las pestanas de consumos: en orden alfabetico por producto
// (mismo producto en orden de ingreso) y created_by como nombre y apellidos del usuario.
const db = require('../models');
const { Op } = db.Sequelize;

// Area de los consumos: la del parametro (sin area = todas). Las rutas listSinEmergencia
// (historial de Gerencia) marcan req.sinEmergencia: todas las areas menos Emergencia.
const filtroArea = (req) => (req.sinEmergencia
    ? { descripcion: { [Op.notLike]: '%Emergencia%' } }
    : { descripcion: { [Op.like]: `%${req.params.area || ''}%` } });

const nombreDe = (f, prodKey) => (f[prodKey] && f[prodKey].nombre) || f.descripcion || '';

async function ordenarConsumos(filas, idCol, prodKey) {
    const users = [...new Set(filas.map((f) => f.created_by).filter(Boolean))];
    const nombres = users.length ? Object.fromEntries((await db.usuarios.findAll({ where: { user: users }, attributes: ['user', 'nombre', 'apellidos'] }))
        .map((u) => [u.user, `${u.nombre || ''} ${u.apellidos || ''}`.trim() || u.user])) : {};
    return filas
        .map((f) => ({ ...f, created_by: f.created_by ? nombres[f.created_by] || f.created_by : '' }))
        .sort((a, b) => nombreDe(a, prodKey).localeCompare(nombreDe(b, prodKey), 'es', { sensitivity: 'base' }) || a.id - b.id);
}

module.exports = { ordenarConsumos, filtroArea };

if (require.main === module) {
    const assert = require('assert');
    (async () => {
        const r = await ordenarConsumos([
            { id: 3, medicamento: { nombre: 'ketorolaco' } },
            { id: 1, medicamento: { nombre: 'Acetaminofen' } },
            { id: 2, medicamento: { nombre: 'ketorolaco' } },
        ], 'id_medicamento', 'medicamento');
        assert.deepStrictEqual(r.map((x) => x.id), [1, 2, 3]);
        console.log('ordenarConsumos OK');
        await db.sequelize.close();
    })();
}
