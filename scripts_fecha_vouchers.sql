-- Fecha de pago de vouchers ya emitidos = dia del corte en que se cobro la cuenta de sus
-- honorarios (el mas reciente si son de varios dias). Mismo criterio que voucher create.
-- 1) Vista previa: TODOS los vouchers cuya fecha no coincide (no cambia nada).
DROP TEMPORARY TABLE IF EXISTS _vf;
CREATE TEMPORARY TABLE _vf AS
SELECT v.id, v.nombre_medico, v.cantidad_pagada, v.fecha_creacion AS fecha_actual,
       MAX(DATE(CONVERT_TZ(COALESCE(c.fecha_cobro, c.updatedAt), '+00:00', '+03:00'))) AS fecha_cobro
FROM voucher_honorarios v
JOIN detalle_honorarios h ON h.id_voucher = v.id
JOIN cuentas c ON c.id = h.id_cuenta AND c.estado = 0
GROUP BY v.id, v.nombre_medico, v.cantidad_pagada, v.fecha_creacion;
SELECT * FROM _vf WHERE DATE(fecha_actual) <> fecha_cobro ORDER BY id;
-- 2) Corrige solo los vouchers de esta lista (agregar ids si la vista previa muestra otros).
UPDATE voucher_honorarios v JOIN _vf ON _vf.id = v.id
SET v.fecha_creacion = _vf.fecha_cobro
WHERE v.id IN (9, 10, 11) AND DATE(v.fecha_creacion) <> _vf.fecha_cobro;
SELECT id, nombre_medico, cantidad_pagada, fecha_creacion FROM voucher_honorarios WHERE id IN (9, 10, 11);
