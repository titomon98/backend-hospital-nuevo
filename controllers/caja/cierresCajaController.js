'use strict'
const bcrypt = require('bcryptjs');
const db = require('../../models');
const { cortesDelDia } = require('./cuentasController');
const { cortesLabDelDia } = require('../laboratorio/labDetalleCuentasController');
const { HORA_CIERRE, diaCorteDeGt, diaCorteDeUtc } = require('../../utils/corteCaja');
const { Op } = db.Sequelize;
const Cierre = db.cierres_caja;
const Nota = db.notas_corte;

const METODOS = ['efectivo', 'tarjeta', 'recargoTarjeta', 'deposito', 'cheque', 'seguro', 'transferencia'];

// Quien puede hacer el corte (caja, administracion, gerencia) y quien lo valida
// con su contraseña (gerencia o administracion), por area. Hospital y honorarios salen
// de las mismas cuentas cobradas y se cierran/validan por separado: cada uno toma su
// parte de cada pago (pago.categoria o, si no tiene, la proporcion de campo/total_pagado),
// igual que metodosPagoPor en Cortes.vue.
const AREAS = {
    hospital: { hacen: [1, 3, 7], validan: [1, 3], cortes: cortesDelDia, pagos: (c) => c.detalle_pago_cuentas, campo: 'total_hospital', categoria: 'hospital' },
    honorarios: { hacen: [1, 3, 7], validan: [1, 3], cortes: cortesDelDia, pagos: (c) => c.detalle_pago_cuentas, campo: 'total_honorarios', categoria: 'honorarios' },
    laboratorio: { hacen: [2, 4, 8], validan: [2, 4], cortes: cortesLabDelDia, pagos: (c) => c.detalle_pago }
};
// Cierres que dependen de los cobros de cuentas de hospital (se rehacen si estos cambian).
const AREAS_HOSPITAL = ['hospital', 'honorarios'];

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const q2 = (n) => Math.round(n * 100) / 100;
const GERENCIA = [1];
// Metodos que se pueden corregir entre si (seguro y recargo de tarjeta quedan igual).
const EDITABLES = ['efectivo', 'tarjeta', 'deposito', 'cheque', 'transferencia'];

// Dinero cobrado en el corte del dia, por metodo de pago (mismo calculo que el PDF).
async function totalesDelCorte(area, fecha) {
    const cfg = AREAS[area];
    const cuentas = await cfg.cortes(fecha);
    const t = Object.fromEntries(METODOS.map((m) => [m, 0]));
    cuentas.forEach((c) => {
        const pagado = parseFloat(c.total_pagado) || 0;
        const razon = cfg.campo && pagado > 0 ? (parseFloat(c[cfg.campo]) || 0) / pagado : 0;
        const factor = (p) => (!cfg.campo ? 1 : p.categoria ? (p.categoria === cfg.categoria ? 1 : 0) : razon);
        (cfg.pagos(c) || []).forEach((p) => {
            METODOS.forEach((m) => { t[m] += (parseFloat(p[m]) || 0) * factor(p); });
        });
    });
    METODOS.forEach((m) => { t[m] = q2(t[m]); });
    const cantidad = cfg.campo ? cuentas.filter((c) => (parseFloat(c[cfg.campo]) || 0) > 0).length : cuentas.length;
    return { ...t, total: q2(METODOS.reduce((a, m) => a + t[m], 0)), cantidad_cuentas: cantidad };
}

// Fecha y hora actual de Guatemala (GMT-6, sin horario de verano) como 'YYYY-MM-DDTHH:mm'.
const ahoraGT = () => new Date(Date.now() - 6 * 3600 * 1000).toISOString().slice(0, 16);

// Confirma la contraseña del usuario con sesión (firma de quien valida o corrige).
async function passwordPropia(req, password) {
    if (!password) return false;
    const usuario = await db.usuarios.findOne({ where: { id: req.user.user_id, estado: 1 } });
    return !!usuario && bcrypt.compare(password, usuario.password);
}

const error400 = (res, error) => {
    console.log(error);
    return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
};

