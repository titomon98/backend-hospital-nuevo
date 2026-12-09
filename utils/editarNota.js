'use strict';
// Editar / anular notas del expediente (evoluciones, ordenes medicas).
// Gerencia (1) y Administracion (3): cualquier nota. Medico interno (11): solo las suyas.
// Anular deja estado 0 (no se borra) y la nota ya no sale en la lista del paciente.
const TODAS = [1, 3], PROPIAS = [11];

// accion(nota, req) -> mensaje de error (string) o nada si se aplico.
const conNota = (Model, accion) => async (req, res) => {
    const rol = Number(req.user?.id_tipo_usuario);
    const id = parseInt(req.body.id ?? req.body.form?.id);
    try {
        if (!TODAS.includes(rol) && !PROPIAS.includes(rol)) return res.status(403).json({ msg: 'No tiene permiso para modificar esta nota' });
        const nota = id && await Model.findOne({ where: { id, estado: 1 } });
        if (!nota) return res.status(404).json({ msg: 'La nota no existe o ya fue anulada' });
        if (!TODAS.includes(rol) && nota.created_by !== req.user?.user) return res.status(403).json({ msg: 'Solo puede modificar las notas que usted registró' });
        const msg = await accion(nota, req);
        return msg ? res.status(400).json({ msg }) : res.send({ ok: true });
    } catch (e) {
        console.log(e);
        return res.status(400).json({ msg: 'Ha ocurrido un error, por favor intente más tarde' });
    }
};

module.exports = (Model) => ({
    update: conNota(Model, async (nota, req) => {
        const contenido = String(req.body.form?.contenido ?? '').trim();
        if (!contenido) return 'La nota no puede quedar vacía';
        await nota.update({ contenido, updated_by: req.user.user });
    }),
    deactivate: conNota(Model, async (nota, req) => {
        await nota.update({ estado: 0, updated_by: req.user.user });
    }),
});
