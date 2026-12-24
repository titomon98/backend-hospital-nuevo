'use strict'
const Sequelize     = require('sequelize');
const db = require("../../models");
const DetalleCuentas = db.lab_detalle_cuentas;
const Cuenta = db.lab_cuentas;
const Expediente = db.expedientes;
const Op = db.Sequelize.Op;
const ExamenesRealizados = db.examenes_realizados;
const { diaCorteGt } = require('../../utils/corteCaja');

// Tipo de paciente de cada cuenta de laboratorio segun donde estaba al ingresar sus examenes:
// 'Emergencia' (estancia de emergencia), 'Hospitalizado' (cualquier otra estancia, incluida
// ambulatoria) o 'Externo' (sin estancia: vino de fuera solo al laboratorio).
// - Laboratorio puede registrar como "nuevo" (otro expediente, estado 11) a un paciente del
//   hospital: la estancia se busca tambien por nombre completo o CUI.
// - Examenes pre-ingreso: cuenta la estancia que empieza hasta 24 h despues del examen.
// - Examenes tras el egreso (se registran al salir): cuenta hasta 24 h despues de la salida.
//   Una salida anterior al ingreso (año mal digitado) se toma como el ingreso.
// Horarios: detalle_habitaciones.ingreso es UTC; salida es wall-clock GT (+6h para UTC).
const SEIS_H = 6 * 3600 * 1000;
const DIA = 24 * 3600 * 1000;
const nombreClave = (x) => `${(x && x.nombres) || ''} ${(x && x.apellidos) || ''}`.toUpperCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]+/g, ' ').trim();
const cuiValido = (x) => { const v = String((x && x.cui) || '').replace(/\D/g, ''); return v.length >= 8 ? v : null; };

// expedienteDe (opcional): se llena con el expediente de la estancia encontrada por cuenta.
async function tiposPaciente(labCuentas, expedienteDe = {}) {
    const momento = (c) => {
        const fechas = (c.examenes_realizados || []).map((e) => new Date(e.createdAt).getTime());
        return fechas.length ? Math.min(...fechas) : new Date(c.createdAt).getTime();
    };
    const tiempos = labCuentas.map(momento);
    const estancias = tiempos.length ? await db.detalle_habitaciones.findAll({
        where: {
            estado: 1,
            ingreso: { [Op.lte]: new Date(Math.max(...tiempos) + DIA) },
            [Op.or]: [{ salida: null }, { salida: { [Op.gte]: new Date(Math.min(...tiempos) - SEIS_H - DIA) } }, { salida: { [Op.lt]: Sequelize.col('detalle_habitaciones.ingreso') } }],
        },
        attributes: ['tipo_habitacion', 'ingreso', 'salida'],
        include: [{ model: db.cuentas, attributes: ['id_expediente'], required: true,
            include: [{ model: Expediente, attributes: ['nombres', 'apellidos', 'cui'] }] }],
    }) : [];
    const tipos = {};
    labCuentas.forEach((c, i) => {
        const t = tiempos[i];
        const nom = nombreClave(c.expediente);
        const cui = cuiValido(c.expediente);
        const mismo = (d) => d.cuenta.id_expediente === c.id_expediente
            || (nom && nombreClave(d.cuenta.expediente) === nom)
            || (cui && cuiValido(d.cuenta.expediente) === cui);
        const e = estancias.find((d) => mismo(d)
            && new Date(d.ingreso).getTime() <= t + DIA
            && (!d.salida || Math.max(new Date(d.salida).getTime() + SEIS_H, new Date(d.ingreso).getTime()) + DIA >= t));
        tipos[c.id] = !e ? 'Externo' : (e.tipo_habitacion === 'Emergencia' ? 'Emergencia' : 'Hospitalizado');
        if (e) expedienteDe[c.id] = e.cuenta.id_expediente;
    });
    return tipos;
}

// Cuentas de laboratorio cobradas en el corte de caja del dia `fecha` (corte de
// 3 PM a 3 PM, ver utils/corteCaja), con factura y pagos por metodo.
async function cortesLabDelDia(fecha) {
    // 1) Laboratorio cobrado en la caja de laboratorio (pacientes que llegaron
    //    directo a lab): lab_cuentas cerradas (estado 0) con fecha_corte del día.
    const labCaja = await Cuenta.findAll({
        include: [{ model: ExamenesRealizados }, { model: Expediente }],
        where: {
            [Op.and]: [
                { estado: 0 },
                Sequelize.where(Sequelize.literal(diaCorteGt('lab_cuentas.fecha_corte')), fecha),
            ]
        }
    });

    // El laboratorio de pacientes hospitalizados tambien se cobra en la caja del
    // laboratorio (ya no dentro de la cuenta del hospital): el corte es solo lo cobrado aqui.
    // Numero de factura de cada cuenta (si existe), igual que el corte del hospital.
    const ids = labCaja.map((c) => c.id);
    const expedienteDe = {};
    const tipos = await tiposPaciente(labCaja, expedienteDe);
    // Hospitalizados/emergencia: medico tratante = el del expediente de su estancia (no el
    // laboratorio externo al que se enviaron los examenes). Externos: el referido del examen.
    const idsExp = [...new Set(Object.values(expedienteDe))];
    const exps = idsExp.length ? await Expediente.findAll({ where: { id: idsExp }, attributes: ['id'], include: [{ model: db.medicos, as: 'medico', attributes: ['nombre'] }] }) : [];
    const medicoDe = Object.fromEntries(exps.filter((e) => e.medico).map((e) => [e.id, e.medico.nombre]));
    const facturas = ids.length
        ? await db.facturas.findAll({ where: { id_cuenta_laboratorio: ids }, attributes: ['id', 'numero', 'id_cuenta_laboratorio'], order: [['id', 'ASC']] })
        : [];
    const facturaDe = {};
    facturas.forEach((f) => { facturaDe[f.id_cuenta_laboratorio] = f.numero; }); // la mas reciente gana
    // Pagos de cada cuenta, para el desglose por metodo de pago del corte.
    const pagos = ids.length ? await db.lab_detalle_pago_cuentas.findAll({ where: { id_lab_cuenta: ids } }) : [];
    const pagosDe = {};
    pagos.forEach((p) => { (pagosDe[p.id_lab_cuenta] = pagosDe[p.id_lab_cuenta] || []).push(p.toJSON()); });
    // Quien cobro y medico (require aqui: labCuentasController carga controladores de caja).
    const { conExamenesYCobrador } = require('./labCuentasController');
    return (await conExamenesYCobrador(labCaja)).map((c) => ({ ...c, medico: medicoDe[expedienteDe[c.id]] || c.medico, numero_factura: facturaDe[c.id] || null, tipo_paciente: tipos[c.id], detalle_pago: pagosDe[c.id] || [] }));
}