module.exports = {
    totalesDelCorte,

    // Paso 1 (caja, administracion o gerencia, en su computadora): POST { area, fecha }.
    // Un cierre por dia y area; queda pendiente de validacion.
    async cerrar(req, res) {
        try {
            const { area, fecha } = req.body;
            const cfg = AREAS[area];
            if (!cfg || !/^\d{4}-\d{2}-\d{2}$/.test(fecha || '')) {
                return res.status(400).json({ msg: 'Datos del corte inválidos' });
            }
            if (!cfg.hacen.includes(Number(req.user.id_tipo_usuario))) {
                return res.status(403).json({ msg: 'No tiene permiso para cerrar la caja' });
            }
            // El corte del dia D termina a las 3:00 PM de D.
            if (ahoraGT() < `${fecha}T${HORA_CIERRE}:00`) {
                return res.status(400).json({ msg: `La caja de ese día se cierra a partir de las ${HORA_CIERRE - 12}:00 PM` });
            }
            const previo = await Cierre.findOne({ where: { area, fecha } });
            if (previo) {
                return res.status(409).json({ msg: `La caja de ese día ya fue cerrada por ${previo.created_by}. Solo Gerencia o Administración puede corregirla.` });
            }
            const cierre = await Cierre.create({
                area,
                fecha,
                ...(await totalesDelCorte(area, fecha)),
                created_by: req.user.user,
                updated_by: req.user.user
            });
            res.status(201).json(cierre);
        } catch (error) {
            // UNIQUE(area, fecha): dos cierres al mismo tiempo.
            if (error.name === 'SequelizeUniqueConstraintError') return res.status(409).json({ msg: 'La caja de ese día ya fue cerrada' });
            return error400(res, error);
        }
    },

    // Paso 2 (gerencia o administracion, en su computadora): POST { id, password, corregir }.
    // Valida un cierre pendiente; con corregir, recalcula los montos (guarda el total anterior).
    async validar(req, res) {
        try {
            const { id, password, corregir } = req.body;
            const cierre = await Cierre.findByPk(id);
            if (!cierre) return res.status(404).json({ msg: 'Cierre no encontrado' });
            if (!AREAS[cierre.area].validan.includes(Number(req.user.id_tipo_usuario))) {
                return res.status(403).json({ msg: 'Solo Gerencia o Administración puede validar o corregir el cierre' });
            }
            if (!corregir && cierre.validado_por) {
                return res.status(409).json({ msg: `Este cierre ya fue validado por ${cierre.validado_por}` });
            }
            if (!(await passwordPropia(req, password))) {
                return res.status(401).json({ msg: 'Contraseña incorrecta' });
            }
            const firma = { validado_por: req.user.user, fecha_validacion: new Date(), updated_by: req.user.user };
            await cierre.update(corregir
                ? { ...(await totalesDelCorte(cierre.area, cierre.fecha)), total_anterior: cierre.total, corregido_por: req.user.user, ...firma }
                : firma);
            res.json(cierre);
        } catch (error) {
            return error400(res, error);
        }
    },

    // PUT { area, id_cuenta, fecha: 'YYYY-MM-DD', hora: 'HH:mm' } (hora de Guatemala).
    // Solo Gerencia/Administracion: mueve el cobro de una cuenta pagada a otro corte.
    // Los cierres del corte de origen y de destino se eliminan para hacerlos de nuevo.
    async fechaCobro(req, res) {
        try {
            const { area, id_cuenta, fecha, hora } = req.body;
            const cfg = AREAS[area];
            if (!cfg || !/^\d{4}-\d{2}-\d{2}$/.test(fecha || '') || !/^\d{2}:\d{2}$/.test(hora || '')) {
                return res.status(400).json({ msg: 'Ingrese una fecha y hora válidas' });
            }
            if (!cfg.validan.includes(Number(req.user.id_tipo_usuario))) {
                return res.status(403).json({ msg: 'Solo Gerencia o Administración puede cambiar la fecha de cobro' });
            }
            const lab = area === 'laboratorio';
            const cuenta = await (lab ? db.lab_cuentas : db.cuentas).findByPk(id_cuenta);
            if (!cuenta || Number(cuenta.estado) !== 0) return res.status(400).json({ msg: 'La cuenta no está pagada' });

            const gt = new Date(`${fecha}T${hora}:00Z`); // hora GT anclada a UTC
            const diaAnterior = lab ? diaCorteDeGt(cuenta.fecha_corte) : diaCorteDeUtc(cuenta.fecha_cobro || cuenta.updatedAt);
            const diaNuevo = diaCorteDeGt(gt);
            const user = req.user.user;
            const result = await db.sequelize.transaction(async (t) => {
                if (lab) await cuenta.update({ fecha_corte: gt, updated_by: user }, { transaction: t });
                else await cuenta.update({ fecha_cobro: new Date(gt.getTime() + 6 * 3600 * 1000), updated_by: user }, { transaction: t, silent: true });
                const dias = [...new Set([diaAnterior, diaNuevo])];
                const borrados = await Cierre.findAll({ where: { area: lab ? area : AREAS_HOSPITAL, fecha: { [Op.in]: dias } }, transaction: t });
                await Cierre.destroy({ where: { id: borrados.map((c) => c.id) }, transaction: t });
                return { dia_corte: diaNuevo, cierres_eliminados: borrados.map((c) => c.fecha) };
            });
            res.json(result);
        } catch (error) {
            return error400(res, error);
        }
    },

    // GET ?id_cuenta (solo Gerencia) -> pagos de la cuenta por rubro y sus correcciones.
    async pagos(req, res) {
        try {
            if (!GERENCIA.includes(Number(req.user.id_tipo_usuario))) {
                return res.status(403).json({ msg: 'Solo Gerencia puede ver y corregir formas de pago' });
            }
            const id = req.query.id_cuenta;
            const cuenta = await db.cuentas.findByPk(id, { include: [{ model: db.expedientes, attributes: ['expediente', 'nombres', 'apellidos'] }] });
            if (!cuenta) return res.status(404).json({ msg: 'Cuenta no encontrada' });
            const [pagos, correcciones] = await Promise.all([
                db.detalle_pago_cuentas.findAll({ where: { id_cuenta: id }, order: [['id', 'ASC']] }),
                db.correcciones_forma_pago.findAll({ where: { id_cuenta: id }, order: [['id', 'DESC']] })
            ]);
            const e = cuenta.expediente || {};
            res.json({
                cuenta: {
                    id: cuenta.id, numero: cuenta.numero, estado: cuenta.estado, total: cuenta.total, total_pagado: cuenta.total_pagado,
                    expediente: e.expediente, paciente: `${e.nombres || ''} ${e.apellidos || ''}`.trim(),
                    dia_corte: Number(cuenta.estado) === 0 ? diaCorteDeUtc(cuenta.fecha_cobro || cuenta.updatedAt) : null
                },
                pagos,
                correcciones: correcciones.map((c) => ({ ...c.get({ plain: true }), antes: JSON.parse(c.antes), despues: JSON.parse(c.despues) }))
            });
        } catch (error) {
            return error400(res, error);
        }
    },

    // PUT { id_pago, efectivo, tarjeta, deposito, cheque, transferencia, motivo } (solo Gerencia).
    // Mueve montos entre metodos de un pago: la suma no cambia (seguro y recargo no se tocan).
    // Queda en la bitacora y el cierre del corte de esa cuenta se elimina para hacerlo de nuevo.
    async formaPago(req, res) {
        try {
            if (!GERENCIA.includes(Number(req.user.id_tipo_usuario))) {
                return res.status(403).json({ msg: 'Solo Gerencia puede corregir formas de pago' });
            }
            const motivo = String(req.body.motivo || '').trim();
            if (motivo.length < 5) return res.status(400).json({ msg: 'Escriba el motivo de la corrección' });
            const pago = await db.detalle_pago_cuentas.findByPk(req.body.id_pago);
            if (!pago) return res.status(404).json({ msg: 'Pago no encontrado' });

            const antes = Object.fromEntries(EDITABLES.map((m) => [m, q2(parseFloat(pago[m]) || 0)]));
            const despues = Object.fromEntries(EDITABLES.map((m) => [m, q2(Number(req.body[m]))]));
            if (EDITABLES.some((m) => !Number.isFinite(despues[m]) || despues[m] < 0)) {
                return res.status(400).json({ msg: 'Los montos deben ser números mayores o iguales a 0' });
            }
            const suma = (o) => q2(EDITABLES.reduce((a, m) => a + o[m], 0));
            if (suma(despues) !== suma(antes)) {
                return res.status(400).json({ msg: `La suma de los métodos debe seguir siendo Q${suma(antes).toFixed(2)} (ingresó Q${suma(despues).toFixed(2)})` });
            }
            if (EDITABLES.every((m) => despues[m] === antes[m])) return res.status(400).json({ msg: 'No hay cambios' });

            const cuenta = await db.cuentas.findByPk(pago.id_cuenta);
            const dia = cuenta && Number(cuenta.estado) === 0 ? diaCorteDeUtc(cuenta.fecha_cobro || cuenta.updatedAt) : null;
            const user = req.user.user;
            const result = await db.sequelize.transaction(async (t) => {
                await pago.update(despues, { transaction: t });
                await db.correcciones_forma_pago.create({
                    id_detalle_pago: pago.id, id_cuenta: pago.id_cuenta, antes: JSON.stringify(antes), despues: JSON.stringify(despues),
                    motivo, created_by: user, updated_by: user
                }, { transaction: t });
                const borrados = dia ? await Cierre.findAll({ where: { area: AREAS_HOSPITAL, fecha: dia }, transaction: t }) : [];
                if (borrados.length) await Cierre.destroy({ where: { id: borrados.map((c) => c.id) }, transaction: t });
                return { dia_corte: dia, cierres_eliminados: borrados.map((c) => c.fecha) };
            });
            res.json(result);
        } catch (error) {
            return error400(res, error);
        }
    },

    // GET ?area[&fecha] -> ultimos 60 cierres del area (o el del dia indicado).
    async list(req, res) {
        try {
            const { area, fecha } = req.query;
            if (!AREAS[area]) return res.status(400).json({ msg: 'Área inválida' });
            const cierres = await Cierre.findAll({ where: { area, ...(fecha ? { fecha } : {}) }, order: [['fecha', 'DESC']], limit: 60, raw: true });
            const notas = await Nota.findAll({ where: { area, fecha: cierres.map((c) => c.fecha) }, attributes: ['fecha'], raw: true });
            const conNota = new Set(notas.map((n) => n.fecha));
            res.send(cierres.map((c) => ({ ...c, tiene_nota: conNota.has(c.fecha) })));
        } catch (error) {
            return error400(res, error);
        }
    },

    // Notas del corte: una por area y dia. Tabla aparte del cierre porque este se elimina
    // al corregir un cobro, y porque se pueden escribir antes de cerrar la caja.
    // GET ?area&fecha -> { nota, updated_by, updatedAt } o null.
    async nota(req, res) {
        try {
            const { area, fecha } = req.query;
            if (!AREAS[area] || !FECHA.test(fecha || '')) return res.status(400).json({ msg: 'Datos del corte inválidos' });
            res.json(await Nota.findOne({ where: { area, fecha } }));
        } catch (error) {
            return error400(res, error);
        }
    },

    // PUT { area, fecha, nota }. Quien hace el corte; ya validado, solo quien valida. Vacia = se quita.
    async guardarNota(req, res) {
        try {
            const { area, fecha } = req.body;
            const nota = String(req.body.nota || '').trim();
            const cfg = AREAS[area];
            if (!cfg || !FECHA.test(fecha || '')) return res.status(400).json({ msg: 'Datos del corte inválidos' });
            if (nota.length > 10000) return res.status(400).json({ msg: 'Las notas no pueden pasar de 10,000 caracteres' });
            const rol = Number(req.user.id_tipo_usuario);
            if (!cfg.hacen.includes(rol)) return res.status(403).json({ msg: 'No tiene permiso para escribir notas en este corte' });
            const cierre = await Cierre.findOne({ where: { area, fecha } });
            if (cierre && cierre.validado_por && !cfg.validan.includes(rol)) {
                return res.status(403).json({ msg: 'El corte ya fue validado: solo Gerencia o Administración puede cambiar las notas' });
            }
            const user = req.user.user;
            if (!nota) {
                await Nota.destroy({ where: { area, fecha } });
                return res.json(null);
            }
            const [fila, nueva] = await Nota.findOrCreate({ where: { area, fecha }, defaults: { nota, created_by: user, updated_by: user } });
            if (!nueva) await fila.update({ nota, updated_by: user });
            res.json(fila);
        } catch (error) {
            return error400(res, error);
        }
    }
};
