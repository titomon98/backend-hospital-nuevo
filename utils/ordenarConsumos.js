'use strict'
// Consumos de una cuenta para las pestanas de consumos, en orden alfabetico por producto.
// Los NO revisados del mismo producto van en un solo renglon (suma de cantidad y total;
// id/cantidad_ultimo del mas reciente: eliminar quita ese). Los revisados van uno por uno
// con quien los reviso. revision: 'pendiente' (rojo), 'incompleto' (amarillo: se reviso
// con cantidad distinta) o 'completo' (verde). created_by/revisado_por: nombre y apellidos.
// ponytail: agrupa dentro de la pagina que pide vuetable, no entre paginas.
const db = require('../models');
const { Op } = db.Sequelize;

// Area de los consumos: la del parametro (sin area = todas). Las rutas listSinEmergencia
// (historial de Gerencia) marcan req.sinEmergencia: todas las areas menos Emergencia.
const filtroArea = (req) => (req.sinEmergencia
    ? { descripcion: { [Op.notLike]: '%Emergencia%' } }
    : { descripcion: { [Op.like]: `%${req.params.area || ''}%` } });

const nombreDe = (f, prodKey) => (f[prodKey] && f[prodKey].nombre) || f.descripcion || '';

const fmt = (n) => (Number.isInteger(n) ? n.toString() : n.toFixed(2));
const unicos = (arr) => [...new Set(arr.filter(Boolean))].join(', ');
// 'dd/mm/aaaa hh:mm' en hora de Guatemala.
const fechaGT = (d) => (d ? new Date(d).toLocaleString('es-GT', { timeZone: 'America/Guatemala', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '');

// orden: req.query; criterio 'createdAt' ordena por fecha de registro, si no alfabetico.
async function ordenarConsumos(filas, idCol, prodKey, orden = {}) {
    const users = [...new Set(filas.flatMap((f) => [f.created_by, f.reviewed_by, f.admin_reviewed_by]).filter(Boolean))];
    const nombres = users.length ? Object.fromEntries((await db.usuarios.findAll({ where: { user: users }, attributes: ['user', 'nombre', 'apellidos'] }))
        .map((u) => [u.user, `${u.nombre || ''} ${u.apellidos || ''}`.trim() || u.user])) : {};
    const nombre = (u) => (u ? nombres[u] || u : '');

    const quien = (u, at) => nombre(u) + (at ? ` (${fechaGT(at)})` : '');

    const grupos = new Map();
    for (const f of filas) {
        // Cargo de paquete (sin producto) y revisados: renglon propio.
        const key = f[idCol] && !f.reviewed_by && !f.admin_reviewed_by ? `p${f[idCol]}` : `r${f.id}`;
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
            created_by: unicos(items.map((i) => nombre(i.created_by))),
            // Dos revisiones independientes: enfermeria y gerencia/administracion (esta puede corregir la cantidad).
            revision_enfermeria: { estado: ultimo.reviewed_by ? 'completo' : 'pendiente', por: quien(ultimo.reviewed_by, ultimo.reviewed_at) },
            revision_admin: {
                estado: !ultimo.admin_reviewed_by ? 'pendiente' : Number(ultimo.inconsistente) === 1 ? 'incompleto' : 'completo',
                por: quien(ultimo.admin_reviewed_by, ultimo.admin_reviewed_at),
            },
            registros: items.length,
            // Cada registro del renglon, para elegir cual eliminar.
            detalle: items.map((i) => ({ id: i.id, cantidad: i.cantidad, created_by: nombre(i.created_by), fecha: fechaGT(i.createdAt) })),
        };
    }).sort(orden.criterio === 'createdAt'
        ? (a, b) => (String(orden.order).toLowerCase() === 'desc' ? b.id - a.id : a.id - b.id)
        : (a, b) => nombreDe(a, prodKey).localeCompare(nombreDe(b, prodKey), 'es', { sensitivity: 'base' }) || a.id - b.id);
}

module.exports = { ordenarConsumos, filtroArea };

if (require.main === module) {
    const assert = require('assert');
    (async () => {
        const r = await ordenarConsumos([
            { id: 3, id_medicamento: 7, medicamento: { nombre: 'ketorolaco' }, cantidad: '1', total: '10.00', precio_venta: '10.00' },
            { id: 1, id_medicamento: 5, medicamento: { nombre: 'Acetaminofen' }, cantidad: '2', total: '4.00', precio_venta: '2.00', admin_reviewed_by: 'zz', inconsistente: 1 },
            { id: 2, id_medicamento: 7, medicamento: { nombre: 'ketorolaco' }, cantidad: '2', total: '24.00', precio_venta: '12.00' },
            { id: 4, id_medicamento: 7, medicamento: { nombre: 'ketorolaco' }, cantidad: '1', total: '10.00', precio_venta: '10.00', reviewed_by: 'zz' },
        ], 'id_medicamento', 'medicamento');
        assert.deepStrictEqual(r.map((x) => [x.id, x.cantidad, x.total, x.precio_venta, x.cantidad_ultimo, x.registros, x.revision_enfermeria.estado, x.revision_admin.estado]), [
            [1, '2', '4.00', '2.00', '2', 1, 'pendiente', 'incompleto'],
            [3, '3', '34.00', 'Varios', '1', 2, 'pendiente', 'pendiente'],
            [4, '1', '10.00', '10.00', '1', 1, 'completo', 'pendiente'],
        ]);
        console.log('ordenarConsumos OK');
        await db.sequelize.close();
    })();
}
