'use strict';
const { Model } = require('sequelize');
// Bitacora de correcciones de forma de pago (Gerencia): que tenia el pago antes y despues.
module.exports = (sequelize, DataTypes) => {
  class correcciones_forma_pago extends Model {
    static associate(models) {}
  }
  correcciones_forma_pago.init({
    id_detalle_pago: { type: DataTypes.INTEGER, allowNull: false },
    id_cuenta: { type: DataTypes.INTEGER, allowNull: false },
    antes: { type: DataTypes.TEXT, allowNull: false }, // JSON con los montos por metodo
    despues: { type: DataTypes.TEXT, allowNull: false },
    motivo: { type: DataTypes.STRING(500), allowNull: false },
    created_by: { type: DataTypes.STRING },
    updated_by: { type: DataTypes.STRING }
  }, {
    sequelize,
    modelName: 'correcciones_forma_pago',
    tableName: 'correcciones_forma_pago'
  });
  return correcciones_forma_pago;
};
