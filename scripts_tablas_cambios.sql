-- Tablas de historial de cambios (migraciones que nunca se corrieron) e indice para el cobro de laboratorio.
CREATE TABLE IF NOT EXISTS cambios_precios_farmacias (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  descripcion VARCHAR(255) NULL, accion VARCHAR(255) NULL,
  created_by VARCHAR(255) NULL, updated_by VARCHAR(255) NULL,
  createdAt DATETIME NOT NULL, updatedAt DATETIME NOT NULL
);
CREATE TABLE IF NOT EXISTS cambios_existencia_farmacias (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  descripcion VARCHAR(255) NULL, accion VARCHAR(255) NULL,
  created_by VARCHAR(255) NULL, updated_by VARCHAR(255) NULL,
  createdAt DATETIME NOT NULL, updatedAt DATETIME NOT NULL
);
CREATE TABLE IF NOT EXISTS cambios_dias_asuetos (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  descripcion VARCHAR(255) NULL, accion VARCHAR(255) NULL,
  created_by VARCHAR(255) NULL, updated_by VARCHAR(255) NULL,
  createdAt DATETIME NOT NULL, updatedAt DATETIME NOT NULL
);
CREATE TABLE IF NOT EXISTS cambios_precio_laboratorios (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  descripcion VARCHAR(255) NULL, accion VARCHAR(255) NULL,
  created_by VARCHAR(255) NULL, updated_by VARCHAR(255) NULL,
  createdAt DATETIME NOT NULL, updatedAt DATETIME NOT NULL
);

-- Sin indice, el UPDATE del cobro de laboratorio (WHERE id_cuenta = ?) bloquea toda la tabla de examenes.
ALTER TABLE examenes_realizados ADD INDEX idx_examenes_id_cuenta (id_cuenta);
