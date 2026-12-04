-- Une la cuenta de laboratorio 17 en la 8 (HILARIA JUAN, 2026-0005). Ambas pagadas en el mismo cobro.
-- Resultado: cuenta 8 por Q640 con un solo pago de Q640. Si ya se corrio (no existe la 17), no hace nada.
SET @a = 8, @b = 17; -- @b se une en @a
START TRANSACTION;
SET @ok = (SELECT COUNT(*) FROM lab_cuentas WHERE id = @b AND id_expediente = (SELECT id_expediente FROM lab_cuentas WHERE id = @a));
SET @tb = (SELECT total FROM lab_cuentas WHERE id = @b);
SET @pb = (SELECT COALESCE(SUM(total), 0) FROM lab_detalle_pago_cuentas WHERE id_lab_cuenta = @b);

UPDATE examenes_realizados SET id_cuenta = @a, id_lab_cuentas = @a WHERE id_lab_cuentas = @b AND @ok = 1;
UPDATE lab_detalle_cuentas SET id_lab_cuenta = @a WHERE id_lab_cuenta = @b AND @ok = 1;
UPDATE facturas SET id_cuenta_laboratorio = @a WHERE id_cuenta_laboratorio = @b AND @ok = 1;
-- Los dos pagos se juntan en el de la cuenta destino (sumando cada metodo de pago).
UPDATE lab_detalle_pago_cuentas p8
  JOIN (SELECT SUM(efectivo) e, SUM(tarjeta) ta, SUM(recargoTarjeta) r, SUM(deposito) d, SUM(cheque) c, SUM(seguro) s, SUM(transferencia) tr, SUM(total) t
          FROM lab_detalle_pago_cuentas WHERE id_lab_cuenta = @b) x
   SET p8.efectivo = p8.efectivo + x.e, p8.tarjeta = p8.tarjeta + x.ta, p8.recargoTarjeta = p8.recargoTarjeta + x.r,
       p8.deposito = p8.deposito + x.d, p8.cheque = p8.cheque + x.c, p8.seguro = p8.seguro + x.s,
       p8.transferencia = p8.transferencia + x.tr, p8.total = p8.total + x.t
 WHERE p8.id = (SELECT id FROM (SELECT MIN(id) id FROM lab_detalle_pago_cuentas WHERE id_lab_cuenta = @a) y) AND @ok = 1;
DELETE FROM lab_detalle_pago_cuentas WHERE id_lab_cuenta = @b AND @ok = 1;
UPDATE lab_cuentas SET total = total + @tb, total_pagado = total_pagado + @pb WHERE id = @a AND @ok = 1;
DELETE FROM lab_cuentas WHERE id = @b AND @ok = 1;
COMMIT;

SELECT @ok AS unidas, l.id, l.total, l.total_pagado, l.pendiente_de_pago,
       (SELECT COUNT(*) FROM examenes_realizados WHERE id_lab_cuentas = @a) examenes,
       (SELECT SUM(total) FROM examenes_realizados WHERE id_lab_cuentas = @a) suma_examenes,
       (SELECT COUNT(*) FROM lab_detalle_pago_cuentas WHERE id_lab_cuenta = @a) pagos,
       (SELECT SUM(total) FROM lab_detalle_pago_cuentas WHERE id_lab_cuenta = @a) suma_pagos
  FROM lab_cuentas l WHERE l.id = @a;
