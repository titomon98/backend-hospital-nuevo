const db = require('../models');
const { Op, fn, col, cast } = db.Sequelize;

// Tres correlativos: hospital AAAA-0001, emergencias EM-0001 y externos de laboratorio LAB-0001.
// Se asigna al ingresar y no cambia: el de emergencia conserva su EM aunque luego se hospitalice.
// El mayor se lee con bloqueo hasta guardar el nuevo, asi no se repiten. Con ingresos simultaneos
// MySQL aborta uno (deadlock): se reintenta. Llamar FUERA de una transaccion.
const asignar = async (id, prefijo, patron) => {
    for (let intento = 1; ; intento++) {
        try {
            return await db.sequelize.transaction(async (transaction) => {
                const { mayor } = await db.expedientes.findOne({
                    attributes: [[fn('MAX', cast(fn('SUBSTRING_INDEX', col('expediente'), '-', -1), 'UNSIGNED')), 'mayor']],
                    where: { expediente: { [Op.regexp]: patron } },
                    raw: true, transaction, lock: transaction.LOCK.UPDATE
                });
                const numero = String((Number(mayor) || 0) + 1).padStart(4, '0');
                await db.expedientes.update({ expediente: prefijo + numero }, { where: { id }, transaction });
            });
        } catch (error) {
            if (error.original?.code !== 'ER_LOCK_DEADLOCK' || intento >= 20) throw error;
            await new Promise(r => setTimeout(r, Math.random() * 50));
        }
    }
};

// El del hospital vuelve a 0001 cada anio. Anio de Guatemala, sin depender de
// la zona del servidor ni de las 6 horas que restan los controllers.
const numeroHospital = (id) => {
    const anio = new Date().toLocaleString('en-US', { timeZone: 'America/Guatemala', year: 'numeric' });
    return asignar(id, `${anio}-`, `^${anio}-[0-9]+$`);
};
// estado 5 = entra por Emergencia
const numeroIngreso = (id, estado) => estado === 5 ? asignar(id, 'EM-', '^EM-[0-9]+$') : numeroHospital(id);
const numeroLaboratorio = (id) => asignar(id, 'LAB-', '^LAB-[0-9]+$');

module.exports = { numeroHospital, numeroIngreso, numeroLaboratorio };
