-- Observaciones al pie de la hoja de emergencia. Correr ANTES de reiniciar el backend.
ALTER TABLE cuentas ADD COLUMN observaciones_emergencia TEXT NULL;

-- Laboratorios repetidos: se desactivan los nuevos y quedan los originales (98, 132, 103).
UPDATE medicos SET estado = 0 WHERE id IN (152, 154, 155);
