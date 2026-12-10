-- Manejo de cuenta en el voucher de honorarios (monto retenido por el hospital).
ALTER TABLE voucher_honorarios ADD COLUMN manejo_cuenta DECIMAL(20,2) NOT NULL DEFAULT 0;
