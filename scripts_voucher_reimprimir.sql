-- Reimprimir voucher de honorarios: liga cada honorario con el voucher en que se pago
-- y guarda las observaciones del voucher. Correr antes de reiniciar el backend.
ALTER TABLE detalle_honorarios ADD COLUMN id_voucher INT NULL, ADD INDEX idx_honorarios_voucher (id_voucher);
ALTER TABLE voucher_honorarios ADD COLUMN observaciones VARCHAR(500) NULL;
