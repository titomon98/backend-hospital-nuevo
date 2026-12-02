-- Exámenes externos (se envía la muestra a otro laboratorio): se cobran igual, pero no llevan resultados.
-- 1) Marca en cada examen realizado.
ALTER TABLE examenes_realizados
  ADD COLUMN externo TINYINT(1) NOT NULL DEFAULT 0 AFTER comision_porcentaje;

-- 2) Los de laboratorios con comisión (Los Pinos, Hospital Privado, etc.) son externos.
UPDATE examenes_realizados er
JOIN examenes_almacenados ea ON ea.id = er.id_examenes_almacenados
JOIN tipo_examenes te ON te.nombre = ea.tipo_examen
SET er.externo = 1
WHERE te.comision > 0;

-- 3) Revisar: externos por estado (ya no aparecen en "Agregar resultado").
SELECT er.estado, COUNT(*) AS examenes FROM examenes_realizados er WHERE er.externo = 1 GROUP BY er.estado;
