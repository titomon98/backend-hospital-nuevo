-- Exámenes propios nuevos (formatos 2026). Se crean DESACTIVADOS y en Q0:
-- ponerles precio en "Exámenes disponibles" y activarlos antes de usarlos.
-- Correr ANTES de scripts_campos_examenes.sql (o volver a correr ese script después:
-- solo agrega campos a los exámenes que aún no tienen).
-- No duplica: si ya existe un examen propio con ese nombre, no lo crea.

INSERT INTO examenes_almacenados (nombre, precio_normal, precio_sobrecargo, precio_costo, tipo_examen, estado, created_by, createdAt, updatedAt)
SELECT v.nombre, 0, 0, 0, v.tipo, 0, 'script', NOW(), NOW()
FROM (
  SELECT 'TSH' nombre, 'HORMONAS' tipo UNION ALL
  SELECT 'Insulina', 'HORMONAS' UNION ALL
  SELECT 'Vitamina D', 'HORMONAS' UNION ALL
  SELECT 'Ferritina', 'QUÍMICA SANGUÍNEA'
) v
WHERE EXISTS (SELECT 1 FROM tipo_examenes te WHERE te.nombre = v.tipo)
  AND NOT EXISTS (
    SELECT 1 FROM examenes_almacenados ea
    WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = v.nombre
      AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB',
                                               'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  );

-- Revisar: deben salir los 4.
SELECT id, nombre, tipo_examen, estado, precio_normal FROM examenes_almacenados
WHERE nombre IN ('TSH', 'Insulina', 'Vitamina D', 'Ferritina') AND estado = 0;
