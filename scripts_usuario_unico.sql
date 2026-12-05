-- Un nombre de usuario no puede repetirse (sin distinguir mayusculas). Se puede correr mas de una vez.
-- 1) Repetidos actuales: si sale alguno, NO se crea el indice; hay que renombrar o borrar uno primero.
SELECT user, COUNT(*) AS veces, GROUP_CONCAT(id ORDER BY id) AS ids FROM usuarios GROUP BY user HAVING veces > 1;
-- 2) Indice unico (solo si no hay repetidos y aun no existe).
SET @rep = (SELECT COUNT(*) FROM (SELECT user FROM usuarios GROUP BY user HAVING COUNT(*) > 1) r);
SET @existe = (SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'usuarios' AND INDEX_NAME = 'uq_usuarios_user');
SET @sql = IF(@rep = 0 AND @existe = 0, 'ALTER TABLE usuarios ADD UNIQUE INDEX uq_usuarios_user (user)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SELECT @rep AS repetidos, (SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'usuarios' AND INDEX_NAME = 'uq_usuarios_user') AS indice_unico;
