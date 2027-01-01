'use strict';
const { Model, Op } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class detalle_honorarios extends Model {
    static associate(models) {
      detalle_honorarios.belongsTo(models.medicos, {
        foreignKey: 'id_medico',
      });
      detalle_honorarios.belongsTo(models.cuentas, {
        foreignKey: 'id_cuenta',
      });
    }
  }
  detalle_honorarios.init({
    id_medico: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: 'medicos',
        key: 'id'
      }
    },
    id_cuenta: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: 'cuentas',
        key: 'id'
      }
    },
    estado: { //1 no estan pagados. 0 ya estan pagados, 100 eliminado logico
      type: DataTypes.INTEGER,
      allowNull: false
    },
    lugar: {
      type: DataTypes.STRING,
      allowNull: false
    },
    id_voucher: { // voucher_honorarios en el que se pago (null = pendiente o voucher viejo)
      type: DataTypes.INTEGER,
      allowNull: true
    },
    descripcion: {
      type: DataTypes.STRING(250),
      allowNull: true
    },
    total: {
      type: DataTypes.DECIMAL(20, 6),
      allowNull: false
    },
    createdAt: {
      type: DataTypes.DATE,
      allowNull: false
    },
    updatedAt: {
      type: DataTypes.DATE,
      allowNull: false
    },
    created_by: {
      type: DataTypes.STRING,
    },
    updated_by: {
      type: DataTypes.STRING,
    }
  }, {
    sequelize,
    modelName: 'detalle_honorarios',
    timestamps: false,
    // Honorarios eliminados (estado 100) no salen en cortes, cuentas ni vouchers.
    // Para verlos (auditoria) usar .unscoped().
    // Los Q25 del medico interno (lugar 'Emergencia interno', utils/honorarioInterno) son un gasto de
    // HOSPITAL, no un honorario: tampoco salen aqui. Quien suma la cuenta completa usa .scope('conInterno').
    defaultScope: { where: { estado: { [Op.ne]: 100 }, lugar: { [Op.or]: [{ [Op.ne]: 'Emergencia interno' }, { [Op.is]: null }] } } },
    scopes: { conInterno: { where: { estado: { [Op.ne]: 100 } } } },
  });
  return detalle_honorarios;
};
