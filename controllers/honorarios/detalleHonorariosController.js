'use strict';

const Sequelize = require('sequelize');
const db = require('../../models');
const DetalleHonorarios = db.detalle_honorarios; // Asegúrate de que el nombre es correcto
const Medico = db.medicos;
const Cuenta = db.cuentas;
const Op = db.Sequelize.Op;
const Expediente = db.expedientes;
const moment = require('moment');
const labExterno = require('../../utils/labExterno');

// ESTADOS DE DETALLE
// SIN PAGAR = 1
// PAGADO = 0
// Funciones auxiliares para paginación
const getPagingData = (data, page, limit) => {
  const { count: totalItems, rows: items } = data;
  const currentPage = page ? +page : 0;
  const totalPages = Math.ceil(totalItems / limit);
  return { totalItems, items, totalPages, currentPage };
};

const getPagination = (page, size) => {
  const limit = size ? +size : 10;
  const offset = page ? page * limit : 0;
  return { limit, offset };
};

module.exports = {
  async create(req, res) {

    console.log(req.body)

    const restarHoras = (fecha, horas) => {
      let nuevaFecha = new Date(fecha); // Crear una nueva instancia de fecha
      nuevaFecha.setHours(nuevaFecha.getHours() - horas);
      return nuevaFecha;
    };

    const idMedico = parseInt(req.body.id_medico, 10);
    if (isNaN(idMedico)) {
      return res.status(400).json({ msg: 'El id_medico debe ser un número entero' });
    }
    const monto = Number(req.body.total);
    // Q0 es valido (cortesia / medico tratante); negativo nunca.
    if (!Number.isFinite(monto) || monto < 0) {
      return res.status(400).json({ msg: 'El honorario no puede ser negativo' });
    }
    
    const cuentas = await Cuenta.findAll({
      where: {
          id: req.body.id_cuenta
      },
      order: [['createdAt', 'DESC']]
    })
    let cuentaSeleccionada = null;
    for (const cuenta of cuentas) {
      if (cuenta.dataValues.estado == 1) {
        cuentaSeleccionada = cuenta;
        break;
      }
    }
    if (!cuentaSeleccionada) {
      return res.status(400).json({ msg: 'No se encontró ninguna cuenta activa para este expediente' });
    }
    const id_cuenta = cuentaSeleccionada.dataValues.id
    let totalCuenta = cuentaSeleccionada.dataValues.total || 0;
    let nuevoTotal = (parseFloat(totalCuenta) + monto)

    const datos = {
      id_medico: idMedico,
      id_cuenta: id_cuenta,
      estado: 1,
      lugar: req.body.lugar,
      descripcion: req.body.descripcion || null,
      total: monto,
      createdAt: restarHoras(new Date(), 0),
      updatedAt: restarHoras(new Date(), 0),
      created_by: req.user?.user ?? req.body.user
    };

    const t = await db.sequelize.transaction();
    try {
      const nuevoDetalle = await DetalleHonorarios.create(datos, { transaction: t });
      await cuentaSeleccionada.update({ total: nuevoTotal}, { transaction: t });
      // Laboratorio externo: su % se cobra aparte como examen (utils/labExterno).
      await labExterno.agregarPorcentaje(nuevoDetalle, cuentaSeleccionada.id_expediente, datos.created_by, t);
      await t.commit();
      res.send(nuevoDetalle);
    } catch (error) {
      await t.rollback();
      console.log(error);
      return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
    }
  },

  async find(req, res) {
    const id = req.params.id;

    try {
      const detalle = await DetalleHonorarios.findByPk(id, { include: [Medico, Cuenta] });
      if (!detalle) {
        return res.status(400).json({ mensaje: 'Detalle de honorario no encontrado' });
      }
      res.status(200).send(detalle);
    } catch (error) {
      res.status(400).send(error);
    }
  },

  async getSearch(req, res) {
    const idCuenta = parseInt(req.query.search, 10); // Obtener el id_expediente de la consulta
    const page = parseInt(req.query.page, 10) || 1; // Página actual, con valor predeterminado de 1
    const pageSize = parseInt(req.query.pageSize, 10) || 10; // Tamaño de página, con valor predeterminado de 10

    try {
      const { count, rows } = await DetalleHonorarios.findAndCountAll({
        where: { id_cuenta: idCuenta , estado : 1 }, // Buscar por id_expediente
        include: [{ model: db.medicos, as: 'medico' }], 
        limit: pageSize,
        offset: (page - 1) * pageSize
      });
  
      if (rows.length > 0) {
        const totalPages = Math.ceil(count / pageSize);
        res.send({
          from: (page - 1) * pageSize + 1,
          to: (page - 1) * pageSize + rows.length,
          total: count,
          last_page: totalPages,
          data: rows
        });
      } else {
        res.status(400).json({ msg: 'No se encontró ninguna cuenta para este expediente' });
      }
    } catch (error) {
      console.error("Error en getSearch:", error);
      return res.status(500).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
    }
  },

  async list(req, res) {
    const getPagingData = (data, page, limit) => {
        const { count: totalItems, rows: referido } = data;
        const currentPage = page ? +page : 0;
        const totalPages = Math.ceil(totalItems / limit);
        return { totalItems, referido, totalPages, currentPage };
    };
    const getPagination = (page, size) => {
        const limit = size ? +size : 2;
        const offset = page ? page * limit : 0;
        return { limit, offset };
    };
    
    const { page = 1, size = 20, criterio = 'createdAt', order = 'DESC' , fechaDesde, fechaHasta} = req.query;
    const Page=req.query.page-1;
    const Size=req.query.limit;
    const Criterio = req.query.criterio;
    const Order = req.query.order;
    const FechaDesde = req.query.fechaDesde;
    const FechaHasta = req.query.fechaHasta; 
    const { limit, offset } = getPagination(Page, Size);

    try {
        const whereClause = {};

        if (FechaDesde && FechaHasta) {
            whereClause.createdAt = {
                [Op.between]: [
                    moment(FechaDesde).startOf('day').toDate(), 
                    moment(FechaHasta).endOf('day').toDate()
                ]
            };
        }
        const data = await DetalleHonorarios.findAndCountAll({
            include: [
                { 
                  model: Cuenta, 
                  attributes: ['numero'],
                  include: [
                    {
                      model: Expediente, 
                      attributes: ['nombres', 'apellidos']
                    }
                  ] 
                },
                { model: Medico, attributes: ['id', 'nombre'] }
            ],
            attributes: ['id', 'descripcion', 'total', 'createdAt', 'created_by', 'updated_by', 'estado'],
            order: [[Criterio, Order]], // Ordenamos por createdAt DESC
            limit,
            offset,
            where: whereClause 
        }); 
        const response = getPagingData(data, Page, limit);
        if (response.referido) {
            const dataResponse = response.referido.map(item => ({
                id: item.id,
                numero_cuenta: item.cuenta.numero,
                nombre_medico: item.medico.nombre,
                total: item.total,
                fecha_honorario: item.createdAt,
                nombre_completo: item.cuenta.expediente.nombres + ' ' + item.cuenta.expediente.apellidos,
                created_by: item.created_by,
                updated_by: item.updated_by,
                estado: item.estado
            }));

            response.referido = dataResponse;
        } else {
            // Manejar el caso en que response.referido es undefined
            response.referido = []; // O enviar una respuesta adecuada al frontend
        }
        res.send({total:response.totalItems,last_page:response.totalPages, current_page: Page+1, from:response.currentPage,to:response.totalPages,data:response.referido});
    } catch (error) {
        console.log(error);
        return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
    }
  },

  async deactivate(req, res) {
    const id_honorario = req.body.delete.id
    const responsable = req.body.delete.responsable

    const t = await db.sequelize.transaction();
    try {
      const honorario = await DetalleHonorarios.findByPk(id_honorario, { transaction: t });
      if (!honorario) { await t.rollback(); return res.status(404).json({ msg: 'Honorario no encontrado' }); }

      // Al crear el honorario se sumo su total a la cuenta; al eliminarlo hay que
      // restarlo. Solo si estaba activo (estado 1) para no restar dos veces.
      if (parseInt(honorario.estado) === 1) {
        const cuenta = await Cuenta.findByPk(honorario.id_cuenta, { transaction: t, lock: t.LOCK.UPDATE });
        if (cuenta) {
          const nuevoTotal = (parseFloat(cuenta.total) || 0) - (parseFloat(honorario.total) || 0);
          await cuenta.update({ total: Math.max(0, nuevoTotal).toFixed(2) }, { transaction: t });
        }
      }

      await honorario.update({ estado: 100, updated_by: responsable }, { transaction: t });
      await labExterno.quitarPorcentaje(honorario.id, responsable, t);
      await t.commit();
      return res.send('Honorario eliminado correctamente')
    } catch (error) {
      await t.rollback();
      console.log(error);
      return res.status(400).json({ msg: 'Ha ocurrido un error al eliminar el honorario' });
    }
  },

  async updateTotal(req, res) {
    const { id, total, updated_by } = req.body;
    // Descripcion opcional (p. ej. cambiar a 'Cortesía'); vacia no pisa la actual.
    const descripcion = typeof req.body.descripcion === 'string' ? req.body.descripcion.trim() : '';

    if (!id || total === undefined || total === null) {
      return res.status(400).json({ msg: 'Se requiere el id y el nuevo total' });
    }

    const nuevoTotal = parseFloat(total);
    if (isNaN(nuevoTotal) || nuevoTotal < 0) {
      return res.status(400).json({ msg: 'El total debe ser un número válido mayor o igual a cero' });
    }

    try {
      const detalle = await DetalleHonorarios.findByPk(id, {
        include: [{ model: Cuenta }]
      });

      if (!detalle) {
        return res.status(404).json({ msg: 'Detalle de honorario no encontrado' });
      }

      const totalAnterior = parseFloat(detalle.total);
      const diferencia = nuevoTotal - totalAnterior;

      const cuenta = await Cuenta.findByPk(detalle.id_cuenta);
      if (!cuenta) {
        return res.status(404).json({ msg: 'Cuenta asociada no encontrada' });
      }

      const totalCuentaActualizado = parseFloat(cuenta.total) + diferencia;

      const usuario = req.user?.user ?? updated_by ?? null;
      await db.sequelize.transaction(async (t) => {
        await detalle.update({ total: nuevoTotal, ...(descripcion ? { descripcion } : {}), updated_by: usuario }, { transaction: t });
        await cuenta.update({ total: totalCuentaActualizado }, { transaction: t });
        // Laboratorio externo: su % sigue al nuevo monto.
        if (diferencia !== 0) await labExterno.recalcularPorcentaje(detalle, cuenta.id_expediente, usuario, t);
      });

      return res.status(200).json({ msg: 'Honorario actualizado correctamente', total: nuevoTotal });
    } catch (error) {
      console.log(error);
      return res.status(500).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
    }
  },
};
