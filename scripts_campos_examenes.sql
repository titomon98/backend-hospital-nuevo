-- Campos de los exámenes propios del laboratorio (formatos de referencia 2026).
-- 1) Estructura: referencia en texto (se imprime tal cual); mínimo/máximo opcionales (solo alarma).
ALTER TABLE campo_examenes
  MODIFY valor_minimo DECIMAL(20,6) NULL,
  MODIFY valor_maximo DECIMAL(20,6) NULL,
  ADD COLUMN referencia TEXT NULL AFTER unidades;

-- 2) Campos. Se busca el examen por nombre (ignorando dobles espacios y mayúsculas).
--    Solo exámenes propios (no los de laboratorios externos) y solo si el examen todavía
--    no tiene campos: se puede correr dos veces sin duplicar.

-- Sodio
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Sodio' nombre, 'mmol/L' unidades, '135 - 145 mmol/L' referencia, 135 mn, 145 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Sodio'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Potasio
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Potasio' nombre, 'mmol/L' unidades, '3.50 - 5.1 mmol/L' referencia, 3.5 mn, 5.1 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Potasio'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Sodio, Potasio (Juntos)
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Sodio' nombre, 'mmol/L' unidades, '135 - 145 mmol/L' referencia, 135 mn, 145 mx UNION ALL
  SELECT 2 o, 'Potasio' nombre, 'mmol/L' unidades, '3.50 - 5.1 mmol/L' referencia, 3.5 mn, 5.1 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Sodio, Potasio (Juntos)'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Calcio
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Calcio' nombre, 'mg/dl' unidades, '8.5 - 10.5 mg/dl' referencia, 8.5 mn, 10.5 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Calcio'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Magnesio
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Magnesio' nombre, 'mg/dl' unidades, '1.6 - 2.6 mg/dl' referencia, 1.6 mn, 2.6 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Magnesio'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Glucosa pre prandial
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Glucosa en ayunas' nombre, 'mg/dl' unidades, '60 - 110 mg/dl' referencia, 60 mn, 110 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Glucosa pre prandial'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Glucosa Post Prandial
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Glucosa 2 horas' nombre, 'mg/dl' unidades, 'Hasta 140 mg/dl' referencia, 0 mn, 140 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Glucosa Post Prandial'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Creatinina
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Creatinina' nombre, 'mg/dl' unidades, 'Mujeres: 0.6 - 1.2 mg/dl\nHombres: 0.7 - 1.4 mg/dl' referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Creatinina'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Nitrógeno de Urea (BUN)
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Nitrógeno de urea' nombre, 'mg/dl' unidades, '7 - 23 mg/dl' referencia, 7 mn, 23 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Nitrógeno de Urea (BUN)'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Acido Urico
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Ácido úrico' nombre, 'mg/dl' unidades, 'Mujeres: 2.5 - 6.8 mg/dl\nHombres: 3.6 - 7.7 mg/dl' referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Acido Urico'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Hemoglobina Glicosilada
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Hemoglobina glicosilada' nombre, '%' unidades, '4.5 - 6.5 %' referencia, 4.5 mn, 6.5 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Hemoglobina Glicosilada'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Colesterol Total
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Colesterol total' nombre, 'mg/dl' unidades, 'Menor de 200 mg/dl' referencia, 0 mn, 200 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Colesterol Total'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Triglicéridos
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Triglicéridos' nombre, 'mg/dl' unidades, 'Mujeres: 35 - 135 mg/dl\nHombres: 40 - 160 mg/dl' referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Triglicéridos'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Colesterol HDL
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Colesterol HDL' nombre, 'mg/dl' unidades, '35 - 55 mg/dl' referencia, 35 mn, 55 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Colesterol HDL'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Colesterol LDL
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Colesterol LDL' nombre, 'mg/dl' unidades, 'Menor de 150 mg/dl' referencia, 0 mn, 150 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Colesterol LDL'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Colesterol VDL
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Colesterol VLDL' nombre, 'mg/dl' unidades, '8 - 40 mg/dl' referencia, 8 mn, 40 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Colesterol VDL'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Proteínas Totales y Relacion AG
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Proteínas totales' nombre, 'g/dl' unidades, '6.4 - 8.3 g/dl' referencia, 6.4 mn, 8.3 mx UNION ALL
  SELECT 2 o, 'Albúmina' nombre, 'g/dl' unidades, '3.5 - 5.0 g/dl' referencia, 3.5 mn, 5.0 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Proteínas Totales y Relacion AG'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Albumina
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Albúmina' nombre, 'g/dl' unidades, '3.5 - 5.0 g/dl' referencia, 3.5 mn, 5.0 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Albumina'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Lípidos Totales
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Lípidos totales' nombre, 'mg/dl' unidades, '400 - 800 mg/dl' referencia, 400 mn, 800 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Lípidos Totales'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Bilirrubinas Total, directa, indirecta
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Bilirrubina total' nombre, 'mg/dl' unidades, 'Adultos: hasta 1.10 mg/dl\nRecién nacidos: menor de 12 mg/dl' referencia, NULL mn, NULL mx UNION ALL
  SELECT 2 o, 'Bilirrubina directa' nombre, 'mg/dl' unidades, 'Hasta 0.25 mg/dl' referencia, 0 mn, 0.25 mx UNION ALL
  SELECT 3 o, 'Bilirrubina indirecta' nombre, 'mg/dl' unidades, NULL referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Bilirrubinas Total, directa, indirecta'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Transaminasa TGO
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'TGO' nombre, 'U/L' unidades, 'Mujeres: hasta 31 U/L\nHombres: hasta 38 U/L' referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Transaminasa TGO'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Transaminasa TGP
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'TGP' nombre, 'U/L' unidades, 'Mujeres: hasta 32 U/L\nHombres: hasta 40 U/L' referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Transaminasa TGP'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Fosfatasa Alcalina
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Fosfatasa alcalina' nombre, 'U/L' unidades, '26 - 117 U/L' referencia, 26 mn, 117 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Fosfatasa Alcalina'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Gamma Glutamil Transferasa
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Gamma GT' nombre, 'U/L' unidades, 'Hombres: 11 - 50 U/L\nMujeres: 7 - 32 U/L' referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Gamma Glutamil Transferasa'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Amilasa
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Amilasa' nombre, 'U/L' unidades, 'Hasta 90 U/L' referencia, 0 mn, 90 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Amilasa'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Lipasa
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Lipasa' nombre, 'U/L' unidades, 'Menor de 38 U/L' referencia, 0 mn, 38 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Lipasa'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Deshidrogenasa Láctica
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Lactato deshidrogenasa' nombre, 'U/L' unidades, '230 - 460 U/L' referencia, 230 mn, 460 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Deshidrogenasa Láctica'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Procalcitonina
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Procalcitonina' nombre, 'ng/mL' unidades, 'Menor de 0.05 ng/mL: paciente sano\nMenor de 0.5 ng/mL: posible infección bacteriana local\n0.5 - 1.99 ng/mL: infección sistémica (sepsis) posible\n2.0 - 9.99 ng/mL: posible infección sistémica (sepsis)\nMayor de 10.0 ng/mL: sepsis bacteriana severa - shock séptico' referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Procalcitonina'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Sangría
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Tiempo de sangría' nombre, 'Minutos' unidades, '3 - 5 Minutos' referencia, 3 mn, 5 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Sangría'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- T3
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'T3' nombre, 'nml/L' unidades, '1.23 - 3.08 nml/L' referencia, 1.23 mn, 3.08 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'T3'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- T4
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'T4' nombre, 'ug/dL' unidades, '4.9 - 11 ug/dL' referencia, 4.9 mn, 11 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'T4'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- T3, T4, TSH, juntos
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'T3' nombre, 'nml/L' unidades, '1.23 - 3.08 nml/L' referencia, 1.23 mn, 3.08 mx UNION ALL
  SELECT 2 o, 'T4' nombre, 'ug/dL' unidades, '4.9 - 11 ug/dL' referencia, 4.9 mn, 11 mx UNION ALL
  SELECT 3 o, 'TSH' nombre, 'ulU/mL' unidades, '0.4 - 4.2 ulU/mL' referencia, 0.4 mn, 4.2 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'T3, T4, TSH, juntos'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- TSH
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'TSH' nombre, 'ulU/mL' unidades, '0.4 - 4.2 ulU/mL' referencia, 0.4 mn, 4.2 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'TSH'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Insulina
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Insulina' nombre, 'µlU/ml' unidades, 'Menor de 25 µlU/ml' referencia, 0 mn, 25 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Insulina'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Ferritina
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Ferritina' nombre, 'ng/ml' unidades, 'Hombres: 30 - 350 ng/ml\nMujeres: 20 - 250 ng/ml' referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Ferritina'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Vitamina D
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Vitamina D' nombre, 'ng/mL' unidades, 'Deficiencia: menor de 20 ng/mL\nInsuficiencia: 20 - 29 ng/mL\nSuficiente/óptimo: 30 - 50 ng/mL\nAlto pero generalmente seguro: 50 - 100 ng/mL\nTóxico: mayor de 100 ng/mL' referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Vitamina D'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- TP
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Tiempo de protrombina' nombre, 'Segundos' unidades, '11 - 14.10 Segundos' referencia, 11 mn, 14.1 mx UNION ALL
  SELECT 2 o, 'INR' nombre, '' unidades, '0.6 - 1.20' referencia, 0.6 mn, 1.2 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'TP'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- INR
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'INR' nombre, '' unidades, '0.6 - 1.20' referencia, 0.6 mn, 1.2 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'INR'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- TPT
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Tiempo parcial de tromboplastina' nombre, 'Segundos' unidades, '23 - 45 Segundos' referencia, 23 mn, 45 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'TPT'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Tiempo de Coagulacion
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Tiempo de coagulación' nombre, 'Minutos' unidades, 'Hasta 11 Minutos' referencia, 0 mn, 11 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Tiempo de Coagulacion'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Tiempo de Sangria
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Tiempo de sangría' nombre, 'Minutos' unidades, '3 - 5 Minutos' referencia, 3 mn, 5 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Tiempo de Sangria'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Hematología
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Hematocrito' nombre, '%' unidades, '36.0 - 55.0 %' referencia, 36 mn, 55 mx UNION ALL
  SELECT 2 o, 'Hemoglobina' nombre, 'g/dl' unidades, '12.0 - 16.0 g/dl' referencia, 12 mn, 16 mx UNION ALL
  SELECT 3 o, 'Recuento de glóbulos blancos' nombre, '/mm³' unidades, '4,000 - 10,000' referencia, 4000 mn, 10000 mx UNION ALL
  SELECT 4 o, 'Plaquetas' nombre, 'plt' unidades, '150,000 - 450,000 plt' referencia, 150000 mn, 450000 mx UNION ALL
  SELECT 5 o, 'Segmentados' nombre, '%' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 6 o, 'Linfocitos' nombre, '%' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 7 o, 'Monocitos' nombre, '%' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 8 o, 'Otros' nombre, '' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 9 o, 'Velocidad de eritrosedimentación' nombre, 'mm/hora' unidades, '0 - 20 mm/hora' referencia, 0 mn, 20 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Hematología'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Hemoglobina y Hematocrito
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Hematocrito' nombre, '%' unidades, '36.0 - 55.0 %' referencia, 36 mn, 55 mx UNION ALL
  SELECT 2 o, 'Hemoglobina' nombre, 'g/dl' unidades, '12.0 - 16.0 g/dl' referencia, 12 mn, 16 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Hemoglobina y Hematocrito'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Recuento de Blancos y Formula
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Recuento de glóbulos blancos' nombre, '/mm³' unidades, '4,000 - 10,000' referencia, 4000 mn, 10000 mx UNION ALL
  SELECT 2 o, 'Segmentados' nombre, '%' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 3 o, 'Linfocitos' nombre, '%' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 4 o, 'Monocitos' nombre, '%' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 5 o, 'Otros' nombre, '' unidades, NULL referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Recuento de Blancos y Formula'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Recuento de Plaquetas
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Plaquetas' nombre, 'plt' unidades, '150,000 - 450,000 plt' referencia, 150000 mn, 450000 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Recuento de Plaquetas'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Velocidad deSedimentacion
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Velocidad de eritrosedimentación' nombre, 'mm/hora' unidades, '0 - 20 mm/hora' referencia, 0 mn, 20 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) IN ('Velocidad deSedimentacion', 'Velocidad de Sedimentacion')
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Grupo Sang. Factor Rh
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Grupo sanguíneo' nombre, '' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 2 o, 'Factor Rh' nombre, '' unidades, NULL referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Grupo Sang. Factor Rh'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Frote Periferico
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Eritrocitos (morfología)' nombre, '' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 2 o, 'Segmentados' nombre, '%' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 3 o, 'Bandas' nombre, '%' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 4 o, 'Metamielocitos' nombre, '%' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 5 o, 'Mielocitos' nombre, '%' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 6 o, 'Promielocitos' nombre, '%' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 7 o, 'Eosinófilos' nombre, '%' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 8 o, 'Basófilos' nombre, '%' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 9 o, 'Linfocitos' nombre, '%' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 10 o, 'Monocitos' nombre, '%' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 11 o, 'Blastos' nombre, '%' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 12 o, 'Normoblastos' nombre, 'x 100 L' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 13 o, 'Morfología' nombre, '' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 14 o, 'Plaquetas' nombre, '' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 15 o, 'Impresión' nombre, '' unidades, NULL referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Frote Periferico'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Antiestreptolisina
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Antiestreptolisina (ASO)' nombre, 'UI/ml' unidades, 'Menor de 200 UI/ml' referencia, 0 mn, 200 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Antiestreptolisina'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Factor Reumotoideo
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Factor reumatoideo (FR)' nombre, 'IU/ml' unidades, 'Menor de 12 IU/ml' referencia, 0 mn, 12 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Factor Reumotoideo'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Proteína C Reactiva
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Proteína C reactiva' nombre, 'mg/L' unidades, 'Menor de 6 mg/L' referencia, 0 mn, 6 mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Proteína C Reactiva'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- HIV
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'HIV' nombre, '' unidades, 'Reactivo / No reactivo' referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'HIV'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Hepatitis A
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Hepatitis A' nombre, '' unidades, 'Reactivo / No reactivo' referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Hepatitis A'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Hepatitis B
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Hepatitis B' nombre, '' unidades, 'Reactivo / No reactivo' referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Hepatitis B'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Hepatitis C
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Hepatitis C' nombre, '' unidades, 'Reactivo / No reactivo' referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Hepatitis C'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Cardiolipina (VDRL)
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Cardiolipina (VDRL)' nombre, '' unidades, 'Reactivo / No reactivo' referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Cardiolipina (VDRL)'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Chagas
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Chagas' nombre, '' unidades, 'Reactivo / No reactivo' referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Chagas'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Widal
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Tífico H' nombre, '' unidades, 'Positivo / Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 2 o, 'Tífico O' nombre, '' unidades, 'Positivo / Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 3 o, 'Paratífico A' nombre, '' unidades, 'Positivo / Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 4 o, 'Paratífico B' nombre, '' unidades, 'Positivo / Negativo' referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Widal'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Prueba de Embarazo
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Prueba de embarazo (HCG)' nombre, '' unidades, 'Positivo / Negativo' referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Prueba de Embarazo'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Orina Completa
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Color' nombre, '' unidades, 'Amarillo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 2 o, 'Aspecto' nombre, '' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 3 o, 'Densidad' nombre, '' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 4 o, 'pH' nombre, '' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 5 o, 'Leucocitos (químico)' nombre, '' unidades, 'Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 6 o, 'Nitritos' nombre, '' unidades, 'Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 7 o, 'Proteínas' nombre, '' unidades, 'Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 8 o, 'Glucosa' nombre, '' unidades, 'Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 9 o, 'Cetonas' nombre, '' unidades, 'Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 10 o, 'Urobilinógeno' nombre, '' unidades, 'Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 11 o, 'Bilirrubinas' nombre, '' unidades, 'Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 12 o, 'Sangre' nombre, '' unidades, 'Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 13 o, 'Epitelio' nombre, '' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 14 o, 'Bacterias' nombre, '' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 15 o, 'Leucocitos (microscópico)' nombre, '' unidades, 'Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 16 o, 'Eritrocitos' nombre, '' unidades, 'Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 17 o, 'Cristales' nombre, '' unidades, 'Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 18 o, 'Cilindros' nombre, '' unidades, 'Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 19 o, 'Otros' nombre, '' unidades, NULL referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Orina Completa'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Orina
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Color' nombre, '' unidades, 'Amarillo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 2 o, 'Aspecto' nombre, '' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 3 o, 'Densidad' nombre, '' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 4 o, 'pH' nombre, '' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 5 o, 'Leucocitos (químico)' nombre, '' unidades, 'Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 6 o, 'Nitritos' nombre, '' unidades, 'Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 7 o, 'Proteínas' nombre, '' unidades, 'Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 8 o, 'Glucosa' nombre, '' unidades, 'Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 9 o, 'Cetonas' nombre, '' unidades, 'Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 10 o, 'Urobilinógeno' nombre, '' unidades, 'Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 11 o, 'Bilirrubinas' nombre, '' unidades, 'Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 12 o, 'Sangre' nombre, '' unidades, 'Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 13 o, 'Epitelio' nombre, '' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 14 o, 'Bacterias' nombre, '' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 15 o, 'Leucocitos (microscópico)' nombre, '' unidades, 'Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 16 o, 'Eritrocitos' nombre, '' unidades, 'Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 17 o, 'Cristales' nombre, '' unidades, 'Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 18 o, 'Cilindros' nombre, '' unidades, 'Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 19 o, 'Otros' nombre, '' unidades, NULL referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Orina'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Heces en fresco
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Aspecto' nombre, '' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 2 o, 'Color' nombre, '' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 3 o, 'Moco' nombre, '' unidades, 'No se observó' referencia, NULL mn, NULL mx UNION ALL
  SELECT 4 o, 'Sangre' nombre, '' unidades, 'No se observó' referencia, NULL mn, NULL mx UNION ALL
  SELECT 5 o, 'Restos alimenticios' nombre, '' unidades, 'No se observó' referencia, NULL mn, NULL mx UNION ALL
  SELECT 6 o, 'pH' nombre, '' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 7 o, 'Parásitos' nombre, '' unidades, 'No se observaron' referencia, NULL mn, NULL mx UNION ALL
  SELECT 8 o, 'Almidones' nombre, '' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 9 o, 'Grasas' nombre, '' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 10 o, 'Células vegetales' nombre, '' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 11 o, 'Levaduras' nombre, '' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 12 o, 'Jabones' nombre, '' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 13 o, 'Flora bacteriana' nombre, '' unidades, NULL referencia, NULL mn, NULL mx UNION ALL
  SELECT 14 o, 'Micelio' nombre, '' unidades, 'Negativo' referencia, NULL mn, NULL mx UNION ALL
  SELECT 15 o, 'Leucocitos' nombre, '' unidades, 'No se observó' referencia, NULL mn, NULL mx UNION ALL
  SELECT 16 o, 'Eritrocitos' nombre, '' unidades, 'No se observó' referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Heces en fresco'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Azul de Metileno
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Azul de metileno' nombre, '' unidades, NULL referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Azul de Metileno'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- Sangre Oculta en Heces
INSERT INTO campo_examenes (id_examenes_almacenados, nombre, unidades, referencia, valor_minimo, valor_maximo, created_by, createdAt, updatedAt)
SELECT ea.id, v.nombre, v.unidades, v.referencia, v.mn, v.mx, 'script', NOW(), NOW()
FROM examenes_almacenados ea
JOIN (
  SELECT 1 o, 'Sangre oculta' nombre, '' unidades, NULL referencia, NULL mn, NULL mx
) v
WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = 'Sangre Oculta en Heces'
  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.id, v.o;

