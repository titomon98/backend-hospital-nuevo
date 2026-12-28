'use strict';
var Sequelize = require("sequelize");
const {
  Model
} = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class cuenta extends Model {
    static associate(models) {
      cuenta.belongsTo(models.expedientes, {
          foreignKey: "id_expediente",
      });
      cuenta.hasMany(models.consumos, {
          foreignKey: "id_cuenta",
      });
      cuenta.hasMany(models.detalle_pago_cuentas, {
        foreignKey: "id_cuenta",
      });
      cuenta.hasMany(models.detalle_habitaciones, {
        foreignKey: 'id_cuenta',
      });
      cuenta.hasMany(models.detalle_honorarios, {
        foreignKey: 'id_cuenta',
      });
    }
  };
  cuenta.init({
    numero: {
      type: DataTypes.STRING,
      allowNull: false
    },
    fecha_ingreso: {
        type: DataTypes.DATEONLY,
        allowNull: false
    },
    hora_ingreso: {
      type: DataTypes.TIME,
      allowNull: true
    },
    // Fecha/hora de cobro (UTC) fijada por Gerencia/Administracion para el corte.
    // NULL: el corte usa updatedAt (el momento del cobro).
    fecha_cobro: {
      type: DataTypes.DATE,
    },
    fecha_egreso: {
      type: DataTypes.DATEONLY,
    },
    hora_egreso: {
      type: DataTypes.TIME,
    },
    motivo: {
        type: DataTypes.STRING,
        allowNull: true
    },
    motivo_egreso: {
      type: DataTypes.STRING,
      allowNull: true
    },
    observaciones_emergencia: { // al pie de la hoja de emergencia
      type: DataTypes.TEXT,
      allowNull: true
    },
    descripcion: {
        type: DataTypes.STRING,
    },
    otros: {
        type: DataTypes.STRING,
    },
    total: {
        type: DataTypes.DECIMAL(10,2),
        allowNull: false
    },
    estado: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    total_pagado: {
      type: DataTypes.DECIMAL(10,2),
      defaultValue: 0
    },
    pendiente_de_pago: {
      type: DataTypes.DECIMAL(10,2),
      defaultValue: 0
    },
    // Cobro separado por categoria: lo pagado de cada rubro. Solvente cuando el
    // total de cada categoria queda cubierto (pendiente <= 0 en las tres).
    pagado_hospital: {
      type: DataTypes.DECIMAL(10,2),
      defaultValue: 0
    },
    pagado_honorarios: {
      type: DataTypes.DECIMAL(10,2),
      defaultValue: 0
    },
    pagado_laboratorio: {
      type: DataTypes.DECIMAL(10,2),
      defaultValue: 0
    },
    // Correlativo de la hoja de emergencia (reinicia cada año). Solo cuentas de emergencia.
    numero_emergencia: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    descuento: {
      type: DataTypes.DECIMAL(10,2)
    },
    solicitud_descuento: {
      type: DataTypes.INTEGER
    },
    // 0 = descuento en porcentaje, 1 = monto fijo en Q (ver utils/descuento).
    tipo_descuento: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    },
    subtotal: {
      type: DataTypes.DECIMAL(10,2),
      allowNull: false,
      defaultValue: 0
    },
    tipo: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1
    },
    //tipo: 1 - hospi; 2 - emergencia; 3 - Quirófano; 4 - Ambulatorio
    // Categoría del paciente para el corte: 'Hospitalización' | 'Emergencia' |
    // 'Ambulatorio' | 'Estudio de sueño' | 'Quimioterapia'. Se llena al asignar
    // habitación / reingreso / emergencia; NULL en cuentas viejas (fallback por costo).
    tipo_paciente: {
      type: DataTypes.STRING,
      allowNull: true,
    },
    id_expediente: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    created_by: {
      type: DataTypes.STRING,
    },
    updated_by: {
      type: DataTypes.STRING,
    },
  }, {
    sequelize,
    modelName: 'cuentas',
  });
  return cuenta;
};
