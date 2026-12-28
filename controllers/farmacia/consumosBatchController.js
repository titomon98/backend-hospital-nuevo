'use strict'
const db = require("../../models");
const Cuenta = db.cuentas;
const MovMedicamento = db.detalle_consumo_medicamentos;
const MovQuirurgico = db.detalle_consumo_quirugicos;
const MovComun = db.detalle_consumo_comunes;
const Medicamento = db.medicamentos;
const Quirurgico = db.quirurgicos;
const Comun = db.comunes;
const { crearPedido } = require('../enfermeria/pedidosController');

const restarHoras = (fecha, horas) => {
    const nuevaFecha = new Date(fecha);
    nuevaFecha.setHours(nuevaFecha.getHours() - horas);
    return nuevaFecha;
};

const AREAS = {
    SALIDAQ: 'Quirofano',
    SALIDAH: 'Hospitalizacion',
    SALIDAI: 'Intensivo',
    SALIDAE: 'Emergencia',
};

module.exports = {
    // Guarda MUCHOS consumos (medicamentos/anestesicos, quirurgicos y comunes) en
    // UNA sola transaccion: inserta todos, descuenta existencias, actualiza el
    // total de la cuenta una sola vez y genera UN solo pedido de reposicion con
    // todas las lineas (en vez de N requests + N pedidos).
    async create(req, res) {
        const form = req.body.form || {};
        const { id_cuenta, movimiento, user, consumos } = form;

        if (!id_cuenta || !Array.isArray(consumos) || consumos.length === 0) {
            return res.status(400).json({ msg: 'Datos incompletos: se requiere id_cuenta y consumos' });
        }

        // tipo '4' = "Otros": cargo manual (detalle + monto) que se suma a material
        // quirurgico; fila sin id_quirurgico, cantidad 1, no toca inventario ni pedido.
        for (const c of consumos.filter(x => x.tipo === '4')) {
            c.descripcion = String(c.descripcion || '').trim().toUpperCase().slice(0, 200);
            c.precio_venta = Math.round(parseFloat(c.precio_venta) * 100) / 100;
            c.cantidad = 1;
            if (!c.descripcion) return res.status(400).json({ msg: 'Escriba el detalle de "Otros"' });
            if (!(c.precio_venta > 0)) return res.status(400).json({ msg: `Monto inválido para "${c.descripcion}"` });
        }

        const area = AREAS[movimiento] || '';
        // SALIDAQ = Quirofano; el resto descuenta de farmacia.
        const columnaExistencia = movimiento === 'SALIDAQ'
            ? 'existencia_actual_quirofano'
            : 'existencia_actual_farmacia';

        const t = await db.sequelize.transaction();
        try {
            const cuenta = await Cuenta.findOne({
                where: { id: id_cuenta, estado: 1 },
                transaction: t,
            });
            if (!cuenta) {
                await t.rollback();
                return res.status(400).json({ msg: 'No se encontró ninguna cuenta activa para este expediente' });
            }
            const numero = cuenta.numero;

            let sumaTotal = 0;
            let unidadesPedido = 0;
            const lineasPedido = [];

            // Descuenta existencia con piso en 0: nunca deja la existencia negativa
            // (antes un decrement crudo podía dejarla en -1 si el stock estaba desfasado).
            const descontar = async (Model, id, cant) => {
                const producto = await Model.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
                if (!producto) return;
                const queda = Math.max((producto[columnaExistencia] ?? 0) - (parseInt(cant) || 0), 0);
                await producto.update({ [columnaExistencia]: queda }, { transaction: t });
            };

            for (const c of consumos) {
                const cantidad = parseFloat(c.cantidad);
                const precio = parseFloat(c.precio_venta);
                const total = cantidad * precio;
                sumaTotal += total;

                const base = {
                    cantidad,
                    precio_venta: precio.toFixed(2),
                    total: total.toFixed(2),
                    estado: 1,
                    id_cuenta,
                    createdAt: restarHoras(new Date(), 6),
                    updatedAt: restarHoras(new Date(), 6),
                    created_by: user,
                };
                const noInventariado = c.inventariado === 'NO INVENTARIADO';

                if (c.tipo === '0' || c.tipo === '3') {
                    await MovMedicamento.create({
                        ...base,
                        id_medicamento: c.id,
                        descripcion: `Consumo de medicamentos por la cuenta ${numero} En el area de ${area}`,
                    }, { transaction: t });
                    await descontar(Medicamento, c.id, cantidad);
                    lineasPedido.push({ is_medicine: true, id_medicine: c.id, cantidad, nombre: c.nombre });
                    unidadesPedido += parseInt(cantidad);
                } else if (c.tipo === '1') {
                    await MovQuirurgico.create({
                        ...base,
                        id_quirurgico: c.id,
                        descripcion: `Consumo de insumos quirúrgicos por la cuenta ${numero} En el area de ${area}`,
                    }, { transaction: t });
                    // Los NO INVENTARIADOS no descuentan existencia ni generan pedido.
                    if (!noInventariado) {
                        await descontar(Quirurgico, c.id, cantidad);
                        lineasPedido.push({ is_quirurgico: true, id_quirurgico: c.id, cantidad, nombre: c.nombre });
                        unidadesPedido += parseInt(cantidad);
                    }
                } else if (c.tipo === '4') {
                    await MovQuirurgico.create({
                        ...base,
                        id_quirurgico: null,
                        descripcion: `${c.descripcion} En el area de ${area}`,
                    }, { transaction: t });
                } else if (c.tipo === '2') {
                    await MovComun.create({
                        ...base,
                        id_comun: c.id,
                        descripcion: `Consumo de insumo común por la cuenta ${numero} En el area de ${area}`,
                    }, { transaction: t });
                    if (!noInventariado) {
                        await descontar(Comun, c.id, cantidad);
                        lineasPedido.push({ is_comun: true, id_comun: c.id, cantidad, nombre: c.nombre });
                        unidadesPedido += parseInt(cantidad);
                    }
                }
            }

            await cuenta.update({ total: parseFloat(cuenta.total || 0) + sumaTotal }, { transaction: t });
            await t.commit();

            // Responder ya: los consumos quedaron guardados. El pedido de reposicion es
            // best-effort y se crea en segundo plano para no demorar el guardado (era la
            // causa de la lentitud); si falla no afecta los consumos.
            res.send({ ok: true, guardados: consumos.length });

            if (lineasPedido.length > 0) {
                const ahora = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Guatemala' }));
                const dosDigitos = (n) => String(n).padStart(2, '0');
                const areaCodigo = { SALIDAQ: 'QUIROFANO', SALIDAH: 'HOSPITALIZACION', SALIDAI: 'INTENSIVO', SALIDAE: 'EMERGENCIA' }[movimiento] || 'AUTOMATICO';
                const codigoPedido = areaCodigo + '-' +
                    dosDigitos(ahora.getDate()) + '-' + dosDigitos(ahora.getMonth() + 1) + '-' + ahora.getFullYear() + '-' +
                    dosDigitos(ahora.getHours()) + '-' + dosDigitos(ahora.getMinutes()) + '-' + dosDigitos(ahora.getSeconds());
                crearPedido({
                    codigoPedido,
                    fecha: ahora,
                    id_usuario: req.user ? req.user.user_id : null,
                    cantidadUnidades: unidadesPedido,
                    picked: movimiento === 'SALIDAQ' ? 1 : 0,
                    detalle: lineasPedido,
                }).catch(e => console.log('Error creando pedido automatico (batch):', e));
            }
            return;
        } catch (error) {
            await t.rollback();
            console.log(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error al guardar los consumos' });
        }
    },
};
