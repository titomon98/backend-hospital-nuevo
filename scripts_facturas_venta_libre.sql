-- Facturas de venta libre (Caja -> Facturación -> Venta libre).
-- id_usuario (expediente) pasa a opcional: el comprador de venta libre puede no ser paciente.
ALTER TABLE facturas
  MODIFY id_usuario INT NULL,
  ADD COLUMN id_venta_libre INT NULL,
  ADD KEY idx_facturas_venta_libre (id_venta_libre);