-- 3) Revisión.
-- Exámenes del documento que NO existen con ese nombre (crearlos o corregir el nombre y volver a correr):
SELECT x.nombre AS no_encontrado FROM (
  SELECT 'Sodio' nombre UNION ALL 
  SELECT 'Potasio' nombre UNION ALL 
  SELECT 'Sodio, Potasio (Juntos)' nombre UNION ALL 
  SELECT 'Calcio' nombre UNION ALL 
  SELECT 'Magnesio' nombre UNION ALL 
  SELECT 'Glucosa pre prandial' nombre UNION ALL 
  SELECT 'Glucosa Post Prandial' nombre UNION ALL 
  SELECT 'Creatinina' nombre UNION ALL 
  SELECT 'Nitrógeno de Urea (BUN)' nombre UNION ALL 
  SELECT 'Acido Urico' nombre UNION ALL 
  SELECT 'Hemoglobina Glicosilada' nombre UNION ALL 
  SELECT 'Colesterol Total' nombre UNION ALL 
  SELECT 'Triglicéridos' nombre UNION ALL 
  SELECT 'Colesterol HDL' nombre UNION ALL 
  SELECT 'Colesterol LDL' nombre UNION ALL 
  SELECT 'Colesterol VDL' nombre UNION ALL 
  SELECT 'Proteínas Totales y Relacion AG' nombre UNION ALL 
  SELECT 'Albumina' nombre UNION ALL 
  SELECT 'Lípidos Totales' nombre UNION ALL 
  SELECT 'Bilirrubinas Total, directa, indirecta' nombre UNION ALL 
  SELECT 'Transaminasa TGO' nombre UNION ALL 
  SELECT 'Transaminasa TGP' nombre UNION ALL 
  SELECT 'Fosfatasa Alcalina' nombre UNION ALL 
  SELECT 'Gamma Glutamil Transferasa' nombre UNION ALL 
  SELECT 'Amilasa' nombre UNION ALL 
  SELECT 'Lipasa' nombre UNION ALL 
  SELECT 'Deshidrogenasa Láctica' nombre UNION ALL 
  SELECT 'Procalcitonina' nombre UNION ALL 
  SELECT 'Sangría' nombre UNION ALL 
  SELECT 'T3' nombre UNION ALL 
  SELECT 'T4' nombre UNION ALL 
  SELECT 'T3, T4, TSH, juntos' nombre UNION ALL 
  SELECT 'TSH' nombre UNION ALL 
  SELECT 'Insulina' nombre UNION ALL 
  SELECT 'Ferritina' nombre UNION ALL 
  SELECT 'Vitamina D' nombre UNION ALL 
  SELECT 'TP' nombre UNION ALL 
  SELECT 'INR' nombre UNION ALL 
  SELECT 'TPT' nombre UNION ALL 
  SELECT 'Tiempo de Coagulacion' nombre UNION ALL 
  SELECT 'Tiempo de Sangria' nombre UNION ALL 
  SELECT 'Hematología' nombre UNION ALL 
  SELECT 'Hemoglobina y Hematocrito' nombre UNION ALL 
  SELECT 'Recuento de Blancos y Formula' nombre UNION ALL 
  SELECT 'Recuento de Plaquetas' nombre UNION ALL 
  SELECT 'Velocidad deSedimentacion' nombre UNION ALL SELECT 'Velocidad de Sedimentacion' UNION ALL 
  SELECT 'Grupo Sang. Factor Rh' nombre UNION ALL 
  SELECT 'Frote Periferico' nombre UNION ALL 
  SELECT 'Antiestreptolisina' nombre UNION ALL 
  SELECT 'Factor Reumotoideo' nombre UNION ALL 
  SELECT 'Proteína C Reactiva' nombre UNION ALL 
  SELECT 'HIV' nombre UNION ALL 
  SELECT 'Hepatitis A' nombre UNION ALL 
  SELECT 'Hepatitis B' nombre UNION ALL 
  SELECT 'Hepatitis C' nombre UNION ALL 
  SELECT 'Cardiolipina (VDRL)' nombre UNION ALL 
  SELECT 'Chagas' nombre UNION ALL 
  SELECT 'Widal' nombre UNION ALL 
  SELECT 'Prueba de Embarazo' nombre UNION ALL 
  SELECT 'Orina Completa' nombre UNION ALL 
  SELECT 'Orina' nombre UNION ALL 
  SELECT 'Heces en fresco' nombre UNION ALL 
  SELECT 'Azul de Metileno' nombre UNION ALL 
  SELECT 'Sangre Oculta en Heces' nombre
) x
WHERE NOT EXISTS (SELECT 1 FROM examenes_almacenados ea WHERE TRIM(REPLACE(ea.nombre, '  ', ' ')) = x.nombre
                  AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO'));

-- Exámenes propios activos que siguen sin campos:
SELECT ea.id, ea.tipo_examen, ea.nombre
FROM examenes_almacenados ea
WHERE ea.estado = 1 AND COALESCE(ea.tipo_examen, '') NOT IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB', 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO')
  AND NOT EXISTS (SELECT 1 FROM campo_examenes c WHERE c.id_examenes_almacenados = ea.id)
ORDER BY ea.tipo_examen, ea.nombre;
