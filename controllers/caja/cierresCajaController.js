'use strict'
const bcrypt = require('bcryptjs');
const db = require('../../models');
const { cortesDelDia } = require('./cuentasController');
const { cortesLabDelDia } = require('../laboratorio/labDetalleCuentasController');
const { HORA_CIERRE } = require('../../utils/corteCaja');
const Cierre = db.cierres_caja;

const METODOS = ['efectivo', 'tarjeta', 'recargoTarjeta', 'deposito', 'cheque', 'seguro', 'transferencia'];

// Quien puede hacer el corte (caja, administracion, gerencia) y quien lo valida
// con su contraseña (gerencia o administracion), por area.
const AREAS = {
    hospital: { hacen: [1, 3, 7], validan: [1, 3], cortes: cortesDelDia, pagos: (c) => c.detalle_pago_cuentas },
    laboratorio: { hacen: [2, 4, 8], validan: [2, 4], cortes: cortesLabDelDia, pagos: (c) => c.detalle_pago }
};

const q2 = (n) => Math.round(n * 100) / 100;

// Dinero cobrado en el corte del dia, por metodo de pago (mismo calculo que el PDF).
async function totalesDelCorte(area, fecha) {
    const cuentas = await AREAS[area].cortes(fecha);
    const t = Object.fromEntries(METODOS.map((m) => [m, 0]));
    cuentas.forEach((c) => (AREAS[area].pagos(c) || []).forEach((p) => {
        METODOS.forEach((m) => { t[m] += parseFloat(p[m]) || 0; });
    }));
    METODOS.forEach((m) => { t[m] = q2(t[m]); });
    return { ...t, total: q2(METODOS.reduce((a, m) => a + t[m], 0)), cantidad_cuentas: cuentas.length };
}

// Fecha y hora actual de Guatemala (GMT-6, sin horario de verano) como 'YYYY-MM-DDTHH:mm'.
const ahoraGT = () => new Date(Date.now() - 6 * 3600 * 1000).toISOString().slice(0, 16);

module.exports = {
    totalesDelCorte,

    // POST { area, fecha, usuario_valida, password_valida, corregir }
    // Un cierre por dia y area. Ya cerrado, solo Gerencia/Administracion puede
    // corregirlo (corregir: true): se recalcula y se guarda el total anterior.
    async cerrar(req, res) {
        try {
            const { area, fecha, usuario_valida, password_valida, corregir } = req.body;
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
            if (!usuario_valida || !password_valida) {
                return res.status(400).json({ msg: 'Gerencia o Administración debe ingresar su usuario y contraseña' });
            }
            const validador = await db.usuarios.findOne({ where: { user: usuario_valida, estado: 1 } });
            if (!validador || !cfg.validan.includes(validador.id_tipo_usuario)
                || !(await bcrypt.compare(password_valida, validador.password))) {
                return res.status(401).json({ msg: 'Usuario o contraseña de Gerencia/Administración incorrectos' });
            }
            const previo = await Cierre.findOne({ where: { area, fecha } });
            if (previo) {
                if (!corregir || !cfg.validan.includes(Number(req.user.id_tipo_usuario))) {
                    return res.status(409).json({ msg: `La caja de ese día ya fue cerrada por ${previo.created_by}. Solo Gerencia o Administración puede corregirla.`, cierre: previo });
                }
                await previo.update({
                    ...(await totalesDelCorte(area, fecha)),
                    total_anterior: previo.total,
                    validado_por: validador.user,
                    corregido_por: req.user.user,
                    updated_by: req.user.user
                });
                return res.json(previo);
            }
            const cierre = await Cierre.create({
                area,
                fecha,
                ...(await totalesDelCorte(area, fecha)),
                validado_por: validador.user,
                created_by: req.user.user,
                updated_by: req.user.user
            });
            res.status(201).json(cierre);
        } catch (error) {
            console.log(error);
            // UNIQUE(area, fecha): dos cierres al mismo tiempo.
            if (error.name === 'SequelizeUniqueConstraintError') return res.status(409).json({ msg: 'La caja de ese día ya fue cerrada' });
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

    // GET ?area[&fecha] -> ultimos 60 cierres del area (o el del dia indicado).
    async list(req, res) {
        try {
            const { area, fecha } = req.query;
            if (!AREAS[area]) return res.status(400).json({ msg: 'Área inválida' });
            res.send(await Cierre.findAll({ where: { area, ...(fecha ? { fecha } : {}) }, order: [['fecha', 'DESC']], limit: 60 }));
        } catch (error) {
            console.log(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    }
};
