'use strict';
var Sequelize = require("sequelize");
const {
  Model
} = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class campo_examenes extends Model {
    static associate(models) {
      campo_examenes.belongsTo(models.examenes_almacenados, {
        foreignKey: "id_examenes_almacenados",
      }); 
    }
  };
  campo_examenes.init({
    nombre: {
      type: DataTypes.STRING,
      allowNull: false
    },
    // Minimo y maximo solo para la alarma (rango numerico unico); NULL = sin alarma.
    valor_minimo: {
      type: DataTypes.DECIMAL,
      allowNull: true
    },
    valor_maximo: {
      type: DataTypes.DECIMAL,
      allowNull: true
    },
    unidades:{
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: ''
    },
    // Intervalo de referencia tal como se imprime (ej. "Mujeres: 0.6 - 1.2 mg/dl").
    referencia: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    created_by: {
      type: DataTypes.STRING,
    },
    updated_by: {
      type: DataTypes.STRING,
    },
  }, {
    sequelize,
    modelName: 'campo_examenes',
  });
  return campo_examenes;
};