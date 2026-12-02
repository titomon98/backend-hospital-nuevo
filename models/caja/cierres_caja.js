'use strict';
const { Model } = require('sequelize');
// Cierre del corte de caja diario (3 PM). Quien lo hizo = created_by, hora = createdAt.
module.exports = (sequelize, DataTypes) => {
  class cierres_caja extends Model {
    static associate(models) {}
  }
  // Un objeto nuevo por campo: Sequelize modifica la definicion (si se comparte, todos leen `efectivo`).
  const monto = () => ({ type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 });
  cierres_caja.init({
    area: { type: DataTypes.STRING(20), allowNull: false }, // hospital | laboratorio
    fecha: { type: DataTypes.DATEONLY, allowNull: false }, // dia del corte
    cantidad_cuentas: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    efectivo: monto(),
    tarjeta: monto(),
    recargoTarjeta: monto(),
    deposito: monto(),
    cheque: monto(),
    seguro: monto(),
    transferencia: monto(),
    total: monto(),
    // Validacion (Gerencia/Administracion, desde su sesion): quien y cuando. NULL = pendiente.
    validado_por: { type: DataTypes.STRING },
    fecha_validacion: { type: DataTypes.DATE },
    // Correccion (solo Gerencia/Administracion): quien la hizo y el total antes de recalcular.
    corregido_por: { type: DataTypes.STRING },
    total_anterior: { type: DataTypes.DECIMAL(12, 2) },
    created_by: { type: DataTypes.STRING },
    updated_by: { type: DataTypes.STRING }
  }, {
    sequelize,
    modelName: 'cierres_caja',
    tableName: 'cierres_caja'
  });
  return cierres_caja;
};
