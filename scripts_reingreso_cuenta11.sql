-- Reingreso de consumos de la cuenta 11 (Emergencia) perdidos por el bloqueo del 2026-12-04 (rminera).
-- Hace lo mismo que el guardado de consumos (consumosBatchController): inserta, descuenta farmacia y suma al total.
-- No genera el pedido de reposicion. Si la cuenta 11 ya no esta activa no hace nada (todo queda en 0).
START TRANSACTION;
SET @ok = (SELECT COUNT(*) FROM cuentas WHERE id = 11 AND estado = 1);
SET @num = (SELECT numero FROM cuentas WHERE id = 11);
SET @ahora = UTC_TIMESTAMP() - INTERVAL 6 HOUR;

-- Angiocath 24 (quirurgico 31) x1 a Q15
INSERT INTO detalle_consumo_quirugicos (id_quirurgico, descripcion, cantidad, precio_venta, total, id_cuenta, estado, createdAt, updatedAt, created_by)
SELECT 31, CONCAT('Consumo de insumos quirúrgicos por la cuenta ', @num, ' En el area de Emergencia'), 1, 15.00, 15.00, 11, 1, @ahora, @ahora, 'rminera' FROM DUAL WHERE @ok = 1;
UPDATE quirurgicos SET existencia_actual_farmacia = GREATEST(existencia_actual_farmacia - 1, 0)
 WHERE id = 31 AND @ok = 1 AND COALESCE(inventariado, '') <> 'NO INVENTARIADO';

-- Salino 100 ml (medicamento 329) x1 a Q14
INSERT INTO detalle_consumo_medicamentos (id_medicamento, descripcion, cantidad, precio_venta, total, id_cuenta, estado, createdAt, updatedAt, created_by)
SELECT 329, CONCAT('Consumo de medicamentos por la cuenta ', @num, ' En el area de Emergencia'), 1, 14.00, 14.00, 11, 1, @ahora, @ahora, 'rminera' FROM DUAL WHERE @ok = 1;
UPDATE medicamentos SET existencia_actual_farmacia = GREATEST(existencia_actual_farmacia - 1, 0) WHERE id = 329 AND @ok = 1;

UPDATE cuentas SET total = COALESCE(total, 0) + 29.00 WHERE id = 11 AND @ok = 1;
COMMIT;

SELECT @ok AS cuenta_activa, (SELECT total FROM cuentas WHERE id = 11) AS total_cuenta_11;
