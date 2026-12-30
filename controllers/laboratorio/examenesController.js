'use strict'
const Sequelize     = require('sequelize');
const db = require("../../models");
const Examenes = db.examenes_realizados;
const ExamenAlmacenado = db.examenes_almacenados;
const Encargado = db.encargados;
const Expediente = db.expedientes;
const Cuenta = db.lab_cuentas;
const Asueto = db.asuetos

const Op = db.Sequelize.Op;
const moment = require('moment');
const { labsDeAdmision } = require('../caja/consumosController');
const { numeroLaboratorio } = require('../../utils/numeroExpediente');

// Condicion extra (o {}) para no ofrecer examenes de tipos desactivados; tipo_examen NULL si se ofrece.
const sinTiposInactivos = async () => {
  const nombres = (await db.tipo_examenes.findAll({ where: { estado: 0 }, attributes: ['nombre'] })).map((x) => x.nombre);
  return nombres.length ? { [Op.and]: [{ [Op.or]: [{ tipo_examen: null }, { tipo_examen: { [Op.notIn]: nombres } }] }] } : {};
};

// Precio que paga el paciente: el recargo (fuera de horario / asueto) reemplaza al normal.
// Ya no se suma la comision del laboratorio externo: laboratorio registra a mano lo que
// se le paga al otro laboratorio (en honorarios).
const precioCobro = (ea, recargo) => {
  const base = parseFloat((recargo && ea.precio_sobrecargo) || ea.precio_normal) || 0;
  return Math.round(base * 100) / 100;
};

// % de comision por nombre de tipo de examen (laboratorio); 0 = propio.
const comisiones = async (t) => {
  const tipos = await db.tipo_examenes.findAll({ attributes: ['nombre', 'comision'], transaction: t });
  return (ea) => parseFloat((tipos.find((x) => x.nombre === ea.tipo_examen) || {}).comision) || 0;
};

// Fuera de horario (hora de Guatemala): de 7:00 PM a 6:59 AM cualquier dia, sabado despues de
// la 1:00 PM, domingo todo el dia o asueto: se usa precio_sobrecargo.
// fecha: la de realizacion del examen (por defecto, ahora).
const fueraDeHorario = (gt) => gt.getHours() >= 19 || gt.getHours() < 7
  || gt.getDay() === 0 || (gt.getDay() === 6 && gt.getHours() >= 13);
async function usaRecargo(fecha = new Date()) {
  const gt = new Date(fecha.toLocaleString('en-US', { timeZone: 'America/Guatemala' }));
  return fueraDeHorario(gt) || esAsueto(fecha);
}

// 'YYYY-MM-DDTHH:mm' en hora de Guatemala -> Date; null si no viene o no es valida.
const fechaGT = (v) => {
  if (!v) return null;
  const d = new Date(`${String(v).slice(0, 16)}:00-06:00`);
  return isNaN(d) ? null : d;
};
// Solo Gerencia (hospital 1, laboratorio 2) indica la fecha y hora de realizacion.
const ROLES_FECHA_REALIZACION = [1, 2];

// Hoy (hora de Guatemala) es asueto: la fecha exacta o un asueto perpetuo con el mismo dia y mes.
async function esAsueto(fecha) {
  const [anio, mes, dia] = fecha.toLocaleDateString('en-CA', { timeZone: 'America/Guatemala' }).split('-');
  return !!(await Asueto.findOne({
    where: {
      estado: 1,
      [Op.or]: [
        { fecha: `${anio}-${mes}-${dia}` },
        {
          perpetuo: true,
          [Op.and]: [
            db.sequelize.where(db.sequelize.fn('MONTH', db.sequelize.col('fecha')), +mes),
            db.sequelize.where(db.sequelize.fn('DAY', db.sequelize.col('fecha')), +dia)
          ]
        }
      ]
    }
  }));
}

