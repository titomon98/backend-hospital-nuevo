-- Fecha/hora de cobro de cuentas de hospital modificable por Gerencia/Administracion (para el corte).
-- Ejecutar ANTES de reiniciar el backend.
ALTER TABLE cuentas ADD COLUMN fecha_cobro DATETIME NULL DEFAULT NULL;
