'use strict';
const { Op } = require('sequelize');

// Corte de caja diario a las 3:00 PM (hora de Guatemala): el corte del dia D cubre
// de D-1 15:00 a D 14:59:59.
const HORA_CIERRE = 15;

const H = 3600 * 1000;

// Condicion `where` con el rango del corte de `fecha` (YYYY-MM-DD).
// Columna guardada en hora de Guatemala (lab_cuentas.fecha_corte).
const rangoCorteGt = (fecha) => {
    const fin = new Date(`${fecha}T${HORA_CIERRE}:00:00Z`).getTime();
    return { [Op.gte]: new Date(fin - 24 * H), [Op.lt]: new Date(fin) };
};
// Columna en UTC real (updatedAt, fecha_cobro): GT + 6 h.
const rangoCorteUtc = (fecha) => {
    const fin = new Date(`${fecha}T${HORA_CIERRE}:00:00Z`).getTime() + 6 * H;
    return { [Op.gte]: new Date(fin - 24 * H), [Op.lt]: new Date(fin) };
};

// Dia de corte de una fecha en hora GT guardada sobre UTC / de una fecha UTC real.
const diaCorteDeGt = (d) => new Date(new Date(d).getTime() + 9 * H).toISOString().slice(0, 10);
const diaCorteDeUtc = (d) => diaCorteDeGt(new Date(d).getTime() - 6 * H);

module.exports = { HORA_CIERRE, rangoCorteUtc, rangoCorteGt, diaCorteDeGt, diaCorteDeUtc };
