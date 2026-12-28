-- Dos revisiones de consumos: reviewed_* = enfermeria, admin_reviewed_* = gerencia/administracion.
-- Correr ANTES de reiniciar el backend.
ALTER TABLE detalle_consumo_medicamentos ADD COLUMN admin_reviewed_by VARCHAR(255) NULL, ADD COLUMN admin_reviewed_at DATETIME NULL;
ALTER TABLE detalle_consumo_quirugicos ADD COLUMN admin_reviewed_by VARCHAR(255) NULL, ADD COLUMN admin_reviewed_at DATETIME NULL;
ALTER TABLE detalle_consumo_comunes ADD COLUMN admin_reviewed_by VARCHAR(255) NULL, ADD COLUMN admin_reviewed_at DATETIME NULL;

-- Lo que ya habia revisado gerencia/administracion pasa a su propia revision.
-- (UPDATE de una sola tabla: MySQL asigna de izquierda a derecha, primero copia y luego limpia.)
UPDATE detalle_consumo_medicamentos
SET admin_reviewed_by = reviewed_by, admin_reviewed_at = reviewed_at, reviewed_by = NULL, reviewed_at = NULL
WHERE reviewed_by IN (SELECT user FROM usuarios WHERE id_tipo_usuario IN (1, 3));
UPDATE detalle_consumo_quirugicos
SET admin_reviewed_by = reviewed_by, admin_reviewed_at = reviewed_at, reviewed_by = NULL, reviewed_at = NULL
WHERE reviewed_by IN (SELECT user FROM usuarios WHERE id_tipo_usuario IN (1, 3));
UPDATE detalle_consumo_comunes
SET admin_reviewed_by = reviewed_by, admin_reviewed_at = reviewed_at, reviewed_by = NULL, reviewed_at = NULL
WHERE reviewed_by IN (SELECT user FROM usuarios WHERE id_tipo_usuario IN (1, 3));
