-- Turnos 24x48 (Enfermeras auxiliares y Medicos internos): dia en que su turno empezo.
-- Se puede correr mas de una vez.
SET @existe = (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'usuarios' AND COLUMN_NAME = 'turno_referencia');
SET @sql = IF(@existe = 0, 'ALTER TABLE usuarios ADD COLUMN turno_referencia DATE NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SELECT COLUMN_NAME, DATA_TYPE FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'usuarios' AND COLUMN_NAME = 'turno_referencia';
