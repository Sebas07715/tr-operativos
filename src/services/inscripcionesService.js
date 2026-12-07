// Historia de usuario 8: cancelación de inscripciones
const mongoose = require("mongoose");
const Operativo = require("../models/Operativo");
const Inscripcion = require("../models/Inscripcion");
const { notificarSeguro } = require("./notificacionesService");

// Solo se pueden cancelar estas inscripciones
const ESTADOS_CANCELABLES = ["inscrito", "lista_espera"];

function normalizarRut(rut = "") {
  return String(rut).replace(/\./g, "").replace(/\s+/g, "").trim().toLowerCase();
}

// Vecino y comunitario solo pueden cancelar inscripciones propias
function puedeCancelar(usuario, inscripcion) {
  if (!["vecino", "comunitario"].includes(usuario.perfil)) return true;
  return normalizarRut(inscripcion.tutorRut) === normalizarRut(usuario.rut);
}

// Política de plazo: cancelar con al menos 24 horas de anticipación
function cumplePlazo24Horas(operativoDoc) {
  if (!operativoDoc || !operativoDoc.fechaInicio) return true;
  const horasRestantes = (new Date(operativoDoc.fechaInicio).getTime() - Date.now()) / (1000 * 60 * 60);
  return horasRestantes >= 24;
}

// Avisos al tutor que cancela y al tutor que sube desde la lista de espera (HU-03)
async function avisarCancelacion(inscripcion) {
  await notificarSeguro({
    tutorRut: inscripcion.tutorRut,
    operativoId: String(inscripcion.operativoId),
    inscripcionId: String(inscripcion._id),
    animalId: inscripcion.animalId,
    tipoEvento: "cancelacion",
    mensaje: `Se canceló la inscripción de ${inscripcion.animalId} en el operativo ${inscripcion.operativoId}`
  });
}

async function avisarPromocion(promovida) {
  await notificarSeguro({
    tutorRut: promovida.tutorRut,
    operativoId: String(promovida.operativoId),
    inscripcionId: String(promovida._id),
    animalId: promovida.animalId,
    tipoEvento: "promocion",
    mensaje: `Se liberó un cupo: ${promovida.animalId} pasó de la lista de espera a inscrito en el operativo ${promovida.operativoId}`
  });
}

async function cancelarInscripcion({ dbActiva, operativoId, inscId, usuario, inscripcionesMemoria }) {
  if (dbActiva) {
    return cancelarEnMongo({ operativoId, inscId, usuario });
  }
  return cancelarEnMemoria({ operativoId, inscId, usuario, inscripcionesMemoria });
}

// --- Con MongoDB ---
async function cancelarEnMongo({ operativoId, inscId, usuario }) {
  if (!mongoose.Types.ObjectId.isValid(operativoId) || !mongoose.Types.ObjectId.isValid(inscId)) {
    return { ok: false, status: 404, codigo: "NO_ENCONTRADO", mensaje: "Operativo o inscripción no encontrados" };
  }

  const [operativoDoc, inscripcion] = await Promise.all([
    Operativo.findById(operativoId),
    Inscripcion.findOne({ _id: inscId, operativoId })
  ]);

  if (!operativoDoc || !inscripcion) {
    return { ok: false, status: 404, codigo: "INSCRIPCION_NO_ENCONTRADA", mensaje: "La inscripción no existe" };
  }

  if (!puedeCancelar(usuario, inscripcion)) {
    return { ok: false, status: 403, codigo: "SIN_PERMISO", mensaje: "Solo puedes cancelar inscripciones de tu propio animal" };
  }

  if (!ESTADOS_CANCELABLES.includes(inscripcion.estado)) {
    return {
      ok: false,
      status: 409,
      codigo: "ESTADO_INVALIDO",
      mensaje: "Solo se pueden cancelar inscripciones en estado inscrito o lista_espera"
    };
  }

  if (!cumplePlazo24Horas(operativoDoc)) {
    return {
      ok: false,
      status: 409,
      codigo: "FUERA_DE_PLAZO",
      mensaje: "La cancelación debe realizarse con al menos 24 horas de anticipación"
    };
  }

  const estabaInscrito = inscripcion.estado === "inscrito";
  const posicionAnterior = inscripcion.posicionEspera;

  inscripcion.estado = "cancelado";
  inscripcion.posicionEspera = null;
  inscripcion.fechaCancelacion = new Date();
  await inscripcion.save();
  await avisarCancelacion(inscripcion);

  let promovida = null;

  if (estabaInscrito) {
    // Sube el primero de la lista de espera (el más antiguo) y ocupa el cupo liberado
    promovida = await Inscripcion.findOneAndUpdate(
      { operativoId, estado: "lista_espera" },
      { $set: { estado: "inscrito", posicionEspera: null } },
      { sort: { createdAt: 1 }, new: true }
    );

    if (promovida) {
      // Los que quedan esperando avanzan una posición
      await Inscripcion.updateMany(
        { operativoId, estado: "lista_espera" },
        { $inc: { posicionEspera: -1 } }
      );
      await avisarPromocion(promovida);
    } else {
      // Nadie esperaba: el cupo queda libre
      operativoDoc.cuposDisponibles += 1;
      if (operativoDoc.estado === "lleno") {
        operativoDoc.estado = "disponible";
      }
      await operativoDoc.save();
    }
  } else if (posicionAnterior) {
    // Cancelaba alguien de la lista de espera: los que venían detrás avanzan
    await Inscripcion.updateMany(
      { operativoId, estado: "lista_espera", posicionEspera: { $gt: posicionAnterior } },
      { $inc: { posicionEspera: -1 } }
    );
  }

  return { ok: true, datos: inscripcion, promovida };
}

// --- Sin MongoDB (respaldo en memoria para pruebas locales) ---
async function cancelarEnMemoria({ operativoId, inscId, usuario, inscripcionesMemoria }) {
  const inscripcion = inscripcionesMemoria.find(
    (ins) => ins._id === inscId && ins.operativoId === operativoId
  );

  if (!inscripcion) {
    return { ok: false, status: 404, codigo: "INSCRIPCION_NO_ENCONTRADA", mensaje: "La inscripción no existe" };
  }

  if (!puedeCancelar(usuario, inscripcion)) {
    return { ok: false, status: 403, codigo: "SIN_PERMISO", mensaje: "Solo puedes cancelar inscripciones de tu propio animal" };
  }

  if (!ESTADOS_CANCELABLES.includes(inscripcion.estado)) {
    return {
      ok: false,
      status: 409,
      codigo: "ESTADO_INVALIDO",
      mensaje: "Solo se pueden cancelar inscripciones en estado inscrito o lista_espera"
    };
  }

  const estabaInscrito = inscripcion.estado === "inscrito";
  inscripcion.estado = "cancelado";
  inscripcion.posicionEspera = null;
  inscripcion.fechaCancelacion = new Date().toISOString();
  await avisarCancelacion(inscripcion);

  let promovida = null;
  if (estabaInscrito) {
    promovida =
      inscripcionesMemoria.find(
        (ins) => ins.operativoId === operativoId && ins.estado === "lista_espera"
      ) || null;

    if (promovida) {
      promovida.estado = "inscrito";
      promovida.posicionEspera = null;
      await avisarPromocion(promovida);
    }
  }

  return { ok: true, datos: inscripcion, promovida };
}

module.exports = { cancelarInscripcion };