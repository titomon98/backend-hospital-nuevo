-- Eliminar un expediente con TODOS sus datos y reusar su numero.
-- El numero sale del id: 2026-0019 = id 19. Para que el siguiente vuelva a ser 2026-0019,
-- este debe ser el ULTIMO expediente creado (paso 1 lo verifica).
-- Correr en orden. Cambiar el numero solo en la primera linea de cada paso.

-- ============ PASO 1: DIAGNOSTICO (no cambia nada; pegar el resultado) ============
SET @num = '2026-0019';
SET @exp = (SELECT id FROM expedientes WHERE expediente = @num);
SELECT id, expediente, nombres, apellidos, estado, createdAt,
       (SELECT COUNT(*) FROM expedientes WHERE id > @exp) AS expedientes_despues
  FROM expedientes WHERE id = @exp;
SELECT 'cuentas' t, COUNT(*) n FROM cuentas WHERE id_expediente = @exp
UNION ALL SELECT 'pagos hospital', COUNT(*) FROM detalle_pago_cuentas WHERE id_cuenta IN (SELECT id FROM cuentas WHERE id_expediente = @exp)
UNION ALL SELECT 'honorarios pagados en voucher', COUNT(*) FROM detalle_honorarios WHERE estado = 0 AND id_cuenta IN (SELECT id FROM cuentas WHERE id_expediente = @exp)
UNION ALL SELECT 'consumos medicamentos activos', COUNT(*) FROM detalle_consumo_medicamentos WHERE estado = 1 AND id_cuenta IN (SELECT id FROM cuentas WHERE id_expediente = @exp)
UNION ALL SELECT 'consumos quirurgicos activos', COUNT(*) FROM detalle_consumo_quirugicos WHERE estado = 1 AND id_cuenta IN (SELECT id FROM cuentas WHERE id_expediente = @exp)
UNION ALL SELECT 'consumos comunes activos', COUNT(*) FROM detalle_consumo_comunes WHERE estado = 1 AND id_cuenta IN (SELECT id FROM cuentas WHERE id_expediente = @exp)
UNION ALL SELECT 'cuentas laboratorio', COUNT(*) FROM lab_cuentas WHERE id_expediente = @exp
UNION ALL SELECT 'pagos laboratorio', COUNT(*) FROM lab_detalle_pago_cuentas WHERE id_lab_cuenta IN (SELECT id FROM lab_cuentas WHERE id_expediente = @exp)
UNION ALL SELECT 'facturas', COUNT(*) FROM facturas WHERE id_usuario = @exp OR id_cuenta_hospital IN (SELECT id FROM cuentas WHERE id_expediente = @exp) OR id_cuenta_laboratorio IN (SELECT id FROM lab_cuentas WHERE id_expediente = @exp)
UNION ALL SELECT 'seguros', COUNT(*) FROM seguros WHERE id_expediente = @exp
UNION ALL SELECT 'venta libre', COUNT(*) FROM venta_libre_cuentas WHERE id_expediente = @exp;

-- ============ PASO 2: ELIMINAR (todo o nada) ============
SET @num = '2026-0019';
SET @exp = (SELECT id FROM expedientes WHERE expediente = @num);
START TRANSACTION;
DROP TEMPORARY TABLE IF EXISTS _c; CREATE TEMPORARY TABLE _c AS SELECT id FROM cuentas WHERE id_expediente = @exp;
DROP TEMPORARY TABLE IF EXISTS _l; CREATE TEMPORARY TABLE _l AS SELECT id FROM lab_cuentas WHERE id_expediente = @exp;
DROP TEMPORARY TABLE IF EXISTS _e; CREATE TEMPORARY TABLE _e AS SELECT id FROM examenes_realizados WHERE id_lab_cuentas IN (SELECT id FROM _l); -- id_cuenta aqui es la cuenta de LABORATORIO, no la de hospital

-- Auditoria
INSERT INTO logs_eliminacion_pacientes (id_expediente, id_cuenta, numero_expediente, nombre_paciente, area, motivo, total_cuenta, tenia_consumos, created_by, createdAt, updatedAt)
SELECT e.id, c.id, e.expediente, CONCAT(e.nombres, ' ', e.apellidos), 'Eliminación completa', 'Expediente eliminado para reusar su número', c.total,
       IF(EXISTS(SELECT 1 FROM detalle_consumo_medicamentos WHERE id_cuenta = c.id) OR EXISTS(SELECT 1 FROM detalle_consumo_quirugicos WHERE id_cuenta = c.id) OR EXISTS(SELECT 1 FROM detalle_consumo_comunes WHERE id_cuenta = c.id), 1, 0),
       'gerencia-sql', NOW(), NOW()
  FROM expedientes e LEFT JOIN cuentas c ON c.id_expediente = e.id WHERE e.id = @exp;

