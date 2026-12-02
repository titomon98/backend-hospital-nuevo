-- Correccion de cierres de caja (solo Gerencia/Administracion).
-- Ejecutar ANTES de reiniciar el backend.
ALTER TABLE cierres_caja
  ADD COLUMN corregido_por VARCHAR(255) NULL AFTER validado_por,
  ADD COLUMN total_anterior DECIMAL(12,2) NULL AFTER corregido_por;
