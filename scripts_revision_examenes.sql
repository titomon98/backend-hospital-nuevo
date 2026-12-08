-- Revisión de exámenes por enfermera graduada (rol 9). Correr ANTES de desplegar el backend.
ALTER TABLE examenes_realizados
  ADD COLUMN revision VARCHAR(20) NULL,
  ADD COLUMN revisado_por VARCHAR(255) NULL,
  ADD COLUMN revisado_at DATETIME NULL;