-- Reponer inventario de consumos activos (misma regla que el sistema)
UPDATE medicamentos m JOIN (
  SELECT id_medicamento, SUM(IF(descripcion LIKE '%Quirofano%', cantidad, 0)) q, SUM(IF(descripcion LIKE '%Quirofano%', 0, cantidad)) f
    FROM detalle_consumo_medicamentos WHERE estado = 1 AND id_medicamento IS NOT NULL AND id_cuenta IN (SELECT id FROM _c) GROUP BY id_medicamento
) x ON x.id_medicamento = m.id
SET m.existencia_actual_quirofano = m.existencia_actual_quirofano + x.q, m.existencia_actual_farmacia = m.existencia_actual_farmacia + x.f;
UPDATE quirurgicos p JOIN (
  SELECT id_quirurgico, SUM(IF(descripcion LIKE '%Quirofano%', cantidad, 0)) q, SUM(IF(descripcion LIKE '%Quirofano%', 0, cantidad)) f
    FROM detalle_consumo_quirugicos WHERE estado = 1 AND id_quirurgico IS NOT NULL AND id_cuenta IN (SELECT id FROM _c) GROUP BY id_quirurgico
) x ON x.id_quirurgico = p.id
SET p.existencia_actual_quirofano = p.existencia_actual_quirofano + x.q, p.existencia_actual_farmacia = p.existencia_actual_farmacia + x.f
WHERE COALESCE(p.inventariado, '') <> 'NO INVENTARIADO';
UPDATE comunes p JOIN (
  SELECT id_comun, SUM(IF(descripcion LIKE '%Quirofano%', cantidad, 0)) q, SUM(IF(descripcion LIKE '%Quirofano%', 0, cantidad)) f
    FROM detalle_consumo_comunes WHERE estado = 1 AND id_comun IS NOT NULL AND id_cuenta IN (SELECT id FROM _c) GROUP BY id_comun
) x ON x.id_comun = p.id
SET p.existencia_actual_quirofano = p.existencia_actual_quirofano + x.q, p.existencia_actual_farmacia = p.existencia_actual_farmacia + x.f
WHERE COALESCE(p.inventariado, '') <> 'NO INVENTARIADO';

-- Laboratorio
DELETE FROM detalle_examen_realizados WHERE id_examen_realizado IN (SELECT id FROM _e);
DELETE FROM examenes_realizados WHERE id IN (SELECT id FROM _e);
DELETE FROM lab_detalle_pago_cuentas WHERE id_lab_cuenta IN (SELECT id FROM _l);
DELETE FROM lab_detalle_cuentas WHERE id_lab_cuenta IN (SELECT id FROM _l);

-- Facturas y seguros
DELETE FROM facturas WHERE id_usuario = @exp OR id_cuenta_hospital IN (SELECT id FROM _c) OR id_cuenta_laboratorio IN (SELECT id FROM _l);
DELETE FROM pago_seguros WHERE id_seguro IN (SELECT id FROM seguros WHERE id_expediente = @exp)
   OR id_detalle_pago_cuenta IN (SELECT id FROM detalle_pago_cuentas WHERE id_cuenta IN (SELECT id FROM _c));
DELETE FROM seguros WHERE id_expediente = @exp;

-- Cuenta del hospital
DELETE FROM detalle_pago_cuentas WHERE id_cuenta IN (SELECT id FROM _c);
DELETE FROM detalle_habitaciones WHERE id_cuenta IN (SELECT id FROM _c);
DELETE FROM consumos WHERE id_cuenta IN (SELECT id FROM _c);
DELETE FROM detalle_cuentas WHERE id_cuenta IN (SELECT id FROM _c);
DELETE FROM detalle_consumo_medicamentos WHERE id_cuenta IN (SELECT id FROM _c);
DELETE FROM detalle_consumo_quirugicos WHERE id_cuenta IN (SELECT id FROM _c);
DELETE FROM detalle_consumo_comunes WHERE id_cuenta IN (SELECT id FROM _c);
DELETE FROM detalle_honorarios WHERE id_cuenta IN (SELECT id FROM _c);
DELETE FROM revision_consumos WHERE id_cuenta IN (SELECT id FROM _c);
DELETE FROM servicio_sala_operaciones WHERE id_cuenta IN (SELECT id FROM _c);
DELETE FROM logs_ajuste_sala_operaciones WHERE id_expediente = @exp OR id_cuenta IN (SELECT id FROM _c);

-- Expediente
DELETE FROM evoluciones WHERE id_expediente = @exp;
DELETE FROM notas WHERE id_expediente = @exp;
DELETE FROM ordenes WHERE id_expediente = @exp;
DELETE FROM recetas WHERE id_expediente = @exp;
DELETE FROM log_traslados WHERE id_expediente = @exp;
UPDATE venta_libre_cuentas SET id_expediente = NULL WHERE id_expediente = @exp; -- la venta se conserva
UPDATE habitaciones SET estado = 1, ocupante = NULL WHERE ocupante = @exp;
UPDATE habitaciones SET ocupante_previo = NULL WHERE ocupante_previo = @exp;
DELETE FROM cuentas WHERE id IN (SELECT id FROM _c);
DELETE FROM lab_cuentas WHERE id IN (SELECT id FROM _l);
DELETE FROM expedientes WHERE id = @exp;

SELECT COUNT(*) AS debe_ser_0 FROM expedientes WHERE expediente = @num;
COMMIT;

-- ============ PASO 3: CONTADOR (solo si en el paso 1 expedientes_despues = 0) ============
-- El siguiente expediente toma el id 19 -> 2026-0019.
ALTER TABLE expedientes AUTO_INCREMENT = 19;
SELECT AUTO_INCREMENT FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'expedientes';
