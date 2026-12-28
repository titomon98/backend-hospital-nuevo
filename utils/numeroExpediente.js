const db = require('../models');

// Dos correlativos: hospital AAAA-0001 y externos de laboratorio LAB-0001. Antes el numero era el
// id de la tabla, y cada externo de laboratorio se llevaba un numero del hospital.
// Una sola sentencia lee el mayor y lo asigna, asi no se repiten. Con ingresos simultaneos MySQL
// aborta uno (deadlock): se reintenta. Llamar FUERA de una transaccion (el deadlock la anularia).
const asignar = async (id, prefijo, patron) => {
    for (let intento = 1; ; intento++) {
        try {
            return await db.sequelize.query(
                `UPDATE expedientes SET expediente = (
                    SELECT CONCAT(:prefijo, LPAD(x.n, GREATEST(4, LENGTH(x.n)), '0')) FROM (
                        SELECT COALESCE(MAX(CAST(SUBSTRING_INDEX(expediente, '-', -1) AS UNSIGNED)), 0) + 1 AS n
                        FROM expedientes WHERE expediente REGEXP :patron
                    ) x
                ) WHERE id = :id`,
                { replacements: { id, prefijo, patron } }
            );
        } catch (error) {
            if (error.original?.code !== 'ER_LOCK_DEADLOCK' || intento >= 20) throw error;
            await new Promise(r => setTimeout(r, Math.random() * 50));
        }
    }
};

const numeroHospital = (id, anio) => asignar(id, `${anio}-`, '^[0-9]{4}-[0-9]+$');
const numeroLaboratorio = (id) => asignar(id, 'LAB-', '^LAB-[0-9]+$');

module.exports = { numeroHospital, numeroLaboratorio };
