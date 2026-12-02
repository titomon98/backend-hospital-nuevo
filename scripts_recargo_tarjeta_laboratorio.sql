-- Recargo por pago con tarjeta en la caja de laboratorio (igual que en hospital).
ALTER TABLE lab_detalle_pago_cuentas
  ADD COLUMN recargoTarjeta DECIMAL(10,2) NULL DEFAULT 0 AFTER tarjeta;
