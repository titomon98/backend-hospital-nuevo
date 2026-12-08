-- Bitacora de correcciones de forma de pago (Panel de administracion -> Formas de pago).
-- Ejecutar ANTES de reiniciar el backend. Se puede correr mas de una vez.
CREATE TABLE IF NOT EXISTS correcciones_forma_pago (
  id INT AUTO_INCREMENT PRIMARY KEY,
  id_detalle_pago INT NOT NULL,
  id_cuenta INT NOT NULL,
  antes TEXT NOT NULL,
  despues TEXT NOT NULL,
  motivo VARCHAR(500) NOT NULL,
  created_by VARCHAR(255) NULL,
  updated_by VARCHAR(255) NULL,
  createdAt DATETIME NOT NULL,
  updatedAt DATETIME NOT NULL,
  KEY idx_cfp_cuenta (id_cuenta)
);
SELECT COUNT(*) AS correcciones FROM correcciones_forma_pago;
