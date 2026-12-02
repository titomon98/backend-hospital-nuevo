-- Una sola habitacion abierta por cuenta.
-- Correr en orden. El paso 3 falla si queda alguna cuenta duplicada (no daña nada).

-- 1) Diagnostico: cuentas con mas de una habitacion abierta.
SELECT d.id_cuenta, e.expediente, c.estado AS estado_cuenta,
       GROUP_CONCAT(CONCAT(d.id, ':', h.numero, ' Q', d.costo_base) ORDER BY d.id) AS detalles
FROM detalle_habitaciones d
JOIN cuentas c ON c.id = d.id_cuenta
JOIN expedientes e ON e.id = c.id_expediente
LEFT JOIN habitaciones h ON h.id = d.id_habitacion
WHERE d.estado = 1 AND d.salida IS NULL
GROUP BY d.id_cuenta, e.expediente, c.estado
HAVING COUNT(*) > 1;

-- 2) Correccion expediente 2026-0003 (cuenta 3): queda solo la 7B, ambulatoria, sin salida.
START TRANSACTION;
UPDATE detalle_habitaciones SET estado = 0, updated_by = 'correccion' WHERE id IN (5, 6) AND id_cuenta = 3;
UPDATE detalle_habitaciones d JOIN habitaciones h ON h.id = d.id_habitacion
   SET d.salida = NULL, d.costo_base = h.costo_ambulatorio, d.updated_by = 'correccion'
 WHERE d.id = 2 AND d.id_cuenta = 3;
SET @exp = (SELECT id_expediente FROM cuentas WHERE id = 3);
UPDATE habitaciones SET estado = 1, ocupante = NULL WHERE ocupante = @exp;
UPDATE habitaciones h JOIN detalle_habitaciones d ON d.id_habitacion = h.id
   SET h.estado = 2, h.ocupante = @exp
 WHERE d.id = 2;
SELECT d.id, h.numero, d.costo_base, d.ingreso, d.salida, d.estado
  FROM detalle_habitaciones d LEFT JOIN habitaciones h ON h.id = d.id_habitacion WHERE d.id_cuenta = 3;
COMMIT;

-- 3) Candado en la base: solo despues de que el paso 1 ya no devuelva filas.
ALTER TABLE detalle_habitaciones
  ADD COLUMN abierta TINYINT AS (IF(estado = 1 AND salida IS NULL, 1, NULL)) VIRTUAL,
  ADD UNIQUE INDEX uq_una_habitacion_abierta (id_cuenta, abierta);
