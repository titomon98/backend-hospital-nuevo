'use strict';
var Sequelize = require("sequelize");
const {
  Model
} = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class expediente extends Model {
    static associate(models) {
      expediente.hasMany(models.cuentas, {
        foreignKey: "id_expediente",
      });
      expediente.hasMany(models.recetas, {
        foreignKey: "id_expediente",
      });
      expediente.hasMany(models.seguros, {
        foreignKey: "id_expediente",
      });
      expediente.hasOne(models.habitaciones, {
        foreignKey: "ocupante",
      });
      expediente.belongsTo(models.medicos, {
        foreignKey: "id_medico"
      })
    }
  };
  expediente.init({
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    expediente: {
      type: DataTypes.STRING,
      allowNull: false
    },
    primer_ingreso: {
      type: DataTypes.DATEONLY,
      allowNull: false
    },
    nombres: {
      type: DataTypes.STRING,
      allowNull: false
    },
    apellidos: {
      type: DataTypes.STRING,
      allowNull: false
    },
    casada: {
      type: DataTypes.STRING,
    },
    nacimiento: {
      type: DataTypes.DATEONLY,
      allowNull: false
    },
    cui: {
      type: DataTypes.STRING,
      allowNull: false
    },
    nacionalidad: {
      type: DataTypes.STRING,
    },
    telefono: {
      type: DataTypes.STRING,
      allowNull: false
    },
    direccion: {
      type: DataTypes.STRING,
      allowNull: false
    },
    genero: {
      type: DataTypes.STRING,
    },
    //encargado
    nombre_encargado: {
      type: DataTypes.STRING,
      allowNull: false
    },
    contacto_encargado: {
      type: DataTypes.STRING,
      allowNull: false
    },
    cui_encargado: {
      type: DataTypes.STRING,
      allowNull: false
    },
    parentesco_encargado: {
      type: DataTypes.STRING,
    },
    edad_encargado: {
      type: DataTypes.STRING,
    },
    estado: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    //Estado 0 - fallecido
    //Estado 1 - ingresado en hospital
    //Estado 2 - egresado
    //Estado 3 - ingresado en quirofano
    //Estado 4 - ingresado en intensivo
    //Estado 5 - ingresado en emergencia
    //Estado 6 - desahuciado
    //Estado 7 - alta medica
    //Estado 8 - contraindicado
    //Estado 9 - referido
    //Estado 10 - expediente incompleto
    //Estado 91 - ingresado en hospital, cuenta parcial por pagar
    //Estado 93 - ingresado en quirofano, cuenta parcial por pagar
    //Estado 94 - ingresado en intensivo, cuenta parcial por pagar
    //Estado 95 - ingresado en emergencia, cuenta parcial por pagar
    solvencia: {
      type: DataTypes.INTEGER,
      defaultValue: 0,
    },
    // 1 = el paciente es de seguro (su deuda va a "Seguros por cobrar"); 0 = cuenta normal.
    // Se puede cambiar en cualquier momento desde el menú de expediente.
    es_seguro: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    //nuevos atributos
    estado_civil: {
      type: DataTypes.STRING
    },
    profesion: {
      type: DataTypes.STRING
    },
    nombre_padre: {
      type: DataTypes.STRING
    },
    nombre_madre: {
      type: DataTypes.STRING
    },
    lugar_nacimiento: {
      type: DataTypes.STRING
    },
    otras_hospitalizaciones: { // 'Sí' | 'No' (sale en el sumario)
      type: DataTypes.STRING(2)
    },
    estado_civil_encargado: {
      type: DataTypes.STRING
    },
    profesion_encargado: {
      type: DataTypes.STRING
    },
    direccion_encargado: {
      type: DataTypes.STRING
    },
    nombre_conyuge: {
      type: DataTypes.STRING
    },
    direccion_conyuge: {
      type: DataTypes.STRING
    },
    telefono_conyuge: {
      type: DataTypes.STRING
    },
    fecha_ingreso_reciente: {
      type: DataTypes.DATEONLY,
      allowNull: true
    },
    hora_ingreso_reciente: {
      type: DataTypes.TIME,
      allowNull: true
    },
    id_medico: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    created_by: {
      type: DataTypes.STRING,
    },
    updated_by: {
      type: DataTypes.STRING,
    },
    nit_factura: {
      type: DataTypes.STRING,
    },
    nombre_factura: {
      type: DataTypes.STRING,
    },
  }, {
    sequelize,
    modelName: 'expedientes',
  });
  return expediente;
};