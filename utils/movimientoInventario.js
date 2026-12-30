'use strict';
const db = require('../models');

// Ingreso o salida desde "Movimientos" (medicamentos, quirurgico, comun, muestras): suma o resta
// de la existencia GENERAL y deja el movimiento, en una sola transaccion. La existencia se lee de
// la BD con lock: antes se usaba la de la lista del navegador y dos ingresos seguidos del mismo
// producto se pisaban (el segundo se perdia).
// campo = nombre del producto en el formulario (medicamento | quirurgico | comun | muestra); FK id_<campo>.
const crearMovimiento = ({ Producto, Movimiento, campo, nombre }) => async (req, res) => {
    const form = req.body.form || {};
    const cantidad = parseInt(form.cantidad);
    const id = form[campo] && form[campo].id;
    if (!id || !(cantidad > 0) || !['ENTRADA', 'SALIDA'].includes(form.movimiento)) {
        return res.status(400).json({ msg: 'Seleccione el producto, el tipo de movimiento y una cantidad mayor a 0' });
    }
    const usuario = req.user?.user ?? req.body.user;
    const entrada = form.movimiento === 'ENTRADA';
    const t = await db.sequelize.transaction();
    try {
        const producto = await Producto.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
        if (!producto) {
            await t.rollback();
            return res.status(404).json({ msg: 'No se encontró el producto' });
        }
        const previa = parseInt(producto.existencia_actual) || 0;
        const nueva = entrada ? previa + cantidad : previa - cantidad;
        if (nueva < 0) {
            await t.rollback();
            return res.status(400).json({ msg: `No hay suficiente existencia: la general es ${previa}` });
        }
        await producto.update({ existencia_actual: nueva }, { transaction: t });
        const movimiento = await Movimiento.create({
            cantidad,
            existencia_previa: previa,
            existencia_nueva: nueva,
            precio_costo: form.precio_costo,
            precio_venta: form.precio_venta,
            movimiento: form.movimiento,
            [`id_${campo}`]: id,
            descripcion: `${entrada ? 'Ingreso' : 'Retiro'} de ${nombre} realizado a través de menú de movimientos por ${usuario}`,
            estado: 1,
            created_by: usuario,
            updated_by: usuario,
        }, { transaction: t });
        await t.commit();
        return res.send({ ...movimiento.toJSON(), msg: `${producto.nombre}: la existencia general pasó de ${previa} a ${nueva}` });
    } catch (error) {
        await t.rollback();
        console.log(error);
        return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
    }
};

module.exports = { crearMovimiento };
