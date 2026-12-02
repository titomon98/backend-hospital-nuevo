-- Cierre de caja diario (3 PM) para hospital y laboratorio.
-- Ejecutar ANTES de reiniciar el backend.

CREATE TABLE cierres_caja (
  id INT AUTO_INCREMENT PRIMARY KEY,
  area VARCHAR(20) NOT NULL,
  fecha DATE NOT NULL,
  cantidad_cuentas INT NOT NULL DEFAULT 0,
  efectivo DECIMAL(12,2) NOT NULL DEFAULT 0,
  tarjeta DECIMAL(12,2) NOT NULL DEFAULT 0,
  recargoTarjeta DECIMAL(12,2) NOT NULL DEFAULT 0,
  deposito DECIMAL(12,2) NOT NULL DEFAULT 0,
  cheque DECIMAL(12,2) NOT NULL DEFAULT 0,
  seguro DECIMAL(12,2) NOT NULL DEFAULT 0,
  transferencia DECIMAL(12,2) NOT NULL DEFAULT 0,
  total DECIMAL(12,2) NOT NULL DEFAULT 0,
  validado_por VARCHAR(255) NOT NULL,
  created_by VARCHAR(255) NULL,
  updated_by VARCHAR(255) NULL,
  createdAt DATETIME NOT NULL,
  updatedAt DATETIME NOT NULL,
  UNIQUE KEY uq_cierre_area_fecha (area, fecha)
);

-- Laboratorio: guardar tambien la hora del cobro (hora GT) para el corte de 3 PM.
-- Las fechas existentes quedan a las 00:00 y siguen en el mismo dia de corte.
ALTER TABLE lab_cuentas MODIFY fecha_corte DATETIME NULL DEFAULT NULL;
