-- Quien cobro cada pago de la caja del hospital (columna Cobro de los cortes).
-- Ejecutar ANTES de reiniciar el backend.
ALTER TABLE `detalle_pago_cuentas`
  ADD COLUMN `created_by` VARCHAR(255) NULL,
  ADD COLUMN `updated_by` VARCHAR(255) NULL;

-- Pagos anteriores: no guardaban el usuario. Se toma el de quien hizo la factura de la cuenta.
UPDATE detalle_pago_cuentas p
  JOIN facturas f ON f.id = (SELECT MIN(f2.id) FROM facturas f2 WHERE f2.id_cuenta_hospital = p.id_cuenta AND f2.created_by IS NOT NULL)
   SET p.created_by = f.created_by
 WHERE p.id > 0 AND p.created_by IS NULL;

SELECT p.id, p.id_cuenta, e.nombres, e.apellidos, p.categoria, p.total, p.created_by AS cobro, p.createdAt
  FROM detalle_pago_cuentas p JOIN cuentas c ON c.id = p.id_cuenta JOIN expedientes e ON e.id = c.id_expediente
 ORDER BY p.id DESC LIMIT 20;
