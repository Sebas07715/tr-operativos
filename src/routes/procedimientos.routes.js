// HU-04 y HU-10: asistencia y registro clínico (usa el patrón Factory Method)
const express = require("express");
const mongoose = require("mongoose");
const Inscripcion = require("../models/Inscripcion");
const Procedimiento = require("../models/Procedimiento");
const { requerirPerfil } = require("../middlewares/auth");
const { ProcedimientoFactory } = require("../services/procedimientoFactory");
const { confirmarAsistencia } = require("../services/procedimientosService");
const { enviarError, validarCamposRequeridos } = require("../middlewares/validaciones");

const router = express.Router({ mergeParams: true });

// Respaldo en memoria si no hay MongoDB conectado
const procedimientosMemoria = [];

function dbConectada() {
  return mongoose.connection.readyState === 1;
}

// Crea el procedimiento con la fábrica, lo valida y arma el registro para guardar.
// Campos planos del body: pesoAnimal, tipoAnestesia, medicacion, numeroChip,
// ubicacionChip, observaciones, altaMedica
function armarRegistro(req, operativoId, inscripcionId, animalId) {
  const datos = { ...(req.body.datosClinicos || {}), ...req.body };

  const procedimiento = ProcedimientoFactory.crearProcedimiento(req.body.tipo, datos);
  procedimiento.validar(); // si falta algo, lanza un error 400
  const resultado = procedimiento.registrarProcedimiento(req.usuario.rut);

  return {
    operativoId,
    inscripcionId,
    animalId,
    tipo: resultado.tipo,
    asistio: true,
    veterinarioRut: req.usuario.rut || "",
    veterinarioNombre: req.usuario.nombre || "",
    observaciones: String(datos.observaciones || "").trim(),
    detalleClinico: resultado.detalle,
    altaMedica: Boolean(datos.altaMedica),
    fechaAtencion: resultado.fecha.toISOString()
  };
}

// Consultar el procedimiento clínico de una inscripción
router.get("/", requerirPerfil(), async (req, res) => {
  try {
    const { id, inscId } = req.params;

    if (dbConectada()) {
      const registro = await Procedimiento.findOne({
        operativoId: id,
        inscripcionId: inscId
      }).lean();

      if (!registro) {
        return enviarError(res, 404, "PROCEDIMIENTO_NO_ENCONTRADO", "No existe registro clínico para esta inscripción");
      }
      return res.status(200).json({ datos: registro });
    }

    const local = procedimientosMemoria.find(
      (p) => p.operativoId === id && p.inscripcionId === inscId
    );
    if (!local) {
      return enviarError(res, 404, "PROCEDIMIENTO_NO_ENCONTRADO", "No existe registro clínico para esta inscripción");
    }
    return res.status(200).json({ datos: local });
  } catch {
    return enviarError(res, 500, "ERROR_CONSULTAR_PROCEDIMIENTO", "No se pudo obtener el procedimiento");
  }
});

// HU-04: el funcionario confirma que el animal asistió
router.patch("/asistencia", requerirPerfil(["funcionario", "veterinario", "admin"]), async (req, res) => {
  try {
    if (!dbConectada()) {
      return enviarError(res, 503, "DB_NO_DISPONIBLE", "Base de datos no disponible");
    }

    const resultado = await confirmarAsistencia({
      operativoId: req.params.id,
      inscId: req.params.inscId
    });

    if (!resultado.ok) {
      return enviarError(res, resultado.status, resultado.codigo, resultado.mensaje);
    }

    return res.status(200).json({ id: resultado.datos._id, datos: resultado.datos });
  } catch {
    return enviarError(res, 500, "ERROR_ASISTENCIA", "No se pudo confirmar la asistencia");
  }
});

// HU-04 y HU-10: el veterinario registra la atención clínica y el alta médica
router.post("/", requerirPerfil(["veterinario", "admin"]), async (req, res) => {
  try {
    const { id, inscId } = req.params;
    const faltantes = validarCamposRequeridos(req.body, ["tipo"]);
    if (faltantes.length > 0) {
      return enviarError(res, 400, "DATOS_INVALIDOS", "El campo 'tipo' es obligatorio (esterilizacion, chipeo o control_postoperatorio)");
    }

    if (dbConectada()) {
      if (!mongoose.Types.ObjectId.isValid(inscId)) {
        return enviarError(res, 404, "INSCRIPCION_NO_ENCONTRADA", "La inscripción indicada no existe");
      }

      const inscripcion = await Inscripcion.findOne({ _id: inscId, operativoId: id });
      if (!inscripcion) {
        return enviarError(res, 404, "INSCRIPCION_NO_ENCONTRADA", "La inscripción no pertenece a este operativo");
      }

      // Solo se atiende a quien tiene cupo: inscrito, asistio o atendido (control posterior)
      if (!["inscrito", "asistio", "atendido"].includes(inscripcion.estado)) {
        return enviarError(
          res,
          409,
          "ESTADO_NO_ATENDIBLE",
          `No se puede atender una inscripción con estado ${inscripcion.estado}`
        );
      }

      const registro = armarRegistro(req, id, inscId, inscripcion.animalId);
      const creado = await Procedimiento.create(registro);

      inscripcion.estado = "atendido";
      await inscripcion.save();

      return res.status(201).json({ id: creado._id, datos: creado });
    }

    // Sin MongoDB (solo pruebas locales): hay que indicar el animalId en el body
    const animalId = String(req.body.animalId || "").trim();
    if (!animalId) {
      return enviarError(res, 400, "DATOS_INVALIDOS", "En modo memoria local debe incluir animalId");
    }

    const creadoLocal = {
      _id: `proc_${Date.now()}`,
      ...armarRegistro(req, id, inscId, animalId),
      createdAt: new Date().toISOString()
    };
    procedimientosMemoria.push(creadoLocal);

    return res.status(201).json({ id: creadoLocal._id, datos: creadoLocal });
  } catch (err) {
    // Los errores de validación de la fábrica traen status 400
    if (err.status) {
      return enviarError(res, err.status, err.codigo || "DATOS_INVALIDOS", err.message);
    }
    return enviarError(res, 500, "ERROR_REGISTRAR_PROCEDIMIENTO", "No se pudo registrar el procedimiento clínico");
  }
});

module.exports = router;