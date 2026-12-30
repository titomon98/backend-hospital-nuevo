'use strict';
const db = require('../models');

const TIPOS = {
    medicamento: { Producto: db.medicamentos, Movimiento: db.medicamentos_movimientos, nombre: 'medicamentos' },
    quirurgico: { Producto: db.quirurgicos, Movimiento: db.quirurgico_movimientos, nombre: 'material quirúrgico' },
    comun: { Producto: db.comunes, Movimiento: db.comun_movimientos, nombre: 'material común' },
    muestra: { Producto: db.muestras_medicas, Movimiento: db.muestras_movimientos, nombre: 'muestras médicas' },
};
// Error con mensaje para el usuario (se responde 400 con ese texto).
const aviso = (msg) => Object.assign(new Error(msg), { aviso: msg });

// Suma (ENTRADA) o resta (SALIDA) de la existencia GENERAL y deja el movimiento, dentro de la
// transaccion t. La existencia se lee de la BD con lock: antes se usaba la de la lista del
// navegador y dos ingresos seguidos del mismo producto se pisaban (el segundo se perdia).
async function moverExistencia({ tipo, id, cantidad, movimiento, descripcion, usuario, precio_costo, precio_venta }, t) {
    const { Producto, Movimiento } = TIPOS[tipo];
    const n = parseInt(cantidad);
    if (!(n > 0)) throw aviso('La cantidad debe ser mayor a 0');
    const producto = await Producto.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!producto) throw aviso('No se encontró el producto');
    const previa = parseInt(producto.existencia_actual) || 0;
    const nueva = movimiento === 'ENTRADA' ? previa + n : previa - n;
    if (nueva < 0) throw aviso(`No hay suficiente existencia de ${producto.nombre}: la general es ${previa}`);
    await producto.update({ existencia_actual: nueva }, { transaction: t });
    const fila = await Movimiento.create({
        cantidad: n, existencia_previa: previa, existencia_nueva: nueva, precio_costo, precio_venta,
        movimiento, [`id_${tipo}`]: id, descripcion, estado: 1, created_by: usuario, updated_by: usuario,
    }, { transaction: t });
    return { fila, msg: `${producto.nombre}: la existencia general pasó de ${previa} a ${nueva}` };
}

// Pantallas "Movimientos" (medicamentos, quirurgico, comun, muestras).
const crearMovimiento = (tipo) => async (req, res) => {
    const form = req.body.form || {};
    const id = form[tipo] && form[tipo].id;
    if (!id || !['ENTRADA', 'SALIDA'].includes(form.movimiento)) {
        return res.status(400).json({ msg: 'Seleccione el producto y el tipo de movimiento' });
    }
    const usuario = req.user?.user ?? req.body.user;
    try {
        const { fila, msg } = await db.sequelize.transaction((t) => moverExistencia({
            ...form, tipo, id, usuario,
            descripcion: `${form.movimiento === 'ENTRADA' ? 'Ingreso' : 'Retiro'} de ${TIPOS[tipo].nombre} realizado a través de menú de movimientos por ${usuario}`,
        }, t));
        return res.send({ ...fila.toJSON(), msg });
    } catch (error) {
        if (!error.aviso) console.log(error);
        return res.status(400).json({ msg: error.aviso || 'Ha ocurrido un error, por favor intente más tarde' });
    }
};

module.exports = { crearMovimiento, moverExistencia, aviso };
