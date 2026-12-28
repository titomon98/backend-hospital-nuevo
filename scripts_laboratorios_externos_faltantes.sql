-- Laboratorios con 20% definido por Gerencia que no tenian % configurado. Se puede correr mas de una vez.
INSERT INTO tipo_examenes (nombre, comision, estado, createdAt, updatedAt)
SELECT 'LABORATORIO AGUILAR', 20, 1, NOW(), NOW() FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM tipo_examenes WHERE nombre = 'LABORATORIO AGUILAR');
INSERT INTO tipo_examenes (nombre, comision, estado, createdAt, updatedAt)
SELECT 'BANCO DE SANGRE ABO', 20, 1, NOW(), NOW() FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM tipo_examenes WHERE nombre = 'BANCO DE SANGRE ABO');
UPDATE tipo_examenes SET comision = 20
WHERE nombre IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB',
                 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO');
