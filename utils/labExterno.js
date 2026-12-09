'use strict';
// Laboratorios externos: honorarios a medicos de especialidad Laboratorio o Banco de Sangre
// (el % que se le paga al otro laboratorio). Internamente siguen siendo honorarios (caja,
// corte y voucher igual); al leerlos se marcan para que las cuentas los muestren como
// laboratorio: lab_externo, lab_nombre, lab_porcentaje, lab_etiqueta ("20% - Laboratorio X").
const ESPECIALIDADES = ['Laboratorio', 'Banco de Sangre'];
const VIGENCIA_MS = 60 * 1000; // ponytail: cache de 1 min; un laboratorio nuevo tarda eso en reconocerse

let cache = { hasta: 0, porMedico: new Map() };

// "LABORATORIO LOS PINOS" / "Laboratorio Los Pinos" / "Lab. Hospital Privado" -> "LOS PINOS" / "HOSPITAL PRIVADO"
const clave = (n) => String(n || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\bLABORATORIO\b|\bLAB\b\.?/g, '').replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

async function labsPorMedico(models) {
    if (Date.now() < cache.hasta) return cache.porMedico;
    const esp = await models.especialidades.findAll({ where: { nombre: ESPECIALIDADES }, attributes: ['id'], raw: true });
    const [medicos, tipos] = await Promise.all([
        esp.length ? models.medicos.findAll({ where: { id_especialidad: esp.map(e => e.id) }, attributes: ['id', 'nombre'], raw: true }) : [],
        models.tipo_examenes.findAll({ attributes: ['nombre', 'comision'], raw: true }),
    ]);
    const pct = new Map(tipos.filter(t => parseFloat(t.comision) > 0).map(t => [clave(t.nombre), parseFloat(t.comision)]));
    const porMedico = new Map(medicos.map(m => {
        const p = pct.get(clave(m.nombre)) || null;
        return [m.id, { lab_nombre: m.nombre, lab_porcentaje: p, lab_etiqueta: p ? `${p}% - ${m.nombre}` : m.nombre }];
    }));
    cache = { hasta: Date.now() + VIGENCIA_MS, porMedico };
    return porMedico;
}

// Hook afterFind de detalle_honorarios: instancias o filas raw, una o varias.
async function marcar(models, resultado) {
    const filas = [].concat(resultado || []).filter(Boolean);
    if (!filas.length) return;
    const porMedico = await labsPorMedico(models);
    for (const h of filas) {
        const idMedico = h.id_medico ?? (h.dataValues && h.dataValues.id_medico);
        const lab = idMedico ? porMedico.get(Number(idMedico)) : null;
        const datos = lab ? { lab_externo: true, ...lab } : { lab_externo: false };
        if (h.dataValues) Object.assign(h.dataValues, datos); else Object.assign(h, datos);
    }
}

module.exports = { marcar, clave };
