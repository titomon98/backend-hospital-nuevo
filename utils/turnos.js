'use strict'
// Acceso por turnos (hora de Guatemala, GMT-6 sin horario de verano).
//  - Enfermeras auxiliares (10) y Medicos internos (11): turno 24x48. Entran a las 7:00 (desde 6:45 con tolerancia) del
//    dia de turno y salen a las 9:00 del dia siguiente; se repite cada 3 dias.
//    usuarios.turno_referencia = un dia (YYYY-MM-DD) en que su turno empezo. Sin referencia = sin restriccion.
//  - Enfermera profesional (9): lunes a viernes 7:00-16:00, sabado 7:00-13:00.
//  - Los demas tipos: sin restriccion.
const TURNO_24X48 = [10, 11];
const PROFESIONAL = 9;
const H = 3600e3;
const DIA = 24 * H;
const GT = 6 * H;
const TOLERANCIA = 15; // minutos antes de la entrada en que ya puede iniciar sesion
const ENTRADA = 7 * 60 - TOLERANCIA;

// null = sin restriccion; 0 = fuera de turno; si no, fin del turno en ms (epoch).
function finDeTurno(usuario, ahora = Date.now()) {
    const tipo = Number(usuario.id_tipo_usuario);
    const gt = ahora - GT;
    const dia = Math.floor(gt / DIA);
    const min = Math.floor((gt - dia * DIA) / 60000);
    const a = (horas, dias = 0) => (dia + dias) * DIA + horas * H + GT;

    if (TURNO_24X48.includes(tipo) && usuario.turno_referencia) {
        const d = diasDeCiclo(usuario.turno_referencia, dia);
        if (d === 0 && min >= ENTRADA) return a(9, 1);
        if (d === 1 && min < 9 * 60) return a(9);
        return 0;
    }
    if (tipo === PROFESIONAL) {
        const semana = new Date(gt).getUTCDay();
        const sale = semana >= 1 && semana <= 5 ? 16 : semana === 6 ? 13 : 0;
        return sale && min >= ENTRADA && min < sale * 60 ? a(sale) : 0;
    }
    return null;
}

// Dia del ciclo de 3 (0 = entra hoy, 1 = entro ayer, 2 = descansa).
function diasDeCiclo(referencia, dia) {
    const ref = Math.floor(Date.parse(String(referencia).slice(0, 10) + 'T00:00:00Z') / DIA);
    return (((dia - ref) % 3) + 3) % 3;
}

// Hoy en Guatemala como numero de dia y como 'YYYY-MM-DD' desplazado `dias`.
const hoyGT = (ahora = Date.now()) => Math.floor((ahora - GT) / DIA);
const fechaGT = (dias = 0, ahora = Date.now()) => new Date((hoyGT(ahora) + dias) * DIA).toISOString().slice(0, 10);

module.exports = { TURNO_24X48, finDeTurno, diasDeCiclo, hoyGT, fechaGT };

if (require.main === module) {
    const assert = require('assert');
    const t = (s) => Date.parse(s + '-06:00'); // hora GT
    const u = { id_tipo_usuario: 11, turno_referencia: '2026-12-04' };
    assert.strictEqual(finDeTurno(u, t('2026-12-04T06:44')), 0);
    assert.strictEqual(finDeTurno(u, t('2026-12-04T06:45')), t('2026-12-05T09:00')); // 15 min de tolerancia
    assert.strictEqual(finDeTurno(u, t('2026-12-04T07:00')), t('2026-12-05T09:00'));
    assert.strictEqual(finDeTurno(u, t('2026-12-05T08:59')), t('2026-12-05T09:00'));
    assert.strictEqual(finDeTurno(u, t('2026-12-05T09:00')), 0);
    assert.strictEqual(finDeTurno(u, t('2026-12-06T12:00')), 0);
    assert.strictEqual(finDeTurno(u, t('2026-12-07T07:30')), t('2026-12-08T09:00'));
    assert.strictEqual(finDeTurno(u, t('2026-12-01T08:00')), t('2026-12-02T09:00')); // ciclo hacia atras (entra el 1)
    assert.strictEqual(finDeTurno(u, t('2026-12-02T08:00')), t('2026-12-02T09:00'));
    assert.strictEqual(finDeTurno(u, t('2026-12-03T08:00')), 0);
    assert.strictEqual(finDeTurno({ id_tipo_usuario: 10 }, t('2026-12-06T03:00')), null);
    const p = { id_tipo_usuario: 9 };
    assert.strictEqual(finDeTurno(p, t('2026-12-04T06:44')), 0);
    assert.strictEqual(finDeTurno(p, t('2026-12-04T06:45')), t('2026-12-04T16:00'));
    assert.strictEqual(finDeTurno(p, t('2026-12-04T15:59')), t('2026-12-04T16:00')); // viernes
    assert.strictEqual(finDeTurno(p, t('2026-12-04T16:00')), 0);
    assert.strictEqual(finDeTurno(p, t('2026-12-05T12:00')), t('2026-12-05T13:00')); // sabado
    assert.strictEqual(finDeTurno(p, t('2026-12-05T13:00')), 0);
    assert.strictEqual(finDeTurno(p, t('2026-12-06T10:00')), 0); // domingo
    assert.strictEqual(finDeTurno({ id_tipo_usuario: 7 }, t('2026-12-06T03:00')), null);
    assert.strictEqual(diasDeCiclo('2026-12-03', hoyGT(t('2026-12-04T10:00'))), 1);
    assert.strictEqual(fechaGT(-1, t('2026-12-04T23:30')), '2026-12-03');
    console.log('turnos OK');
}
