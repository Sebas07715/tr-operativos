// HU-12: registrar inasistencia como funcionario y la HU-09: revisar si el tutor quedo bloqueado.
const mongoose = require("mongoose");
const Inscripcion = require("../models/Inscripcion");
const { consultarBloqueo } = require("./bloqueoService");
const { notificarSeguro } = require("./notificacionesService");

// Marca una inscripción como "no asistio" y devuelve el estado de bloqueo actualizado
async function registrarInasistencia({ operativoId, inscId }) {
  if (mongoose.connection.readyState !== 1) {
    return { ok: false, status: 503, codigo: "DB_NO_DISPONIBLE", mensaje: "Base de datos no disponible" };
  }

  if (!mongoose.Types.ObjectId.isValid(operativoId) || !mongoose.Types.ObjectId.isValid(inscId)) {
    return { ok: false, status: 404, codigo: "NO_ENCONTRADO", mensaje: "Operativo o inscripción no encontrados" };
  }

  const inscripcion = await Inscripcion.findOne({ _id: inscId, operativoId });
  if (!inscripcion) {
    return { ok: false, status: 404, codigo: "INSCRIPCION_NO_ENCONTRADA", mensaje: "La inscripción no existe" };
  }

  // Solo puede faltar quien tenía cupo (estado inscrito)
  if (inscripcion.estado !== "inscrito") {
    return {
      ok: false,
      status: 409,
      codigo: "ESTADO_INVALIDO",
      mensaje: `No se puede marcar inasistencia en una inscripción con estado ${inscripcion.estado}`
    };
  }

  inscripcion.estado = "no_asistio";
  await inscripcion.save();

  // HU-09: con esta falta puede quedar bloqueado
  const bloqueo = await consultarBloqueo(inscripcion.tutorRut);

  // HU-03: avisa al tutor
  await notificarSeguro({
    tutorRut: inscripcion.tutorRut,
    operativoId: String(operativoId),
    inscripcionId: String(inscripcion._id),
    animalId: inscripcion.animalId,
    tipoEvento: "inasistencia",
    mensaje: bloqueo.bloqueado
      ? `Se registró inasistencia para ${inscripcion.animalId}. Quedas bloqueado hasta ${bloqueo.hasta}`
      : `Se registró inasistencia para ${inscripcion.animalId}`
  });

  return { ok: true, datos: inscripcion, bloqueo };
}

module.exports = { registrarInasistencia };