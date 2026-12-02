'use strict';

const { Op, Sequelize } = require('sequelize');
const db = require('../../models');
const ExamenesRealizados = db.examenes_realizados;
const ExamenesAlmacenados = db.examenes_almacenados;
const Medicos = db.medicos;

module.exports = {
    // Comisiones a laboratorio: examenes de laboratorios externos ya cobrados al paciente
    // (lab_cuenta pagada, por fecha de cobro). Por laboratorio: cobrado al paciente (precio + %),
    // lo que corresponde al laboratorio externo y la comision que queda en la caja.
    // ?fechaInicio&fechaFin&tipos=1,2 (ids de tipo_examenes; sin tipos = todos con comision)
    async getComisionesLaboratorios(req, res) {
      const { fechaInicio, fechaFin } = req.query;
      if (!fechaInicio || !fechaFin) return res.status(400).json({ msg: 'Debe indicar fechaInicio y fechaFin' });
      try {
          const ids = String(req.query.tipos || '').split(',').map(Number).filter(Boolean);
          const tipos = await db.tipo_examenes.findAll({
              where: ids.length ? { id: ids } : { comision: { [Op.gt]: 0 } },
              attributes: ['id', 'nombre', 'comision'], order: [['nombre', 'ASC']],
          });
          const nombres = tipos.map((x) => x.nombre);
          const examenes = nombres.length ? await ExamenesRealizados.findAll({
              where: { comision_porcentaje: { [Op.gt]: 0 }, total: { [Op.gt]: 0 } },
              attributes: ['id', 'expediente', 'total', 'comision_porcentaje', 'createdAt'],
              include: [
                  { model: ExamenesAlmacenados, attributes: ['nombre', 'tipo_examen'], where: { tipo_examen: nombres }, required: true },
                  { model: db.lab_cuentas, attributes: ['id', 'fecha_corte'], required: true,
                    include: [{ model: db.expedientes, attributes: ['nombres', 'apellidos'], required: false }],
                    where: { estado: 0, fecha_corte: { [Op.between]: [`${fechaInicio} 00:00:00`, `${fechaFin} 23:59:59`] } } },
              ],
              order: [[db.lab_cuentas, 'fecha_corte', 'ASC']],
          }) : [];
          const r2 = (n) => Math.round(n * 100) / 100;
          const detalle = examenes.map((e) => {
              const cobrado = parseFloat(e.total) || 0;
              // La comision va sumada al precio (Q100 + 20% = Q120): el laboratorio externo
              // recibe cobrado / 1.20 y la caja se queda con el resto.
              const comision = r2(cobrado - cobrado / (1 + (parseFloat(e.comision_porcentaje) || 0) / 100));
              return {
                  laboratorio: e.examenes_almacenado.tipo_examen, examen: e.examenes_almacenado.nombre,
                  paciente: e.lab_cuenta.expediente ? `${e.lab_cuenta.expediente.nombres || ''} ${e.lab_cuenta.expediente.apellidos || ''}`.trim() : (e.expediente || ''), cuenta: e.lab_cuenta.id, fecha_cobro: e.lab_cuenta.fecha_corte,
                  porcentaje: parseFloat(e.comision_porcentaje), cobrado, laboratorio_externo: r2(cobrado - comision), comision,
              };
          });
          const resumen = tipos.map((x) => {
              const filas = detalle.filter((d) => d.laboratorio === x.nombre);
              const suma = (k) => r2(filas.reduce((a, d) => a + d[k], 0));
              return { laboratorio: x.nombre, porcentaje_actual: parseFloat(x.comision), examenes: filas.length,
                  cobrado: suma('cobrado'), laboratorio_externo: suma('laboratorio_externo'), comision: suma('comision') };
          });
          res.json({ resumen, detalle });
      } catch (error) {
          console.error(error);
          res.status(500).json({ msg: 'Error al generar el reporte de comisiones a laboratorio' });
      }
    },

    // Reporte general de exámenes con el valor total de dinero que generaron, por fechas.
    async getReporteGeneralExamenes(req, res) {
      const { fechaInicio, fechaFin } = req.query;
      try {
          const examenesRealizados = await ExamenesRealizados.findAll({
              where: {
                  createdAt: { [Op.between]: [`${fechaInicio} 00:00:00`, `${fechaFin} 23:59:59`] },
                  estado: { [Op.in]: [2, 3] }
              },
              attributes: ['id_examenes_almacenados', 'total'],
          });

          const idsExamenesAlmacenados = [...new Set(examenesRealizados.map(ex => ex.id_examenes_almacenados))];
          const examenesAlmacenados = await ExamenesAlmacenados.findAll({
              where: {
                  id: idsExamenesAlmacenados,
              },
              attributes: ['id', 'nombre'],
          });
  
          const reporte = examenesAlmacenados.map(examen => {
              const examenesRelacionados = examenesRealizados.filter(er => er.id_examenes_almacenados === examen.id);
              const totalGenerado = examenesRelacionados.reduce((sum, er) => sum + parseFloat(er.total), 0);
              return {
                  nombreExamen: examen.nombre,
                  fechaInicio,
                  fechaFin,
                  totalGenerado,
              };
          });
          reporte.sort((a, b) => b.totalGenerado - a.totalGenerado);
          res.json(reporte);
      } catch (error) {
          console.error(error);
          res.status(500).json({ error: 'Error al generar el reporte general de exámenes' });
      }
    },

    // Reporte de exámenes más realizados y menos realizados
    async getReporteExamenesMasMenosRealizados(req, res) {
        const { fechaInicio, fechaFin } = req.query;
        try {
            const examenes = await ExamenesRealizados.findAll({
                where: {
                    createdAt: { [Op.between]: [`${fechaInicio} 00:00:00`, `${fechaFin} 23:59:59`] },
                },
                attributes: [
                    [Sequelize.fn('COUNT', Sequelize.col('id_examenes_almacenados')), 'cantidad']
                ],
                group: ['id_examenes_almacenados'],
                order: [[Sequelize.fn('COUNT', Sequelize.col('id_examenes_almacenados')), 'DESC']],
                include: [{ model: ExamenesAlmacenados, attributes: ['nombre'] }]
            });

            res.json(examenes);
        } catch (error) {
            console.error(error);
            res.status(500).json({ error: 'Error al generar el reporte de exámenes más y menos realizados' });
        }
    },

    // Reporte de exámenes diarios (un día).
    async getReporteExamenesDiarios(req, res) {
        const { fechaInicio, fechaFin } = req.query
        try {
            if (!fechaInicio || !fechaFin) {
                return res.status(400).json({ error: 'Debe proporcionar dos fechas: fechaInicio y fechaFin.' })
            }
    
            const examenes = await ExamenesRealizados.findAll({
                where: {
                    createdAt: {
                        [Op.between]: [`${fechaInicio} 00:00:00`, `${fechaFin} 23:59:59`],
                    },
                },
                include: [
                    {
                        model: ExamenesAlmacenados,
                        attributes: ['nombre'],
                    },
                ],
                attributes: [
                    'expediente',
                    'total',
                    'createdAt',
                    'estado',
                ],
                order: [['createdAt', 'DESC']],
            });
    
            const datosFormateados = examenes.map((examen) => ({
                nombre_examen: examen.examenes_almacenado?.nombre || 'N/A',
                nombre_paciente: examen.expediente || 'Sin nombre',
                total: parseFloat(examen.total),
                fecha: examen.createdAt,
                estado: examen.estado,
            }));
    
            res.json(datosFormateados);
        } catch (error) {
            console.error(error);
            res.status(500).json({ error: 'Error al generar el reporte de exámenes diarios' });
        }
    },

    // Reporte de exámenes por médico referente
    async getReporteExamenesPorMedico(req, res) {
        const { idMedico, fechaInicio, fechaFin } = req.query;
      
        try {
          const medico = await Medicos.findByPk(idMedico, { attributes: ['nombre'] });
          if (!medico) {
            return res.status(404).json({ error: 'Médico no encontrado' });
          }
      
          const nombreMedico = medico.nombre;

          const examenes = await ExamenesRealizados.findAll({
            where: {
              comision: nombreMedico,
              createdAt: { [Sequelize.Op.between]: [`${fechaInicio} 00:00:00`, `${fechaFin} 23:59:59`] }
            },
            include: [
              {
                model: ExamenesAlmacenados,
                attributes: ['nombre'],
              }
            ],
            attributes: ['cui', 'total', 'estado', 'createdAt', 'expediente'],
          });
      
          if (!examenes.length) {
            return res.status(404).json({ error: 'No se encontraron exámenes para este médico en el rango de fechas especificado' });
          }

          const gruposPorCui = {};
          examenes.forEach((examen) => {
            const cui = examen.cui || 'Sin CUI';
            if (!gruposPorCui[cui]) {
              gruposPorCui[cui] = [];
            }
            gruposPorCui[cui].push({
              nombre_examen: examen.examenes_almacenado?.nombre || 'Desconocido',
              nombre_paciente: examen.expediente,
              total: parseFloat(examen.total),
              estado: examen.estado,
              fecha: examen.createdAt,
            });
          });

          const gruposOrdenados = Object.entries(gruposPorCui)
            .map(([cui, examenes]) => ({
              cui,
              total: examenes.reduce((sum, ex) => sum + ex.total, 0),
              examenes: examenes.sort((a, b) => new Date(b.fecha) - new Date(a.fecha)),
            }))
            .sort((a, b) => b.total - a.total);

          const reporte = gruposOrdenados.map((grupo) => ({
            cui: grupo.cui,
            total: grupo.total.toFixed(2),
            examenes: grupo.examenes.map((examen) => ({
              nombre_examen: examen.nombre_examen,
              nombre_paciente: examen.nombre_paciente,
              total: examen.total.toFixed(2),
              estado: examen.estado,
              fecha: examen.fecha,
            })),
          }));
      
          res.json(reporte);
        } catch (error) {
          console.error(error);
          res.status(500).json({ error: 'Error al generar el reporte de exámenes por médico' });
        }
    },

    async getAllExamenesPorMedico(req, res) {
      const formatFecha = (fecha) => {
        const date = new Date(fecha);
        const day = String(date.getDate()).padStart(2, '0');
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const year = date.getFullYear();
        return `${day}/${month}/${year}`;
      };
      try {
        const examenes = await ExamenesRealizados.findAll({
          where: {
            estado: {
              [Sequelize.Op.in]: [2, 3]
            }
          },
          include: [
            {
              model: ExamenesAlmacenados,
              attributes: ['nombre']
            }
          ],
          attributes: ['cui', 'total', 'estado', 'createdAt', 'expediente']
        });
    
        if (!examenes.length) {
          return res.status(404).json({ error: 'No se encontraron exámenes con estado 2 o 3' });
        }
    
        const reporte = examenes.map((examen) => ({
          nombre_medico: examen.medico?.nombre || 'Desconocido',
          nombre_examen: examen.examenes_almacenado?.nombre || 'Desconocido',
          nombre_paciente: examen.expediente,
          total: parseFloat(examen.total),
          fecha: formatFecha(examen.createdAt),
          estado: examen.estado
        }));
    
        res.json(reporte);
    
      } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Error al obtener el listado de exámenes por médico' });
      }
    }
            
};