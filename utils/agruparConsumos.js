'use strict'
// Consumos de una cuenta para las pestanas de consumos: un renglon por producto (suma de
// cantidad y total), en orden alfabetico, con el nombre de quien los ingreso.
// El renglon conserva id/cantidad_ultimo del registro mas reciente: eliminar quita ese.
// Filas sin producto (cargo de paquete: id_quirurgico NULL) no se agrupan.
const db = require('../models');

const fmt = (n) => (Number.isInteger(n) ? n.toString() : n.toFixed(2));
const unicos = (arr) => [...new Set(arr.filter(Boolean))].join(', ');

async function agruparConsumos(filas, idCol, prodKey) {
    const users = [...new Set(filas.map((f) => f.created_by).filter(Boolean))];
    const nombres = users.length ? Object.fromEntries((await db.usuarios.findAll({ where: { user: users }, attributes: ['user', 'nombre', 'apellidos'] }))
        .map((u) => [u.user, `${u.nombre || ''} ${u.apellidos || ''}`.trim() || u.user])) : {};

    const grupos = new Map();
    for (const f of filas) {
        const key = f[idCol] ? `p${f[idCol]}` : `r${f.id}`;
        if (!grupos.has(key)) grupos.set(key, []);
        grupos.get(key).push(f);
    }
    return [...grupos.values()].map((items) => {
        items.sort((a, b) => a.id - b.id);
        const ultimo = items[items.length - 1];
        const precios = [...new Set(items.map((i) => parseFloat(i.precio_venta)))];
        return {
            ...ultimo,
            cantidad: fmt(items.reduce((a, i) => a + parseFloat(i.cantidad || 0), 0)),
            cantidad_ultimo: ultimo.cantidad,
            total: items.reduce((a, i) => a + parseFloat(i.total || 0), 0).toFixed(2),
            precio_venta: precios.length === 1 ? ultimo.precio_venta : 'Varios',
            created_by: unicos(items.map((i) => (i.created_by ? nombres[i.created_by] || i.created_by : ''))),
            descripcion: unicos(items.map((i) => i.descripcion)),
            registros: items.length,
        };
    }).sort((a, b) => ((a[prodKey] && a[prodKey].nombre) || a.descripcion || '')
        .localeCompare((b[prodKey] && b[prodKey].nombre) || b.descripcion || '', 'es', { sensitivity: 'base' }));
}

module.exports = { agruparConsumos };

if (require.main === module) {
    const assert = require('assert');
    (async () => {
        const r = await agruparConsumos([
            { id: 3, id_medicamento: 7, medicamento: { nombre: 'ketorolaco' }, cantidad: '1', total: '10.00', precio_venta: '10.00', descripcion: 'Hospitalizacion' },
            { id: 1, id_medicamento: 5, medicamento: { nombre: 'Acetaminofen' }, cantidad: '2', total: '4.00', precio_venta: '2.00', descripcion: 'Hospitalizacion' },
            { id: 2, id_medicamento: 7, medicamento: { nombre: 'ketorolaco' }, cantidad: '2', total: '24.00', precio_venta: '12.00', descripcion: 'Hospitalizacion' },
        ], 'id_medicamento', 'medicamento');
        assert.deepStrictEqual(r.map((x) => [x.medicamento.nombre, x.cantidad, x.total, x.precio_venta, x.id, x.cantidad_ultimo, x.registros]),
            [['Acetaminofen', '2', '4.00', '2.00', 1, '2', 1], ['ketorolaco', '3', '34.00', 'Varios', 3, '1', 2]]);
        console.log('agruparConsumos OK');
        await db.sequelize.close();
    })();
}
