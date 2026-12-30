-- Notas de los cortes de caja y "Otras hospitalizaciones" del sumario.
-- Ejecutar ANTES de reiniciar el backend.
CREATE TABLE `notas_corte` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `area` VARCHAR(20) NOT NULL,
  `fecha` DATE NOT NULL,
  `nota` TEXT NOT NULL,
  `created_by` VARCHAR(255) NULL,
  `updated_by` VARCHAR(255) NULL,
  `createdAt` DATETIME NOT NULL,
  `updatedAt` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_nota_area_fecha` (`area`, `fecha`)
) DEFAULT CHARSET = utf8mb4;

ALTER TABLE `expedientes` ADD COLUMN `otras_hospitalizaciones` VARCHAR(2) NULL AFTER `lugar_nacimiento`;
