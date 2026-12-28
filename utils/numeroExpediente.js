const db = require('../models');
const { Op, fn, col, cast } = db.Sequelize;

// Dos correlativos: hospital AAAA-0001 y externos de laboratorio LAB-0001. Antes el numero era el
// id de la tabla, y cada externo de laboratorio se llevaba un numero del hospital.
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

const numeroHospital = (id, anio) => asignar(id, `${anio}-`, '^[0-9]{4}-[0-9]+$');
const numeroLaboratorio = (id) => asignar(id, 'LAB-', '^LAB-[0-9]+$');

module.exports = { numeroHospital, numeroLaboratorio };
