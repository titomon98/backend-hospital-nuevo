'use strict';
const { Model } = require('sequelize');
// Notas del corte de caja: una por area (hospital | honorarios | laboratorio) y dia de corte.
module.exports = (sequelize, DataTypes) => {
  class notas_corte extends Model {
    static associate(models) {}
  }
  notas_corte.init({
    area: { type: DataTypes.STRING(20), allowNull: false },
    fecha: { type: DataTypes.DATEONLY, allowNull: false },
    nota: { type: DataTypes.TEXT, allowNull: false },
    created_by: { type: DataTypes.STRING },
    updated_by: { type: DataTypes.STRING }
  }, {
    sequelize,
    modelName: 'notas_corte',
    tableName: 'notas_corte'
  });
  return notas_corte;
};
