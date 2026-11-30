'use strict'
const Sequelize     = require('sequelize');
const db = require("../../models");
const Examenes = db.detalle_examen_realizado;
const CampoExamen = db.campo_examenes;
const TipoExamen = db.examenes_almacenados;
const UpdateExamenRealizado = db.examenes_realizados;
const Op = db.Sequelize.Op;
const moment = require('moment');

module.exports = {

    async create(req, res) {
            // Función para restar horas a la fecha
    const restarHoras = (fecha, horas) => {
        let nuevaFecha = new Date(fecha);
        nuevaFecha.setHours(nuevaFecha.getHours() - horas);
        return nuevaFecha;
    };

    // Obtener los resultados del request
    const resultados = req.body.resultados;
    if (!resultados || !resultados.length) {
        return res.status(400).json({ msg: 'No se recibieron resultados para guardar.' });
    }

    try {
        const idExamenRealizado = resultados[0].id;

        // Verificar si el examen a actualizar existe
        const examenSeleccionado = await UpdateExamenRealizado.findOne({
            where: { id: idExamenRealizado }
        });
        if (!examenSeleccionado) {
            return res.status(400).json({ msg: 'No se encontró el examen a actualizar' });
        }

        // Procesar cada resultado
        const promises = resultados.map(async (form) => {
            // Obtener los valores mínimo y máximo del campo de examen correspondiente a cada `id_campo`
            const campoExamen = await CampoExamen.findOne({
                where: { id: form.id_campo },
                attributes: ['valor_minimo', 'valor_maximo', 'nombre']  // Atributos que necesitamos
            });

            if (!campoExamen) {
                throw new Error(`No se encontró el campo de examen con id: ${form.id_campo}`);
            }

            // Comparar el resultado con los valores mínimo y máximo
            const { valor_minimo, valor_maximo, nombre } = campoExamen;
            let alarma = null;  // Inicializamos la variable de alarma como null


            if (parseFloat(form.resultado) < parseFloat(valor_minimo)) {
                alarma = 'SI';
            } else if (parseFloat(form.resultado) > parseFloat(valor_maximo)) {
                alarma = 'SI';
            }

            // Preparar los datos a insertar
            const datos = {
                id_examen_realizado: form.id,
                id_campo: form.id_campo,
                id_tipo: form.id_tipo,
                resultado: form.resultado,
                alarma: alarma,  // Guardamos la alarma si existe
                createdAt: new Date(),
                updatedAt: new Date()
            };

            // Guardar el detalle del examen realizado
            return Examenes.create(datos);
        });

        // Esperar a que todas las promesas se resuelvan
        await Promise.all(promises);
        
        // Marcar el examen como "Con resultados" (estado 3).
        await UpdateExamenRealizado.update(
            {
                estado: 3,
                nota: resultados[0].nota,
                updatedAt: new Date()
            },
            { where: { id: idExamenRealizado } }
        );

        res.status(200).json({ msg: 'Los resultados se han guardado y el examen ha sido actualizado.' });

    } catch (error) {
        console.error('Error al guardar los resultados o actualizar el examen:', error);
        return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde.' });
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
            const limit = size ? +size : 10;  // Aumentar el límite predeterminado a 10
            const offset = page ? page * limit : 0;
            return { limit, offset };
        };

        // Extraer valores de query params
        const { page = 1, size = 5, criterio = 'createdAt', order = 'DESC' } = req.query;
        const { limit, offset } = getPagination(page - 1, size);  // Ajustar la paginación correctamente

        try {
            // Buscar los resultados paginados del examen
            const data = await Examenes.findAndCountAll({
                attributes: ['resultado', 'alarma', 'id_campo', 'id_tipo', 'createdAt'],  // Incluir 'id_campo' y 'id_tipo'
                where: { id_examen_realizado: req.query.id },
                order: [[criterio, order]],  // Usar los parámetros de orden correctamente
                limit,
                offset,
            });

            const response = getPagingData(data, page - 1, limit);

            // Formatear los datos de la respuesta
            const dataResponse = await Promise.all(
                response.referido.map(async item => {
                    // Obtener el nombre y valores del campo examen (sin asociación)
                    const campoExamen = await CampoExamen.findOne({
                        where: { id: item.id_campo },
                        attributes: ['nombre', 'valor_minimo', 'valor_maximo', 'unidades', 'referencia']
                    });

                    const tipoExamen = await TipoExamen.findOne({
                        where: { id: item.id_tipo },
                        attributes: ['nombre']
                    });

                    return {
                        campo: campoExamen ? campoExamen.nombre : 'Campo no encontrado',  // Nombre del campo
                        tipo_examen: tipoExamen ? tipoExamen.nombre : 'Tipo no encontrado', // Nombre del tipo de examen
                        unidades: campoExamen ? campoExamen.unidades : null,
                        resultado: item.resultado,                  // Resultado del examen
                        valor_minimo: campoExamen ? campoExamen.valor_minimo : null, // Valor mínimo del campo
                        valor_maximo: campoExamen ? campoExamen.valor_maximo : null, // Valor máximo del campo
                        referencia: campoExamen ? campoExamen.referencia : null,
                        alarma: item.alarma,                        // Si hubo una alarma
                        fecha_hora: item.createdAt,                 // Fecha y hora del resultado
                    };
                })
            );

            response.referido = dataResponse;

            // Enviar respuesta
            res.send({
                total: response.totalItems,
                total_pages: response.totalPages,
                current_page: page,
                from: offset + 1,
                to: offset + data.rows.length,
                data: response.referido
            });
        } catch (error) {
            console.error(error);
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },
    
    async getsearchTipo(req, res) {
        const busqueda = req.query.search;
        const condition = busqueda ? { 
          nombre: { [Op.like]: `%${busqueda}%` } 
        } : null;
      
        try {
          const data = await CampoExamen.findAll({ where: condition });
          res.send(data);
        } catch (error) {
          console.error(error);
          res.status(500).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },
    async get(req, res) {
        const id = req.query.id;
        if (!id) {
            return res.status(400).json({ msg: 'ID no proporcionado o inválido' });
        }
    
        try {
            const examenes = await Examenes.findAll({
                where: { id_examen_realizado: id },
            });
    
            if (!examenes.length) {
                return res.status(402).json({ msg: 'No se encontraron resultados para el ID proporcionado.' });
            }
    
            const detailedData = await Promise.all(examenes.map(async (examen) => {
                const campoExamen = await CampoExamen.findOne({
                    where: { id: examen.id_campo },
                    attributes: ['nombre', 'valor_minimo', 'valor_maximo', 'unidades', 'referencia']
                });
                const tipoExamen = await TipoExamen.findOne({
                    where: { id: examen.id_tipo },
                    attributes: ['nombre']
                });
    
                return {
                    campo: campoExamen ? campoExamen.nombre : 'Campo no encontrado',
                    tipo_examen: tipoExamen ? tipoExamen.nombre : 'Tipo no encontrado',
                    resultado: examen.resultado,
                    unidades: campoExamen ? campoExamen.unidades : null,
                    valor_minimo: campoExamen ? campoExamen.valor_minimo : null,
                    valor_maximo: campoExamen ? campoExamen.valor_maximo : null,
                    referencia: campoExamen ? campoExamen.referencia : null,
                    alarma: examen.alarma,
                    fecha_hora: examen.createdAt
                };
            }));
            const NombreExamen = detailedData.length > 0 ? detailedData[0].tipo_examen : 'Nombre no disponible';
    
            // Enviar respuesta en formato JSON
            res.json({ NombreExamen, examenes: detailedData });
    
        } catch (error) {
            console.error('Error al obtener los detalles del examen:', error);
            return res.status(403).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    }
     
}