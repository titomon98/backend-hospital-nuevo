-- Externos de laboratorio con numeracion propia (LAB-0001...). Correr DESPUES de reiniciar el backend.
-- Los del hospital conservan su numero. Se puede correr mas de una vez.
SET @n = (SELECT COALESCE(MAX(CAST(SUBSTRING_INDEX(expediente, '-', -1) AS UNSIGNED)), 0) FROM expedientes WHERE expediente LIKE 'LAB-%');
UPDATE expedientes SET expediente = CONCAT('LAB-', LPAD(@n := @n + 1, 4, '0'))
WHERE estado = 11 AND expediente NOT LIKE 'LAB-%' ORDER BY id;
SELECT id, expediente, nombres, apellidos FROM expedientes WHERE estado = 11 ORDER BY id;
