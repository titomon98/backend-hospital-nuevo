-- Cuentas abiertas de pacientes que ocupan un cuarto pero no tienen detalle de habitacion
-- (ingresados desde enfermeria antes de la correccion). Ingreso = creacion de la cuenta (UTC).
SELECT c.id AS id_cuenta, e.expediente, CONCAT(e.nombres,' ',e.apellidos) AS paciente, h.numero AS cuarto, h.tipo,
       h.costo_diario, CONVERT_TZ(c.createdAt,'+00:00','-06:00') AS ingreso_gt
FROM cuentas c
JOIN expedientes e ON e.id = c.id_expediente
JOIN habitaciones h ON h.ocupante = e.id
WHERE c.estado = 1
  AND NOT EXISTS (SELECT 1 FROM detalle_habitaciones d WHERE d.id_cuenta = c.id AND d.estado = 1);

INSERT INTO detalle_habitaciones (id_cuenta, tipo_habitacion, id_habitacion, estado, costo_base, ingreso, salida, created_by, updated_by, createdAt, updatedAt)
SELECT c.id, h.tipo, h.id, 1, h.costo_diario, c.createdAt, NULL, 'correccion-enfermeria', 'correccion-enfermeria', NOW(), NOW()
FROM cuentas c
JOIN expedientes e ON e.id = c.id_expediente
JOIN habitaciones h ON h.ocupante = e.id
WHERE c.estado = 1
  AND NOT EXISTS (SELECT 1 FROM detalle_habitaciones d WHERE d.id_cuenta = c.id AND d.estado = 1);

SELECT d.id_cuenta, d.tipo_habitacion, d.costo_base, CONVERT_TZ(d.ingreso,'+00:00','-06:00') AS ingreso_gt
FROM detalle_habitaciones d WHERE d.created_by = 'correccion-enfermeria';
