-- Fecha en que la enfermera profesional reviso cada consumo (registro por dia).
ALTER TABLE detalle_consumo_medicamentos ADD COLUMN reviewed_at DATETIME NULL;
ALTER TABLE detalle_consumo_quirugicos ADD COLUMN reviewed_at DATETIME NULL;
ALTER TABLE detalle_consumo_comunes ADD COLUMN reviewed_at DATETIME NULL;
