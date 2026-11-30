-- Comisión del hospital por exámenes enviados a laboratorios externos.
-- tipo_examenes.comision: % que se queda la caja de laboratorio (0 = examen propio).
-- examenes_realizados.comision_porcentaje: % vigente al momento de ingresar el examen
-- (si luego cambia el % del laboratorio, lo ya registrado no cambia).

ALTER TABLE tipo_examenes
  ADD COLUMN comision DECIMAL(5,2) NOT NULL DEFAULT 0 AFTER nombre;

ALTER TABLE examenes_realizados
  ADD COLUMN comision_porcentaje DECIMAL(5,2) NOT NULL DEFAULT 0 AFTER por_pagar;

-- 20% para cada laboratorio externo.
UPDATE tipo_examenes SET comision = 20
WHERE nombre IN ('LABORATORIO LOS PINOS', 'HOSPITAL PRIVADO', 'LABORATORIO LA DEMOCRACIA', 'VILAB',
                 'LABORATORIO ALVAREZ', 'LABORATORIO AGUILAR', 'BANCO DE SANGRE ABO');

-- Revisar: deben salir 7 filas.
SELECT id, nombre, comision FROM tipo_examenes WHERE comision > 0;

-- Exámenes ya registrados: toman el % de su laboratorio.
UPDATE examenes_realizados er
JOIN examenes_almacenados ea ON ea.id = er.id_examenes_almacenados
JOIN tipo_examenes te ON te.nombre = ea.tipo_examen
SET er.comision_porcentaje = te.comision
WHERE te.comision > 0;
