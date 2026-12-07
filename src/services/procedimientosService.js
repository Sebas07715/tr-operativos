// HU-04: confirmar la asistencia del animal al operativo
const mongoose = require("mongoose");
const Operativo = require("../models/Operativo");
const Inscripcion = require("../models/Inscripcion");
const { notificarSeguro } = require("./notificacionesService");

// Confirma que el animal llegó: la inscripción pasa de "inscrito" a "asistio"
// Después el veterinario registra la atención y la deja en "atendido" (HU-10)
async function confirmarAsistencia({ operativoId, inscId }) {
  if (!mongoose.Types.ObjectId.isValid(operativoId) || !mongoose.Types.ObjectId.isValid(inscId)) {
    return { ok: false, status: 404, codigo: "NO_ENCONTRADO", mensaje: "Operativo o inscripción no encontrados" };
  }

  const [operativo, inscripcion] = await Promise.all([
    Operativo.findById(operativoId),
    Inscripcion.findOne({ _id: inscId, operativoId })
  ]);

  if (!operativo || !inscripcion) {
    return { ok: false, status: 404, codigo: "NO_ENCONTRADO", mensaje: "Operativo o inscripción no encontrados" };
  }

  if (inscripcion.estado === "cancelado") {
    return { ok: false, status: 409, codigo: "INSCRIPCION_CANCELADA", mensaje: "La inscripción está cancelada" };
  }

  if (["asistio", "atendido"].includes(inscripcion.estado)) {
    return { ok: false, status: 409, codigo: "ASISTENCIA_YA_REGISTRADA", mensaje: "La asistencia ya fue registrada" };
  }

  if (inscripcion.estado !== "inscrito") {
    return {
      ok: false,
      status: 409,
      codigo: "ESTADO_INVALIDO",
      mensaje: `No se puede confirmar asistencia en una inscripción con estado ${inscripcion.estado}`
    };
  }

  // Los que asistieron o fueron atendidos no pueden superar los cupos del operativo
  const totalAsistentes = await Inscripcion.countDocuments({
    operativoId,
    estado: { $in: ["asistio", "atendido"] }
  });
  if (typeof operativo.cuposTotales === "number" && totalAsistentes >= operativo.cuposTotales) {
    return { ok: false, status: 409, codigo: "CUPOS_COMPLETOS", mensaje: "El operativo ya alcanzó sus cupos" };
  }

  inscripcion.estado = "asistio";
  await inscripcion.save();

  // HU-03: avisa al tutor
  await notificarSeguro({
    tutorRut: inscripcion.tutorRut,
    operativoId: String(operativoId),
    inscripcionId: String(inscripcion._id),
    animalId: inscripcion.animalId,
    tipoEvento: "asistencia",
    mensaje: `Se confirmó la asistencia de ${inscripcion.animalId} al operativo ${operativoId}`
  });

  return { ok: true, datos: inscripcion };
}

module.exports = { confirmarAsistencia };