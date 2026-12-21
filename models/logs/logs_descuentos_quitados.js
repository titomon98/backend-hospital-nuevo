'use strict';
const { Model } = require('sequelize');
// Bitacora de descuentos validados que gerencia quito (hospital o laboratorio).
module.exports = (sequelize, DataTypes) => {
  class logs_descuentos_quitados extends Model {
    static associate(models) {
      logs_descuentos_quitados.belongsTo(models.expedientes, { foreignKey: 'id_expediente' });
    }
  }
  logs_descuentos_quitados.init({
    area: { type: DataTypes.STRING, allowNull: false },
    id_cuenta: { type: DataTypes.INTEGER, allowNull: true },
    id_expediente: { type: DataTypes.INTEGER, allowNull: true },
    nombre_paciente: { type: DataTypes.STRING, allowNull: true },
    descuento: { type: DataTypes.DECIMAL(20, 2), allowNull: true },
    tipo_descuento: { type: DataTypes.INTEGER, allowNull: true },
    created_by: { type: DataTypes.STRING },
    updated_by: { type: DataTypes.STRING },
  }, {
    sequelize,
    modelName: 'logs_descuentos_quitados',
    tableName: 'logs_descuentos_quitados',
  });
  return logs_descuentos_quitados;
};
