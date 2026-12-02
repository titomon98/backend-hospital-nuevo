'use strict';

// Corte de caja diario a las 3:00 PM (hora de Guatemala): el corte del dia D cubre
// de D-1 15:00 a D 14:59:59. Sumar 9 h lleva las 15:00 a las 00:00 del dia
// siguiente, asi DATE(...) devuelve el dia del corte al que pertenece el cobro.
const HORA_CIERRE = 15;

// Columna en UTC real (updatedAt, fecha_cobro): UTC -> GT (-06:00) + 9 h = +03:00.
const diaCorteUtc = (col) => `DATE(CONVERT_TZ(${col}, '+00:00', '+03:00'))`;

// Columna guardada en hora de Guatemala (lab_cuentas.fecha_corte).
const diaCorteGt = (col) => `DATE(DATE_ADD(${col}, INTERVAL 9 HOUR))`;

// Lo mismo en JS: dia de corte de una fecha en hora GT guardada sobre UTC / de una fecha UTC real.
const H = 3600 * 1000;
const diaCorteDeGt = (d) => new Date(new Date(d).getTime() + 9 * H).toISOString().slice(0, 10);
const diaCorteDeUtc = (d) => diaCorteDeGt(new Date(d).getTime() - 6 * H);

module.exports = { HORA_CIERRE, diaCorteUtc, diaCorteGt, diaCorteDeGt, diaCorteDeUtc };
