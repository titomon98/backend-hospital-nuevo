'use strict'
const db = require('../../models');

const ROLES_ADMIN = [1, 3];

// Avance de las dos revisiones de una cuenta (enfermeria y gerencia/administracion),
// contado de los consumos: si entra uno nuevo, vuelve a quedar pendiente. Se excluyen
// los cargos de paquete (id_quirurgico NULL): no son productos revisables.
async function resumenRevision(id_cuenta) {
    const { Op } = db.Sequelize;
    const attributes = ['reviewed_by', 'admin_reviewed_by', 'inconsistente'];
    const filas = (await Promise.all([
        db.detalle_consumo_medicamentos.findAll({ where: { id_cuenta, estado: 1 }, attributes, raw: true }),
        db.detalle_consumo_quirugicos.findAll({ where: { id_cuenta, estado: 1, id_quirurgico: { [Op.ne]: null } }, attributes, raw: true }),
        db.detalle_consumo_comunes.findAll({ where: { id_cuenta, estado: 1 }, attributes, raw: true })
    ])).flat();
    const avance = (campo) => {
        const hechos = filas.filter((f) => f[campo]);
        return { revisados: hechos.length, por: [...new Set(hechos.map((f) => f[campo]))].join(', ') };
    };
    return {
        id_cuenta,
        total: filas.length,
        corregidos: filas.filter((f) => Number(f.inconsistente) === 1).length,
        enfermeria: avance('reviewed_by'),
        admin: avance('admin_reviewed_by')
    };
}

