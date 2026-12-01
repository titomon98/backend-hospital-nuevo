-- Exámenes propios nuevos (formatos 2026), activos y con precio normal / extraordinario.
-- precio_costo en 0: ajustarlo en "Exámenes disponibles" cuando se tenga.
-- Correr ANTES de scripts_campos_examenes.sql (o volver a correr ese script después:
-- solo agrega campos a los exámenes que aún no tienen).
-- No duplica: si ya existe un examen propio con ese nombre, no lo crea.

INSERT INTO examenes_almacenados (nombre, precio_normal, precio_sobrecargo, precio_costo, tipo_examen, estado, created_by, createdAt, updatedAt)
SELECT v.nombre, v.normal, v.extra, 0, v.tipo, 1, 'script', NOW(), NOW()
FROM (
  SELECT 'TSH' nombre, 'HORMONAS' tipo, 185 normal, 200 extra UNION ALL
  SELECT 'Insulina', 'HORMONAS', 180, 200 UNION ALL
  SELECT 'Vitamina D', 'HORMONAS', 350, 400 UNION ALL
  SELECT 'Ferritina', 'QUÍMICA SANGUÍNEA', 220, 250
) v
WHERE EXISTS (SELECT 1 FROM tipo_examenes te WHERE te.nombre = v.tipo)
  AND NOT EXISTS (
    SELECT 1 FROM examenes_almacenados ea
    WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = v.nombre
      AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB',
                                               'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  );

-- Precio y activar también los que ya existían (versión anterior en Q0, o creados a mano en el sistema).
UPDATE examenes_almacenados ea
JOIN (
  SELECT 'TSH' nombre, 185 normal, 200 extra UNION ALL
  SELECT 'Insulina', 180, 200 UNION ALL
  SELECT 'Vitamina D', 350, 400 UNION ALL
  SELECT 'Ferritina', 220, 250
) v ON v.nombre = ea.nombre
SET ea.precio_normal = v.normal, ea.precio_sobrecargo = v.extra, ea.estado = 1
WHERE ea.tipo_examen IN ('HORMONAS', 'QUÍMICA SANGUÍNEA');

-- Revisar: deben salir los 4, activos y con precio.
SELECT id, nombre, tipo_examen, estado, precio_normal, precio_sobrecargo FROM examenes_almacenados
WHERE nombre IN ('TSH', 'Insulina', 'Vitamina D', 'Ferritina') AND tipo_examen IN ('HORMONAS', 'QUÍMICA SANGUÍNEA');
