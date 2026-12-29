-- EM-0001 -> EM-2026-0001 y LAB-0001 -> LAB-2026-0001. Correr justo DESPUES de reiniciar el backend.
-- Se puede correr mas de una vez: solo toca los que aun no llevan anio.
UPDATE expedientes
SET expediente = CONCAT(SUBSTRING_INDEX(expediente, '-', 1), '-2026-', SUBSTRING_INDEX(expediente, '-', -1))
WHERE expediente REGEXP '^(EM|LAB)-[0-9]+$';
SELECT id, expediente, nombres, apellidos, estado FROM expedientes ORDER BY id;