module.exports = {
    cortesLabDelDia,
    tiposPaciente,
    create(req, res) {
        let form = req.body
        const datos = {
            nombre: form.nombre,
            valor_minimo: form.valor_minimo,
            valor_maximo: form.valor_maximo,
            unidades: form.unidades,
            id_examenes_almacenados: form.id_examenes_almacenados
        };

        DetalleCuentas.create(datos)
        .then(tipo => {
            res.send(tipo);
        })
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
                    
    },

 
    list(req, res) {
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

        const busqueda=req.query.search;
        const page=req.query.page-1;
        const size=req.query.limit;
        const criterio=req.query.criterio;
        const order=req.query.order;


        const { limit, offset } = getPagination(page, size);

        var condition = busqueda ? { [Op.or]: [{ nombre: { [Op.like]: `%${busqueda}%` } }] } : null ;

        DetalleCuentas.findAndCountAll({ where: condition,order:[[`${criterio}`,`${order}`]],limit,offset})
        .then(data => {

        console.log('data: '+JSON.stringify(data))
        const response = getPagingData(data, page, limit);

        console.log('response: '+JSON.stringify(response))
        res.send({total:response.totalItems,last_page:response.totalPages, current_page: page+1, from:response.currentPage,to:response.totalPages,data:response.referido});
        })
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },

    async listCortesPerDate(req, res) {
        try {
            res.send(await cortesLabDelDia(req.query.fecha_corte.split(' ')[0]));
        } catch (error) {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    },

    find (req, res) {
        const id = req.params.id;

        return Contrato.findByPk(id)
        .then(marca => res.status(200).send(marca))
        .catch(error => res.status(400).send(error))
    },

    update (req, res) {
        console.log('Hola')
        let form = req.body
        DetalleCuentas.update(
            { 
                nombre: form.nombre,
                valor_minimo: form.valor_minimo,
                valor_maximo: form.valor_maximo,
                unidades: form.unidades,
            },
            { where: { 
                id: form.id 
            } }
        )
        .then(marca => res.status(200).send('El registro ha sido actualizado'))
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },

    activate (req, res) {
        Contrato.update(
            { estado: 1 },
            { where: { 
                id: req.body.id 
            } }
        )
        .then(marca => res.status(200).send('El registro ha sido activado'))
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },

    deactivate (req, res) {
        Contrato.update(
            { estado: 0 },
            { where: { 
                id: req.body.id 
            } }
        )
        .then(marca =>res.status(200).send('El registro ha sido desactivado'))
        .catch(error => {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        });
    },
    // Detalle de una cuenta de laboratorio: sus examenes (sin anulados) y, de cuentas
    // viejas, las filas de lab_detalle_cuentas. Fecha en hora de Guatemala.
    async getByAccount (req, res) {
        try {
            const id = req.query.id_lab_cuenta;
            const [viejos, examenes] = await Promise.all([
                DetalleCuentas.findAll({ where: { id_lab_cuenta: id } }),
                ExamenesRealizados.findAll({
                    where: { id_lab_cuentas: id, estado: { [Op.ne]: 4 } },
                    include: [{ model: db.examenes_almacenados, attributes: ['nombre'] }],
                    order: [['id', 'ASC']]
                })
            ]);
            const fechaGT = (d) => new Date(d).toLocaleString('es-GT', { timeZone: 'America/Guatemala', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
            res.send([
                ...viejos.map((d) => ({ Descripcion: d.Descripcion, costo: d.costo, createdAt: fechaGT(d.createdAt) })),
                ...examenes.map((e) => ({
                    id_examen: e.id,
                    Descripcion: ((e.examenes_almacenado || {}).nombre || 'Examen') + (e.externo ? ' (externo)' : ''),
                    costo: 'Q' + (parseFloat(e.total) || 0).toFixed(2),
                    createdAt: fechaGT(e.createdAt)
                }))
            ]);
        } catch (error) {
            console.log(error)
            return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
        }
    }
};