module.exports = {

    async create(req, res) {
      /* ESTADOS DE EXAMEN
      En progreso = 1
      Pagado = 2
      Con resultados = 3
      Anulado = 4
      */
      
      const restarHoras = (fecha, horas) => {
        let nuevaFecha = new Date(fecha);
        nuevaFecha.setHours(nuevaFecha.getHours() - horas);
        return nuevaFecha;
      }

      let form = req.body.form;
      const usuario = req.user?.user ?? req.body.user;
      const esExterno = form.examenExterior == true || form.examenExterior == 'true';
      const esNuevo = form.NewExpediente == true || form.NewExpediente == 'true';
      const comisionNombre = (form.comision && typeof form.comision === 'object')
        ? (form.comision.nombre ?? null)
        : (form.comision || null);

      // Examen ingresado tarde: Gerencia indica cuando se realizo y el precio
      // (normal / extraordinario) se calcula con esa fecha.
      const fechaRealizacion = fechaGT(form.fecha_realizacion);
      if (form.fecha_realizacion) {
        if (!ROLES_FECHA_REALIZACION.includes(Number(req.user?.id_tipo_usuario))) {
          return res.status(403).json({ msg: 'Solo Gerencia puede indicar la fecha y hora de realización' });
        }
        if (!fechaRealizacion || fechaRealizacion > new Date()) {
          return res.status(400).json({ msg: 'La fecha y hora de realización no es válida (no puede ser futura)' });
        }
      }

      const t = await db.sequelize.transaction();
      try {
        const examenesAlmacenados = await ExamenAlmacenado.findAll({
          where: { id: form.id_examenes_almacenados, estado: 1 },
          transaction: t,
        });
        // Se guardan en el orden en que se seleccionaron (findAll los trae por id del catalogo).
        const ordenPedido = [].concat(form.id_examenes_almacenados ?? []).map(Number);
        examenesAlmacenados.sort((a, b) => ordenPedido.indexOf(a.id) - ordenPedido.indexOf(b.id));
        // % de comision del hospital segun el laboratorio (tipo de examen); 0 = propio.
        const comisionDe = await comisiones(t);
        const recargo = await usaRecargo(fechaRealizacion || new Date());
        const pedidos = new Set([].concat(form.id_examenes_almacenados ?? []).map(Number));
        if (!examenesAlmacenados.length || examenesAlmacenados.length !== pedidos.size) {
          await t.rollback();
          return res.status(400).json({ msg: 'Alguno de los exámenes seleccionados no existe o está inactivo' });
        }

        // 1) Resolver el expediente: existente (agendado desde enfermería/caja) o
        //    nuevo (paciente que ingresa directo en laboratorio).
        let id_expediente = form.id_expediente;
        let nombreExpediente = form.nombre;
        if (esNuevo) {
          // Fechas de negocio en GT-6, igual que en el resto del sistema.
          const ahoraGT = restarHoras(new Date(), 6);
          const expediente = await Expediente.create({
            nombres: form.nombre,
            apellidos: form.apellido,
            expediente: 'INGRESO EN LABORATORIO',
            primer_ingreso: ahoraGT,
            fecha_ingreso_reciente: ahoraGT,
            hora_ingreso_reciente: ahoraGT,
            nacimiento: '0001-01-01',
            cui: form.cui,
            telefono: form.whatsapp,
            direccion: 'INGRESO EN LABORATORIO',
            nombre_encargado: 'INGRESO EN LABORATORIO',
            contacto_encargado: 'INGRESO EN LABORATORIO',
            cui_encargado: 'INGRESO EN LABORATORIO',
            direccion_encargado: 'INGRESO EN LABORATORIO',
            estado: 11,
            created_by: usuario,
            updated_by: usuario,
          }, { transaction: t });
          id_expediente = expediente.id;
          nombreExpediente = `${form.nombre} ${form.apellido}`;
        }

        // 2) Cuenta de laboratorio. Todo se cobra, también lo que se envía a otro laboratorio.
        //    Si el paciente ya tiene una cuenta abierta sin pagos ni descuento en tramite,
        //    los examenes se agregan ahi (antes cada ingreso abria otra cuenta).
        // Total calculado aqui (no el del front): asi coincide con el precio que se guarda.
        const totalCuenta = Math.round(examenesAlmacenados.reduce((a, ea) => a + precioCobro(ea, recargo), 0) * 100) / 100;
        const abierta = esNuevo ? null : await Cuenta.findOne({
          where: { id_expediente, estado: 1, total_pagado: 0, solicitud_descuento: 3 },
          order: [['id', 'DESC']],
          transaction: t,
          lock: t.LOCK.UPDATE,
        });
        if (abierta) {
          const suma = parseFloat(totalCuenta) || 0;
          await abierta.update({
            total: (parseFloat(abierta.total) || 0) + suma,
            pendiente_de_pago: (parseFloat(abierta.pendiente_de_pago) || 0) + suma,
            updated_by: usuario,
          }, { transaction: t });
        }
        const cuentaCreada = abierta || await Cuenta.create({
          numero: 1,
          total: totalCuenta,
          estado: 1,
          total_pagado: 0,
          pendiente_de_pago: totalCuenta,
          id_expediente,
          fecha_corte: null,
          descuento: 0,
          solicitud_descuento: 3,
          subtotal: 0,
          created_by: usuario,
          updated_by: usuario,
        }, { transaction: t });
        await cuentaCreada.update({ numero: cuentaCreada.id }, { transaction: t });

        // 3) Un examen realizado por cada examen almacenado seleccionado.
        //    Externo (casilla, o tipo de un laboratorio con comisión): se cobra igual,
        //    pero no lleva resultados en el sistema.
        const examenesCreados = await Promise.all(
          examenesAlmacenados.map((examenAlmacenado) => Examenes.create({
            expediente: nombreExpediente,
            edad: form.edad,
            cui: form.cui,
            comision: comisionNombre,
            total: precioCobro(examenAlmacenado, recargo),
            correo: form.correo,
            whatsapp: form.whatsapp,
            numero_muestra: form.numero_muestra,
            referido: form.referido,
            nombre_factura: form.factura,
            nit: form.nit,
            id_encargado: form.id_encargado?.id || null,
            pagado: 0,
            por_pagar: precioCobro(examenAlmacenado, recargo),
            comision_porcentaje: 0, // sin calculo de comision
            externo: esExterno || comisionDe(examenAlmacenado) > 0,
            id_examenes_almacenados: examenAlmacenado.id,
            estado: 1,
            fecha_realizacion: fechaRealizacion,
            id_cuenta: cuentaCreada.id,
            id_lab_cuentas: cuentaCreada.id,
            created_by: usuario,
            updated_by: usuario,
          }, { transaction: t }))
        );

        await t.commit();
        if (esNuevo) await numeroLaboratorio(id_expediente).catch(err => console.error(err));
        return res.send(examenesCreados);
      } catch (error) {
        await t.rollback();
        console.error('Error al crear el examen:', error);
        return res.status(500).json({ msg: 'Error al crear el examen' });
      }
      

    },

    async getsearchExaAlmacenados(req, res) {
        const busqueda = req.query.search;
        // Solo exámenes activos del catálogo.
        const condition = busqueda ? {
          [Op.or]: [{ nombre: { [Op.like]: `%${busqueda}%` } }, { tipo_examen: { [Op.like]: `%${busqueda}%` } }],
          estado: 1
        } : { estado: 1 };
        Object.assign(condition, await sinTiposInactivos());
      
        
      const shouldUseSurcharge = await usaRecargo(fechaGT(req.query.fecha) || new Date());

        try {
          const data = await ExamenAlmacenado.findAll({ where: condition });
          //MODIFICAR PRECIO EN BASE A CONDICIONES
          const modifiedData = data.map((examen) => {
            const examenData = examen.toJSON()
            examenData.precio_normal = precioCobro(examenData, shouldUseSurcharge)
            return examenData
          });
          res.send(modifiedData);
        } catch (error) {
          console.error(error);
          res.status(500).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

    async getsearchExaAlmacenadosBuscar(req, res) {
      const busqueda = req.query.search;
      const page = parseInt(req.query.page) || 1; 
      const limit = parseInt(req.query.limit) || 10;
    
      // Solo exámenes activos del catálogo.
      const condition = busqueda ? {
        [Op.or]: [{ nombre: { [Op.like]: `%${busqueda}%` } }, { tipo_examen: { [Op.like]: `%${busqueda}%` } }],
        estado: 1
      } : { estado: 1 };
      Object.assign(condition, await sinTiposInactivos());

      const shouldUseSurcharge = await usaRecargo(fechaGT(req.query.fecha) || new Date());

      try {
        const { count, rows: data } = await ExamenAlmacenado.findAndCountAll({ 
          where: condition,
          limit: limit,
          offset: (page - 1) * limit 
        });

        //MODIFICAR PRECIO EN BASE A CONDICIONES
        const modifiedData = data.map((examen) => {
          const examenData = examen.toJSON()
          examenData.precio_normal = precioCobro(examenData, shouldUseSurcharge)
          return examenData
        });
            
        res.json({
          data: modifiedData,
          currentPage: page,
          total: count,
          perPage: limit
        }); 
      } catch (error) {
        console.error(error);
        res.status(500).json({ 
          msg: 'Ha ocurrido un error, por favor intente más tarde',
          error: error.message 
        });
      }
    },    
      
    async getsearchEncargado(req, res) {
        const busqueda = req.query.search;
        const condition = busqueda ? { 
          nombres: { [Op.like]: `%${busqueda}%` }, estado: 1
        } : { estado: 1 };
      
        try {
          const data = await Encargado.findAll({ where: condition });
          res.send(data);
        } catch (error) {
          console.error(error);
          res.status(500).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },
      
    async getsearchExpediente(req, res) {
        const busqueda = req.query.search;
        const condition = busqueda ? { 
          nombre: { [Op.like]: `%${busqueda}%` }  // Cambio a Op.like y nombres (plural)
        } : null;
      
        try {
          const data = await Expediente.findAll({ where: condition });
          res.send(data);
        } catch (error) {
          console.error(error);
          res.status(500).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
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
        
        const { page = 1, size = 5, criterio = 'createdAt', order = 'DESC' , fechaDesde, fechaHasta} = req.query;
        const Page=req.query.page-1;
        const Size=req.query.limit;
        const Criterio = req.query.criterio;
        const Order = req.query.order;
        const FechaDesde = req.query.fechaDesde;
        const FechaHasta = req.query.fechaHasta; 
        const { limit, offset } = getPagination(Page, Size);
    
        try {
            const whereClause = {
              estado: { [Op.in]: [1] }
            };

            if (FechaDesde && FechaHasta) {
                whereClause.createdAt = {
                    [Op.between]: [
                        moment(FechaDesde).startOf('day').toDate(), 
                        moment(FechaHasta).endOf('day').toDate()
                    ]
                };
            }
            const data = await Examenes.findAndCountAll({
                include: [
                    { model: ExamenAlmacenado, attributes: ['nombre'] },
                    { model: Encargado, attributes: ['nombres'] }
                ],
                attributes: [
                  'id',
                  'expediente',
                  'edad',
                  'cui', 
                  'comision',
                  'total',
                  'correo', 
                  'whatsapp',
                  'numero_muestra',
                  'referido',
                  'pagado',
                  'por_pagar',
                  'id_examenes_almacenados',
                  'createdAt'],
                order: [['numero_muestra', 'DESC']], // Ordenamos por createdAt DESC
                limit,
                offset,
                where: whereClause 
            }); 
    
            const response = getPagingData(data, Page, limit);
    
            if (response.referido) {
                const dataResponse = response.referido.map(item => ({
                    id: item.id,
                    nombre : item.expediente,
                    edad: item.edad,
                    cui : item.cui,
                    comision : item.comision,
                    total : item.total,
                    correo : item.correo,
                    whatsapp : item.whatsapp,
                    numero_muestra : item.numero_muestra,
                    referido : item.referido,
                    nombre_encargago: item.encargado?.nombres || 'Sin Encargado',
                    pagado : item.pagado,
                    por_pagar : item.por_pagar,
                    id_examenes_almacenados : item.id_examenes_almacenados,
                    nombre_examen: item.examenes_almacenado.nombre,
                    fecha_hora: item.createdAt,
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

    async list2(req, res) {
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
      
      const { page = 1, size = 5, criterio = 'createdAt', order = 'DESC' , fechaDesde, fechaHasta} = req.query;
      const Page=req.query.page-1;
      const Size=req.query.limit;
      const Criterio = req.query.criterio;
      const Order = req.query.order;
      const FechaDesde = req.query.fechaDesde;
      const FechaHasta = req.query.fechaHasta; 
      const { limit, offset } = getPagination(Page, Size);
  
      try {
          // Pagados y pendientes de resultado; los externos no llevan resultados.
          const whereClause = {
            estado: { [Op.in]: [2] },
            externo: false
          };

          if (FechaDesde && FechaHasta) {
              whereClause.createdAt = {
                  [Op.between]: [
                      moment(FechaDesde).startOf('day').toDate(), 
                      moment(FechaHasta).endOf('day').toDate()
                  ]
              };
          }
          const data = await Examenes.findAndCountAll({
              include: [
                  { model: ExamenAlmacenado, attributes: ['nombre'] },
                  { model: Encargado, attributes: ['nombres'] }
              ],
              attributes: [
                'id',
                'expediente',
                'edad',
                'cui', 
                'comision',
                'total',
                'correo', 
                'whatsapp',
                'numero_muestra',
                'referido',
                'pagado',
                'por_pagar',
                'id_examenes_almacenados',
                'createdAt'],
              order: [[Criterio, Order]], // Ordenamos por createdAt DESC
              limit,
              offset,
              where: whereClause 
          }); 
  
          const response = getPagingData(data, Page, limit);
  
          if (response.referido) {
              const dataResponse = response.referido.map(item => ({
                  id: item.id,
                  nombre : item.expediente,
                  edad: item.edad,
                  cui : item.cui,
                  comision : item.comision,
                  total : item.total,
                  correo : item.correo,
                  whatsapp : item.whatsapp,
                  numero_muestra : item.numero_muestra,
                  referido : item.referido,
                  nombre_encargago: item.encargado?.nombres || 'Sin Encargado',
                  pagado : item.pagado,
                  por_pagar : item.por_pagar,
                  id_examenes_almacenados : item.id_examenes_almacenados,
                  nombre_examen: item.examenes_almacenado.nombre,
                  fecha_hora: item.createdAt,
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
    
    async list3(req, res) {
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
      
      const { page = 1, size = 5, criterio = 'createdAt', order = 'DESC' , fechaDesde, fechaHasta} = req.query;
      const Page=req.query.page-1;
      const Size=req.query.limit;
      const Criterio = req.query.criterio;
      const Order = req.query.order;
      const FechaDesde = req.query.fechaDesde;
      const FechaHasta = req.query.fechaHasta; 
      const { limit, offset } = getPagination(Page, Size);

      try {
          const whereClause = {
            estado: { [Op.in]: [3] }
          };

          if (FechaDesde && FechaHasta) {
              whereClause.createdAt = {
                  [Op.between]: [
                      moment(FechaDesde).startOf('day').toDate(), 
                      moment(FechaHasta).endOf('day').toDate()
                  ]
              };
          }
          const data = await Examenes.findAndCountAll({
              include: [
                  { model: ExamenAlmacenado, attributes: ['nombre'] },
                  { model: Encargado, attributes: ['nombres'] }
              ],
              attributes: [
                'id',
                'expediente',
                'edad',
                'cui', 
                'comision',
                'total',
                'correo', 
                'whatsapp',
                'numero_muestra',
                'referido',
                'pagado',
                'por_pagar',
                'id_examenes_almacenados',
                'createdAt'],
              order: [[Criterio, Order]], // Ordenamos por createdAt DESC
              limit,
              offset,
              where: whereClause 
          }); 

          const response = getPagingData(data, Page, limit);

          if (response.referido) {
              const dataResponse = response.referido.map(item => ({
                  id: item.id,
                  nombre : item.expediente,
                  edad: item.edad,
                  cui : item.cui,
                  comision : item.comision,
                  total : item.total,
                  correo : item.correo,
                  whatsapp : item.whatsapp,
                  numero_muestra : item.numero_muestra,
                  referido : item.referido,
                  nombre_encargago: item.encargado?.nombres || 'Sin Encargado',
                  pagado : item.pagado,
                  por_pagar : item.por_pagar,
                  id_examenes_almacenados : item.id_examenes_almacenados,
                  nombre_examen: item.examenes_almacenado.nombre,
                  fecha_hora: item.createdAt,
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

    async listCui(req, res) {
      try {
        const { id } = req.params;

        if (!id) {
          return res.status(400).json({ msg: 'El parámetro id_expediente es requerido.' });
        }
        // Solo los laboratorios de la admision actual (los mismos que se cobran en la cuenta),
        // no los de ingresos anteriores del paciente.
        const cuenta = { rows: await labsDeAdmision(id) };

        if (!cuenta.rows || cuenta.rows.length === 0) {
          // Sin cuenta de laboratorio: el paciente no tiene exámenes. Devolver lista vacía
          // (no 404) para que el front limpie y no queden los del paciente anterior.
          return res.status(200).json([]);
        }
        let dataResponse = [];

        // Recorremos todas las cuentas encontradas
        for (const cta of cuenta.rows) {
          const examenes = await Examenes.findAll({
            where: {
              id_lab_cuentas: cta.id
            },
            include: [
              { model: ExamenAlmacenado, attributes: ['nombre', 'tipo_examen'] },
              { model: Encargado, attributes: ['nombres'] }
            ],
            attributes: [
              'id',
              'expediente',
              'edad',
              'cui',
              'comision',
              'total',
              'correo',
              'whatsapp',
              'numero_muestra',
              'referido',
              'pagado',
              'por_pagar',
              'created_by',
              'createdAt',
              'estado',
              'revision',
              'revisado_por',
              'revisado_at',
              'fecha_realizacion'
            ]
          });
          // Mapeamos los resultados de cada examen y los agregamos al arreglo general
          const examenesFormateados = examenes.map(item => ({
            id: item.id,
            nombre: item.expediente,
            edad: item.edad,
            cui: item.cui,
            total: item.total,
            whatsapp: item.whatsapp,
            numero_muestra: item.numero_muestra,
            nombre_encargado: item.encargado?.nombres || 'Sin Encargado',
            pagado: item.pagado,
            por_pagar: item.por_pagar,
            nombre_examen: item.examenes_almacenado?.nombre || 'Sin Examen',
            tipo_examen: item.examenes_almacenado?.tipo_examen || '',
            referido: item.referido,
            // Médico seleccionado al ingresar el examen; si no aplica, el referido.
            medico: (item.comision && item.comision !== 'NO APLICA') ? item.comision : (item.referido || ''),
            fecha_hora: item.createdAt,
            created_by: item.created_by,
            estado: item.estado,
            revision: item.revision,
            revisado_por: item.revisado_por,
            revisado_at: item.revisado_at,
            fecha_realizacion: item.fecha_realizacion,
            id_cuenta: cta.id, // Puedes incluir también el id de la cuenta si te sirve
          }));

          // Agregar los resultados de esta cuenta al arreglo principal
          dataResponse.push(...examenesFormateados);
        }

        // Quien registro cada examen: nombre y apellidos del usuario (created_by guarda el usuario).
        const users = [...new Set(dataResponse.flatMap((e) => [e.created_by, e.revisado_por]).filter(Boolean))];
        const nombres = users.length ? Object.fromEntries((await db.usuarios.findAll({ where: { user: users }, attributes: ['user', 'nombre', 'apellidos'] }))
          .map((u) => [u.user, `${u.nombre || ''} ${u.apellidos || ''}`.trim() || u.user])) : {};
        dataResponse.forEach((e) => {
          e.registrado_por = e.created_by ? (nombres[e.created_by] || e.created_by) : '';
          if (e.revisado_por) e.revisado_por = nombres[e.revisado_por] || e.revisado_por;
        });
        res.send(dataResponse);
      } catch (error) {
        console.log(error);
        return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
      }
    },
    async update(req, res) {
      let form = req.query
      const examenSeleccionado = await Examenes.findOne({ 
        where: { id: form.id } 
      });
      if (!examenSeleccionado) {
        return res.status(300).json({ msg: 'No se encontró el examen a actualizar' });
      }
      await examenSeleccionado.update({estado: 4, updated_by: req.user?.user ?? req.body.user})
      .then(tipo => {
          res.send(tipo);
      })
      .catch(error => {
          console.log(error)
          return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
      });
    },

    async getExamenesPorCuenta(req, res) {
      const { id } = req.params; // id del expediente

      try {
          const cuentaLab = await Cuenta_Lab.findOne({
              where: { id_expediente: id, estado: 1 },
              order: [['createdAt', 'DESC']],
          });

          if (!cuentaLab) {
              return res.status(200).json({ total: 0, examenes: [] });
          }

          const examenes = await Examenes.findAll({
              where: { id_lab_cuentas: cuentaLab.id },
              include: [{ model: ExamenAlmacenado, attributes: ['nombre'] }],
              attributes: ['id', 'total', 'estado'],
          });

          const total = examenes.reduce((acc, item) => acc + parseFloat(item.total || 0), 0);

          return res.status(200).json({ total, examenes });
      } catch (error) {
          console.error('Error al obtener exámenes:', error);
          return res.status(500).json({ msg: 'Error al obtener los exámenes' });
      }
  },

  // Quita un examen mal ingresado de una cuenta de laboratorio aun sin cobrar y
  // descuenta su precio del total y del pendiente. Sin examenes, la cuenta se borra.
  // Gerencia/Administracion de laboratorio: quita un examen sin cobrar (con sus resultados,
  // si ya los tenia) y lo deja en la bitacora de eliminaciones.
  async eliminarExamen(req, res) {
    const { id, id_cuenta } = req.body;
    if (![2, 4].includes(Number(req.user?.id_tipo_usuario))) {
      return res.status(403).json({ msg: 'Solo Gerencia o Administración de laboratorio puede quitar exámenes.' });
    }

    if (!id || !id_cuenta) {
      return res.status(400).json({ msg: 'Los parámetros id e id_cuenta son requeridos.' });
    }

    const t = await db.sequelize.transaction();
    try {
      const examen = await Examenes.findOne({ where: { id, id_cuenta }, transaction: t });
      if (!examen) {
        await t.rollback();
        return res.status(404).json({ msg: 'No se encontró el examen a eliminar.' });
      }
      const cuenta = await Cuenta.findByPk(id_cuenta, { transaction: t, lock: t.LOCK.UPDATE });
      if (parseFloat(examen.pagado) != 0 || !cuenta || Number(cuenta.estado) !== 1) {
        await t.rollback();
        return res.status(400).json({ msg: 'No se puede eliminar el estudio porque ya tiene un pago registrado.' });
      }

      const usuario = req.user.user;
      const [conResultados, tipo, expediente] = await Promise.all([
        db.detalle_examen_realizado.destroy({ where: { id_examen_realizado: id }, transaction: t }),
        ExamenAlmacenado.findByPk(examen.id_examenes_almacenados, { attributes: ['nombre'], transaction: t }),
        Expediente.findByPk(cuenta.id_expediente, { attributes: ['expediente', 'nombres', 'apellidos'], transaction: t }),
      ]);
      await db.logs_eliminacion_pacientes.create({
        id_expediente: cuenta.id_expediente, id_cuenta, area: 'Laboratorio',
        numero_expediente: expediente ? expediente.expediente : null,
        nombre_paciente: expediente ? `${expediente.nombres} ${expediente.apellidos}` : null,
        motivo: `Examen quitado: ${tipo ? tipo.nombre : id}${conResultados ? ' (tenía resultados)' : ''}`.slice(0, 255),
        total_cuenta: examen.total, created_by: usuario, updated_by: usuario,
      }, { transaction: t });
      await examen.destroy({ transaction: t });

      const examenesRestantes = await Examenes.count({ where: { id_cuenta }, transaction: t });
      let cuentaEliminada = false;
      if (examenesRestantes === 0) {
        await db.lab_detalle_cuentas.destroy({ where: { id_lab_cuenta: id_cuenta }, transaction: t });
        await cuenta.destroy({ transaction: t });
        cuentaEliminada = true;
      } else if (Number(examen.estado) !== 4) { // anulado: ya se descontó de la cuenta
        const precio = parseFloat(examen.total) || 0;
        const r2 = (n) => Math.round(n * 100) / 100;
        await cuenta.update({
          total: r2(Math.max(0, (parseFloat(cuenta.total) || 0) - precio)),
          pendiente_de_pago: r2(Math.max(0, (parseFloat(cuenta.pendiente_de_pago) || 0) - precio)),
          updated_by: req.user?.user ?? req.body.user,
        }, { transaction: t });
      }

      await t.commit();
      res.send({ msg: 'Estudio eliminado correctamente', cuentaEliminada });
    } catch (error) {
      await t.rollback();
      console.error('Error al eliminar el examen:', error);
      return res.status(500).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
    }
  },

  // Enfermera graduada (rol 9) o Gerencia confirma si el examen ingresado es el correcto.
  // Incorrecto: se anula (estado 4, sale del cobro y del laboratorio) y se descuenta de
  // la cuenta de laboratorio; hay que ingresar el examen correcto.
  async revisar(req, res) {
    const { id, revision } = req.body;
    if (![1, 9].includes(Number(req.user?.id_tipo_usuario))) {
      return res.status(403).json({ msg: 'Solo la enfermera graduada puede revisar exámenes.' });
    }
    if (!id || !['correcto', 'incorrecto'].includes(revision)) {
      return res.status(400).json({ msg: 'Datos de revisión inválidos.' });
    }
    const usuario = req.user.user;
    const t = await db.sequelize.transaction();
    try {
      const examen = await Examenes.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
      if (!examen) {
        await t.rollback();
        return res.status(404).json({ msg: 'No se encontró el examen.' });
      }
      if (examen.revision) {
        await t.rollback();
        return res.status(400).json({ msg: 'El examen ya fue revisado.' });
      }
      const cambios = { revision, revisado_por: usuario, revisado_at: new Date(), updated_by: usuario };
      if (revision === 'incorrecto') {
        const cuenta = await Cuenta.findByPk(examen.id_cuenta, { transaction: t, lock: t.LOCK.UPDATE });
        if (parseFloat(examen.pagado) !== 0 || !cuenta || Number(cuenta.estado) !== 1) {
          await t.rollback();
          return res.status(400).json({ msg: 'No se puede marcar como incorrecto: la cuenta de laboratorio ya tiene pagos o está cerrada.' });
        }
        if (Number(examen.estado) !== 4) {
          const precio = parseFloat(examen.total) || 0;
          const r2 = (n) => Math.round(n * 100) / 100;
          await cuenta.update({
            total: r2(Math.max(0, (parseFloat(cuenta.total) || 0) - precio)),
            pendiente_de_pago: r2(Math.max(0, (parseFloat(cuenta.pendiente_de_pago) || 0) - precio)),
            updated_by: usuario,
          }, { transaction: t });
        }
        cambios.estado = 4;
      }
      await examen.update(cambios, { transaction: t });
      await t.commit();
      return res.send({ msg: revision === 'incorrecto' ? 'Examen marcado como incorrecto. Ingrese el examen correcto.' : 'Examen confirmado.' });
    } catch (error) {
      await t.rollback();
      console.error('Error al revisar el examen:', error);
      return res.status(500).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
    }
  }
}