// Revision de los consumos de una cuenta (medicamentos, anestesicos, quirurgico y comun).
// Son dos: enfermeria (roles 9 y 11) y gerencia/administracion (roles 1 y 3).
module.exports = {
    // Confirma la cantidad realmente usada de UN consumo. Si difiere de lo
    // registrado es una "inconsistencia": ajusta cantidad/total del consumo,
    // devuelve/descuenta la diferencia en el inventario del area y ajusta el
    // total de la cuenta (si el consumo tiene precio; los de paquete son Q0).
    // Solo roles 1 y 3 pueden modificar la cantidad; 9 y 11 solo confirman igual.
    // Cada rol marca su propia revision: la de administracion no pisa la de enfermeria.
    async confirmarConsumo(req, res) {
        const { id_consumo, tipo, cantidad_real, id_cuenta, movimiento, user, user_type } = req.body;
        const rol = parseInt(user_type);
        if (![...ROLES_ADMIN, 9, 11].includes(rol)) {
            return res.status(403).json({ msg: 'No autorizado para revisar consumos' });
        }
        const revision = ROLES_ADMIN.includes(rol)
            ? { admin_reviewed_by: user, admin_reviewed_at: new Date() }
            : { reviewed_by: user, reviewed_at: new Date() };
        const map = {
            medicamento: { Mov: db.detalle_consumo_medicamentos, Prod: db.medicamentos, idCol: 'id_medicamento', inventariable: false },
            quirurgico:  { Mov: db.detalle_consumo_quirugicos,   Prod: db.quirurgicos,   idCol: 'id_quirurgico',  inventariable: true },
            comun:       { Mov: db.detalle_consumo_comunes,      Prod: db.comunes,       idCol: 'id_comun',       inventariable: true }
        };
        const info = map[tipo];
        if (!info) return res.status(400).json({ msg: 'Tipo de consumo inválido' });
        const columna = movimiento === 'SALIDAQ' ? 'existencia_actual_quirofano' : 'existencia_actual_farmacia';

        const t = await db.sequelize.transaction();
        try {
            const consumo = await info.Mov.findByPk(id_consumo, { transaction: t });
            if (!consumo) { await t.rollback(); return res.status(404).json({ msg: 'Consumo no encontrado' }); }

            const registrada = parseFloat(consumo.cantidad);
            const real = parseFloat(cantidad_real);
            if (isNaN(real) || real < 0) { await t.rollback(); return res.status(400).json({ msg: 'Cantidad real inválida' }); }
            const diff = real - registrada; // >0 uso mas, <0 uso menos

            if (diff !== 0) {
                if (!ROLES_ADMIN.includes(rol)) {
                    await t.rollback();
                    return res.status(403).json({ msg: 'Solo gerencia/administración puede modificar la cantidad' });
                }
                const precio = parseFloat(consumo.precio_venta) || 0;
                const idProd = consumo[info.idCol];

                // ¿El producto lleva inventario? (medicamentos siempre; quirurgico/comun solo INVENTARIADO)
                let ajustaInventario = !info.inventariable;
                if (info.inventariable && idProd) {
                    const prod = await info.Prod.findByPk(idProd, { transaction: t });
                    ajustaInventario = !!(prod && prod.inventariado === 'INVENTARIADO');
                } else if (!info.inventariable) {
                    ajustaInventario = true;
                }

                await consumo.update({
                    cantidad: real,
                    total: (real * precio).toFixed(2),
                    ...revision,
                    inconsistente: 1
                }, { transaction: t });

                // Ajuste de cobro (solo si el consumo tiene precio; paquete = Q0 no cambia cobro)
                if (precio > 0) {
                    const cuenta = await db.cuentas.findByPk(id_cuenta, { transaction: t, lock: t.LOCK.UPDATE });
                    if (cuenta) {
                        const nuevoTotal = (parseFloat(cuenta.total) || 0) + (diff * precio);
                        await cuenta.update({ total: nuevoTotal.toFixed(2) }, { transaction: t });
                    }
                }

                // Ajuste de inventario: devuelve (registrada-real) si uso menos, descuenta si uso mas.
                if (ajustaInventario && idProd) {
                    await info.Prod.increment(columna, { by: (registrada - real), where: { id: idProd }, transaction: t });
                }
            } else {
                await consumo.update(revision, { transaction: t });
            }

            await t.commit();
            return res.json({ ok: true });
        } catch (error) {
            await t.rollback();
            console.log(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error al confirmar el consumo' });
        }
    },

    // Lista los consumos de una cuenta para revisarlos uno por uno, separados por
    // rubro (medicamentos, anestesicos, material quirurgico, material comun) y
    // filtrados por el area donde se suministraron. Excluye los cargos de paquete
    // (id_quirurgico NULL). El campo `tipo` es el que espera confirmarConsumo
    // (medicamento/quirurgico/comun); `rubro` es solo para agrupar en pantalla.
    async getConsumosRevision(req, res) {
        const Op = db.Sequelize.Op;
        const id_cuenta = req.params.id_cuenta;
        // Area por la que se filtra (p.ej. Hospitalizacion, Quirofano). Opcional:
        // sin ella se devuelven los consumos de todas las areas de la cuenta.
        const area = req.query.area;
        // Nota de convencion del sistema: el flag `anestesico` esta invertido en BD;
        // anestesico=1 es medicamento normal, anestesico=0 es anestesico.
        try {
            const filtroArea = area ? { descripcion: { [Op.like]: `%${area}%` } } : {};
            const [med, qui, com] = await Promise.all([
                db.detalle_consumo_medicamentos.findAll({
                    where: { id_cuenta, estado: 1, ...filtroArea },
                    include: [{ model: db.medicamentos, attributes: ['nombre', 'anestesico'] }],
                    attributes: ['id', 'cantidad', 'precio_venta', 'reviewed_by', 'reviewed_at', 'admin_reviewed_by', 'admin_reviewed_at', 'inconsistente', 'descripcion', 'created_by', 'createdAt']
                }),
                db.detalle_consumo_quirugicos.findAll({
                    where: { id_cuenta, estado: 1, id_quirurgico: { [Op.ne]: null }, ...filtroArea },
                    include: [{ model: db.quirurgicos, attributes: ['nombre'] }],
                    attributes: ['id', 'cantidad', 'precio_venta', 'reviewed_by', 'reviewed_at', 'admin_reviewed_by', 'admin_reviewed_at', 'inconsistente', 'descripcion', 'created_by', 'createdAt']
                }),
                db.detalle_consumo_comunes.findAll({
                    where: { id_cuenta, estado: 1, ...filtroArea },
                    include: [{ model: db.comunes, attributes: ['nombre'] }],
                    attributes: ['id', 'cantidad', 'precio_venta', 'reviewed_by', 'reviewed_at', 'admin_reviewed_by', 'admin_reviewed_at', 'inconsistente', 'descripcion', 'created_by', 'createdAt']
                })
            ]);
            // "administrado en": el area viene embebida en la descripcion como
            // "... En el area de <Area>".
            const areaDe = (desc) => {
                if (!desc) return '';
                const partes = String(desc).split('En el area de ');
                return partes.length > 1 ? partes[1].trim() : '';
            };
            const armar = (arr, tipo, key, rubroFn) => arr.map(x => {
                const p = x.get({ plain: true });
                return {
                    id: p.id,
                    tipo,
                    rubro: rubroFn ? rubroFn(p) : tipo,
                    nombre: (p[key] && p[key].nombre) ? p[key].nombre : 'Sin nombre',
                    administrado_en: areaDe(p.descripcion),
                    cantidad: p.cantidad,
                    precio_venta: p.precio_venta,
                    reviewed_by: p.reviewed_by,
                    reviewed_at: p.reviewed_at,
                    admin_reviewed_by: p.admin_reviewed_by,
                    admin_reviewed_at: p.admin_reviewed_at,
                    inconsistente: p.inconsistente,
                    created_by: p.created_by,
                    createdAt: p.createdAt
                };
            });
            const rubroMed = (p) => (p.medicamento && p.medicamento.anestesico === 0) ? 'anestesico' : 'medicamento';
            const medicamentos = armar(med, 'medicamento', 'medicamento', rubroMed);
            const lista = [
                ...medicamentos.filter(m => m.rubro === 'medicamento'),
                ...medicamentos.filter(m => m.rubro === 'anestesico'),
                ...armar(qui, 'quirurgico', 'quirurgico', () => 'quirurgico'),
                ...armar(com, 'comun', 'comune', () => 'comun')
            ];
            // Quien ingreso cada consumo: nombre y apellidos del usuario (created_by guarda el usuario).
            const users = [...new Set(lista.flatMap(c => [c.created_by, c.reviewed_by, c.admin_reviewed_by]).filter(Boolean))];
            const nombres = users.length ? Object.fromEntries((await db.usuarios.findAll({ where: { user: users }, attributes: ['user', 'nombre', 'apellidos'] }))
                .map(u => [u.user, `${u.nombre || ''} ${u.apellidos || ''}`.trim() || u.user])) : {};
            lista.forEach(c => {
                c.ingresado_por = c.created_by ? (nombres[c.created_by] || c.created_by) : '';
                c.revisado_por = c.reviewed_by ? (nombres[c.reviewed_by] || c.reviewed_by) : '';
                c.admin_revisado_por = c.admin_reviewed_by ? (nombres[c.admin_reviewed_by] || c.admin_reviewed_by) : '';
            });
            return res.json(lista);
        } catch (error) {
            console.log(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

    async get(req, res) {
        try {
            return res.json(await resumenRevision(req.params.id_cuenta));
        } catch (error) {
            console.log(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    }
};
