'use strict';
// Laboratorios externos: el honorario al laboratorio (medico de especialidad Laboratorio,
// Laboratorio de referencia o Banco de Sangre) se registra completo en honorarios; ademas se cobra su % (comision del
// tipo de examen con el mismo nombre, p. ej. LABORATORIO LOS PINOS = 20) como un examen
// real en la cuenta de laboratorio del paciente: "Porcentaje - Laboratorio Los Pinos".
// El examen guarda en `nota` el honorario de origen ("honorario:<id>").
const db = require('../models');

// Por texto, no por lista: ya existen 'Laboratorio', 'Banco de Sangre' y 'LABORATORIO DE REFERENCIA'.
const ES_LABORATORIO = /laboratorio|banco de sangre/i;
// Gerencia: 20% para todos (28/12/2026), aunque el laboratorio no tenga % en tipo_examenes.
// El Biomedico es el laboratorio propio del hospital: no lleva.
const PCT_DEFECTO = 20;
const ES_PROPIO = /biom[eé]dico/i;
const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const notaDe = (idHonorario) => `honorario:${idHonorario}`;

// "LABORATORIO LOS PINOS" / "Laboratorio Los Pinos" / "Lab. Hospital Privado" -> "LOS PINOS" / "PRIVADO"
const clave = (n) => String(n || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\bLABORATORIO\b|\bLAB\b\.?|\bHOSPITAL\b/g, '').replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

// { nombre, pct } si el medico es un laboratorio externo; si no, null. El % de tipo_examenes
// (mismo nombre) manda sobre el 20% general.
async function porcentajeDe(idMedico, t) {
    const medico = await db.medicos.findByPk(idMedico, {
        attributes: ['nombre'], include: [{ model: db.especialidades, attributes: ['nombre'] }], transaction: t,
    });
    if (!medico || !medico.especialidade || !ES_LABORATORIO.test(medico.especialidade.nombre) || ES_PROPIO.test(medico.nombre)) return null;
    const tipos = await db.tipo_examenes.findAll({ attributes: ['nombre', 'comision'], transaction: t });
    const tipo = tipos.find((x) => parseFloat(x.comision) > 0 && clave(x.nombre) === clave(medico.nombre));
    return { nombre: medico.nombre, pct: tipo ? parseFloat(tipo.comision) : PCT_DEFECTO };
}

// Agrega el % del honorario como examen en la cuenta de laboratorio abierta del paciente
// (o una nueva, igual que al ingresar examenes). Devuelve el examen o null si no aplica.
async function agregarPorcentaje(honorario, idExpediente, usuario, t) {
    const lab = await porcentajeDe(honorario.id_medico, t);
    const monto = lab ? r2((parseFloat(honorario.total) || 0) * lab.pct / 100) : 0;
    if (!lab || monto <= 0) return null;

    // Un examen de catalogo por laboratorio, inactivo para que no se ofrezca al ingresar examenes.
    const nombre = `Porcentaje - ${lab.nombre}`;
    const [catalogo] = await db.examenes_almacenados.findOrCreate({
        where: { nombre },
        defaults: { nombre, precio_normal: 0, precio_sobrecargo: 0, precio_costo: 0, tipo_examen: 'LABORATORIO EXTERNO', estado: 0, created_by: usuario },
        transaction: t,
    });
    const exp = await db.expedientes.findByPk(idExpediente, { attributes: ['nombres', 'apellidos', 'nacimiento', 'cui'], transaction: t });
    const nac = exp && exp.nacimiento ? new Date(exp.nacimiento) : null;
    const edad = nac && nac.getFullYear() > 1900 ? Math.max(0, Math.floor((Date.now() - nac) / (365.25 * 24 * 3600 * 1000))) : 0;

    const abierta = await db.lab_cuentas.findOne({
        where: { id_expediente: idExpediente, estado: 1, total_pagado: 0, solicitud_descuento: 3 },
        order: [['id', 'DESC']], transaction: t, lock: t.LOCK.UPDATE,
    });
    let cuenta = abierta;
    if (abierta) {
        await abierta.update({
            total: r2((parseFloat(abierta.total) || 0) + monto),
            pendiente_de_pago: r2((parseFloat(abierta.pendiente_de_pago) || 0) + monto),
            updated_by: usuario,
        }, { transaction: t });
    } else {
        cuenta = await db.lab_cuentas.create({
            numero: 1, total: monto, estado: 1, total_pagado: 0, pendiente_de_pago: monto, id_expediente: idExpediente,
            fecha_corte: null, descuento: 0, solicitud_descuento: 3, subtotal: 0, created_by: usuario, updated_by: usuario,
        }, { transaction: t });
        await cuenta.update({ numero: cuenta.id }, { transaction: t });
    }
    return db.examenes_realizados.create({
        expediente: exp ? `${exp.nombres || ''} ${exp.apellidos || ''}`.trim() : '',
        edad, cui: exp ? exp.cui : null,
        comision: lab.nombre, referido: lab.nombre,
        total: monto, pagado: 0, por_pagar: monto, comision_porcentaje: lab.pct,
        externo: true, // no lleva resultados en el sistema
        id_examenes_almacenados: catalogo.id, estado: 1, nota: notaDe(honorario.id),
        id_cuenta: cuenta.id, id_lab_cuentas: cuenta.id, created_by: usuario, updated_by: usuario,
    }, { transaction: t });
}

// Al anular el honorario se quita su % (si aun no se cobro en laboratorio), igual que
// eliminar un examen: se resta de la cuenta y, sin examenes, la cuenta se borra.
async function quitarPorcentaje(idHonorario, usuario, t) {
    const examen = await db.examenes_realizados.findOne({ where: { nota: notaDe(idHonorario) }, transaction: t });
    if (!examen) return;
    const cuenta = await db.lab_cuentas.findByPk(examen.id_lab_cuentas, { transaction: t, lock: t.LOCK.UPDATE });
    if (parseFloat(examen.pagado) !== 0 || !cuenta || Number(cuenta.estado) !== 1) return; // ya cobrado: se queda
    await examen.destroy({ transaction: t });
    const restantes = await db.examenes_realizados.count({ where: { id_lab_cuentas: cuenta.id }, transaction: t });
    if (restantes === 0) return cuenta.destroy({ transaction: t });
    if (Number(examen.estado) === 4) return; // anulado: ya se desconto
    const precio = parseFloat(examen.total) || 0;
    await cuenta.update({
        total: r2(Math.max(0, (parseFloat(cuenta.total) || 0) - precio)),
        pendiente_de_pago: r2(Math.max(0, (parseFloat(cuenta.pendiente_de_pago) || 0) - precio)),
        updated_by: usuario,
    }, { transaction: t });
}

// Al cambiar el total del honorario, el % se vuelve a calcular; si laboratorio ya lo cobro, se queda.
async function recalcularPorcentaje(honorario, idExpediente, usuario, t) {
    await quitarPorcentaje(honorario.id, usuario, t);
    const cobrado = await db.examenes_realizados.count({ where: { nota: notaDe(honorario.id) }, transaction: t });
    return cobrado ? null : agregarPorcentaje(honorario, idExpediente, usuario, t);
}

module.exports = { agregarPorcentaje, recalcularPorcentaje, quitarPorcentaje, porcentajeDe, clave };
