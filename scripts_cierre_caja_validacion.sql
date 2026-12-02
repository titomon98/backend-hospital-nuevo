-- Validacion del cierre de caja en dos pasos (caja cierra; Gerencia/Administracion valida desde su sesion).
-- Ejecutar ANTES de reiniciar el backend.
ALTER TABLE cierres_caja
  MODIFY validado_por VARCHAR(255) NULL,
  ADD COLUMN fecha_validacion DATETIME NULL AFTER validado_por;
-- Los cierres ya validados con el esquema anterior quedan con la hora del cierre.
UPDATE cierres_caja SET fecha_validacion = createdAt WHERE validado_por IS NOT NULL AND fecha_validacion IS NULL;
