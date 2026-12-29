-- Emergencias con numeracion propia (EM-0001...) y hospital corrido sin saltos.
-- EM = ingreso por Emergencia, aunque despues se haya hospitalizado.
-- Correr UNA sola vez, DESPUES de reiniciar el backend. La tabla renumeracion_expedientes guarda
-- el numero anterior de cada paciente (el CREATE falla si ya se corrio: no se repite por error).

-- PASO 1: propuesta. No cambia ningun expediente todavia.
CREATE TABLE renumeracion_expedientes AS
SELECT e.id, e.expediente AS antes, CAST(NULL AS CHAR(20)) AS nuevo,
       IF(EXISTS (SELECT 1 FROM log_traslados l WHERE l.id_expediente = e.id
                  AND l.origen = 'Recién ingresado' AND l.destino = 'Emergencia'), 'EMERGENCIA', 'HOSPITAL') AS area
FROM expedientes e
WHERE e.estado <> 11 AND (e.expediente LIKE '20__-%' OR e.expediente LIKE 'EM-%');
SET @n = 0;
UPDATE renumeracion_expedientes SET nuevo = CONCAT('EM-', LPAD(@n := @n + 1, 4, '0')) WHERE area = 'EMERGENCIA' ORDER BY id;
SET @n = 0;
UPDATE renumeracion_expedientes SET nuevo = CONCAT(LEFT(antes, 4), '-', LPAD(@n := @n + 1, 4, '0')) WHERE area = 'HOSPITAL' ORDER BY id;
SELECT r.area, r.antes, r.nuevo, e.nombres, e.apellidos, e.estado
FROM renumeracion_expedientes r JOIN expedientes e ON e.id = r.id ORDER BY r.area DESC, r.id;

-- PASO 2: solo si la lista esta bien.
UPDATE expedientes e JOIN renumeracion_expedientes r ON r.id = e.id SET e.expediente = r.nuevo;
