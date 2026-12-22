'use strict'
const Sequelize     = require('sequelize');
const db = require("../../models");
const Movimiento = db.detalle_consumo_quirugicos;
const Quirurgico = db.quirurgicos;
const Presentacion = db.presentaciones;
const Cuenta = db.cuentas;
const Expediente = db.expedientes;
const Op = db.Sequelize.Op;
const moment = require('moment');
const { ordenarConsumos, filtroArea } = require('../../utils/ordenarConsumos');
const { crearPedidoAutomatico } = require('../enfermeria/pedidosController');
const { eliminarPaqueteDeCuenta } = require('./paquetesController');

module.exports = {
    async get(req, res) {
        try {
          const id = req.params.id;
          const area = req.params.area
          const page = parseInt(req.query.page) || 1;
          const size = parseInt(req.query.limit) || 20;
          let criterio = req.query.criterio || 'id';
          const order = req.query.order || 'ASC';

          let orderConfig;
          if (criterio === "total" || criterio === "cantidad" || criterio === "descripcion") {
            orderConfig = [[criterio, order]];
          } else if (criterio === "quirurgico.nombre" || criterio === "nombre") {
            orderConfig = [[Quirurgico, 'nombre', order]];
          } else {
            // Por defecto (o al ordenar por fecha) se ordena por el consumo en el
            // orden en que se ingresó, no por la fecha del producto del catálogo.
            orderConfig = [['id', order]];
          }
      
          // --- Helpers ---
          const getPagination = (page, size) => {
            const limit = size;
            const offset = (page - 1) * limit;
            return { limit, offset };
          };
      
          const getPagingData = (data, page, limit) => {
            const { count: totalItems, rows: referido } = data;
            const totalPages = Math.ceil(totalItems / limit);
            return {
              totalItems,
              referido,
              totalPages,
              currentPage: page
            };
          };
      
          const { limit, offset } = getPagination(page, size);
          const condition = {
            [Op.and]: [
              { id_cuenta: id },
              filtroArea(req),
              { estado: { [Op.eq]: 1 } }
            ]
          };
      
          const data = await Movimiento.findAndCountAll({
            include: {
              model: Quirurgico,
              // LEFT JOIN: los cargos de paquete no tienen id_quirurgico y deben
              // seguir apareciendo en la lista de consumos quirurgicos.
              required: false,
              include: [{
                model: Presentacion,
                attributes: ['nombre']
              }]
            },
            where: condition,
            order: orderConfig,
            limit,
            offset
          });
      
          const response = getPagingData(data, page, limit);
      
          // --- Formatear fechas ---
          const formattedData = await ordenarConsumos(data.rows.map(item => {
            const plainItem = item.get({ plain: true });
            // 📘 Formatear cantidad: quitar .00 o .0 si no hay decimales significativos
            if (plainItem.cantidad !== undefined && plainItem.cantidad !== null) {
              const parsed = parseFloat(plainItem.cantidad);
              plainItem.cantidad =
                Number.isInteger(parsed) ? parsed.toString() : parsed.toFixed(2);
            }

            // Cargo de paquete u "Otros": no tiene quirurgico asociado; mostrar el
            // nombre (tomado de la descripcion) en la columna de producto.
            if (!plainItem.quirurgico) {
              const nombrePaquete = (plainItem.descripcion || '').split(' En el area de')[0];
              plainItem.quirurgico = { nombre: nombrePaquete };
            }

            if (plainItem.descripcion) {
                plainItem.descripcion = plainItem.descripcion
                  .trim()
                  .split(/\s+/)
                  .pop();
              }
          
            // 📘 Formatear fechas
            plainItem.createdAt = plainItem.createdAt
              ? moment.utc(plainItem.createdAt).format('DD/MM/YYYY HH:mm')
              : null;
            plainItem.updatedAt = plainItem.updatedAt
              ? moment.utc(plainItem.updatedAt).format('DD/MM/YYYY HH:mm')
              : null;
          
            return plainItem;
          }), 'id_quirurgico', 'quirurgico', req.query);
      
          // --- Respuesta final coherente ---
          res.json({
            total: response.totalItems,
            per_page: limit,
            last_page: response.totalPages,
            current_page: response.currentPage,
            from: offset + 1,
            to: offset + formattedData.length,
            data: formattedData
          });
        } catch (error) {
          console.error(error);
          return res.status(400).json({
            msg: 'Ha ocurrido un error, por favor intente más tarde',
            error: error.message
          });
        }
    },
    
    async create(req, res) {
        const restarHoras = (fecha, horas) => {
            let nuevaFecha = new Date(fecha); // Crear una nueva instancia de fecha
            nuevaFecha.setHours(nuevaFecha.getHours() - horas);
            return nuevaFecha;
          };

        const cuentas = await Cuenta.findAll({
            where: {
                id: req.body.form.id_cuenta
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
          const numero_cuenta = cuentaSeleccionada.dataValues.numero
          let totalCuenta = cuentaSeleccionada.dataValues.total || 0
          let Total;
          let nuevoTotal;
        
          console.log(req.body.form.movimiento)
        let form = req.body.form
        let descripcion;

        if (form.movimiento === 'SALIDAQ') {
            descripcion = 'Consumo de insumos quirúrgicos por la cuenta ' + numero_cuenta + ' En el area de Quirofano'
        } else if (form.movimiento === 'SALIDAH') {
            descripcion = 'Consumo de insumos quirúrgicos por la cuenta ' + numero_cuenta + ' En el area de Hospitalizacion'
        } else if (form.movimiento === 'SALIDAI'){
            descripcion = 'Consumo de insumos quirúrgicos por la cuenta ' + numero_cuenta + ' En el area de Intensivo'
        } else if (form.movimiento === 'SALIDAE'){
            descripcion = 'Consumo de insumos quirúrgicos por la cuenta ' + numero_cuenta + ' En el area de Emergencia'
        }
        // Descontar de la existencia del area correspondiente, no de la general.
        // SALIDAQ = Quirofano; SALIDAH/SALIDAI/SALIDAE = Farmacia.
        const columnaExistencia = form.movimiento === 'SALIDAQ'
            ? 'existencia_actual_quirofano'
            : 'existencia_actual_farmacia'

        Total = (parseFloat(form.cantidad) * parseFloat(form.precio_venta))
        console.dir(form)
        nuevoTotal = (parseFloat(totalCuenta) + parseFloat(Total))
        await cuentaSeleccionada.update({ total: nuevoTotal});
        console.log("El usuario es: " + form.user)
        const datos = {
            id_quirurgico: form.id_medicamento,
            descripcion: descripcion,
            cantidad: parseFloat(form.cantidad),
            precio_venta: parseFloat(form.precio_venta).toFixed(2),
            total: parseFloat(Total).toFixed(2),
            estado: 1,
            id_cuenta: id_cuenta,
            createdAt: restarHoras(new Date(), 6),
            updatedAt: restarHoras(new Date(), 6),
            created_by: form.user
        };
        // Los productos NO INVENTARIADOS no descuentan existencia.
        if (form.inventariado !== 'NO INVENTARIADO') {
            Quirurgico.decrement(columnaExistencia, {
                by: parseInt(form.cantidad),
                where: { id: form.id_medicamento }
            })
            // Solo los inventariados generan pedido automatico de reposicion a
            // farmacia (los NO INVENTARIADOS no tienen existencia que reponer).
            try {
                const producto = await Quirurgico.findByPk(form.id_medicamento)
                await crearPedidoAutomatico({
                    // id_usuario del pedido es INTEGER; form.user es el nombre de
                    // usuario (string). El id numerico viene del token (req.user.user_id).
                    id_usuario: req.user ? req.user.user_id : null,
                    movimiento: form.movimiento,
                    cantidad: form.cantidad,
                    detalleItem: {
                        is_quirurgico: true,
                        id_quirurgico: form.id_medicamento,
                        cantidad: form.cantidad,
                        nombre: (producto && producto.nombre) ? producto.nombre : descripcion
                    }
                })
            } catch (e) {
                console.log('Error creando pedido automatico:', e)
            }
        }
        Movimiento.create(datos)
        .then(tipo => {
            
            res.send(tipo);
        })
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
                    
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
            const data = await Movimiento.findAndCountAll({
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
                    { model: Quirurgico, attributes: ['id', 'nombre'] }
                ],
                attributes: ['id', 'descripcion', 'cantidad', 'createdAt', 'created_by', 'updated_by', 'reviewed_by', 'estado'],
                order: [[Criterio, Order]], // Ordenamos por createdAt DESC
                limit,
                offset,
                where: whereClause 
            }); 
    
            const response = getPagingData(data, Page, limit);
            if (response.referido) {
                const dataResponse = response.referido.map(item => ({
                    id: item.id,
                    quirurgico_id: item.quirurgico?.id ?? null,
                    numero_cuenta: item.cuenta?.numero ?? '',
                    nombre_material: item.quirurgico?.nombre ?? ((item.descripcion || '').split(' En el area de')[0] || 'Paquete'),
                    cantidad: item.cantidad,
                    fecha_consumo: item.createdAt,
                    nombre_completo: `${item.cuenta?.expediente?.nombres ?? ''} ${item.cuenta?.expediente?.apellidos ?? ''}`.trim(),
                    created_by: item.created_by,
                    updated_by: item.updated_by,
                    reviewed_by: item.reviewed_by,
                    estado: item.estado
                }));
    
                response.referido = dataResponse;
            } else {
                response.referido = [];
            }
            res.send({total:response.totalItems,last_page:response.totalPages, current_page: Page+1, from:response.currentPage,to:response.totalPages,data:response.referido});
        } catch (error) {
            console.log(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

    async deactivate(req, res) {
      const id_consumo = req.body.delete.id
      const quirurgico_id = req.body.delete.quirurgico_id
      const cantidad_eliminada = req.body.delete.cantidad
      const responsable = req.body.delete.responsable

      // La fila de un paquete no tiene quirurgico: se elimina el paquete completo
      // (esa aplicacion, con sus consumos).
      const fila = await Movimiento.findByPk(id_consumo);
      if (fila && fila.id_paquete && !fila.id_quirurgico) {
        try {
          const r = await eliminarPaqueteDeCuenta(fila.id, responsable);
          return res.send(`Paquete eliminado junto con ${r.eliminados} consumo(s)`);
        } catch (e) {
          console.log(e);
          return res.status(e.status || 400).json({ msg: e.status ? e.message : 'No se pudo eliminar el paquete' });
        }
      }

      // "Otros" (cargo manual sin producto): solo se anula.
      if (fila && !fila.id_quirurgico) {
        await fila.update({ estado: 0, updated_by: responsable });
        return res.send('Consumo eliminado correctamente');
      }

      const medicamento = await Quirurgico.findByPk(quirurgico_id);
      if (!medicamento) {
        return res.send('El medicamento no existe');
      }

      const movimiento = await Movimiento.findByPk(id_consumo);
      // Devolver a la misma existencia (por area) de la que se desconto.
      if (medicamento.inventariado === "INVENTARIADO"){
        const columnaExistencia = (movimiento.descripcion || '').includes('Quirofano')
          ? 'existencia_actual_quirofano'
          : 'existencia_actual_farmacia'
        await medicamento.increment(columnaExistencia, { by: parseInt(cantidad_eliminada) })
      }

      movimiento.estado = 0
      movimiento.updated_by = responsable
      await movimiento.save();

      return res.send('Consumo eliminado correctamente')
    },

    async review(req, res) {
      const id_consumo = req.body.delete.id
      const responsable = req.body.delete.responsable

      const movimiento = await Movimiento.findByPk(id_consumo);
      movimiento.reviewed_by = responsable
      await movimiento.save();

      return res.send('Consumo revisado correctamente')
    } 
}