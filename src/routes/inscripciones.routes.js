const express = require("express");
const mongoose = require("mongoose");
const Operativo = require("../models/Operativo");
const Inscripcion = require("../models/Inscripcion");
const { requerirPerfil } = require("../middlewares/auth");
const { validarElegibilidadAnimal } = require("../services/elegibilidadInscripcion");
const { asignarCupoOEspera, recalcularCuposMemoria } = require("../services/cupoService");
const { operativosMemoria } = require("./operativos.routes");
const { consultarBloqueo } = require("../services/bloqueoService");
const { cancelarInscripcion } = require("../services/inscripcionesService");
const { notificarSeguro } = require("../services/notificacionesService");
const {
  enviarError,
  obtenerPaginacion,
  validarCamposRequeridos
} = require("../middlewares/validaciones");

const router = express.Router({ mergeParams: true });


const inscripcionesMemoria = [];

function dbConectada() {
  return mongoose.connection.readyState === 1;
}

// HU-05: vecino y comunitario solo ven sus propias inscripciones
function esTutor(usuario) {
  return ["vecino", "comunitario"].includes(usuario.perfil);
}

// Listar inscripciones de un operativo (paginado)
router.get("/", requerirPerfil(), async (req, res) => {
  try {
    const { id } = req.params;
    const { page, limit, skip } = obtenerPaginacion(req.query);

    if (dbConectada()) {
      const filtro = { operativoId: id };
      if (esTutor(req.usuario)) {
        filtro.tutorRut = req.usuario.rut;
      }

      const [items, total] = await Promise.all([
        Inscripcion.find(filtro).sort({ createdAt: 1 }).skip(skip).limit(limit).lean(),
        Inscripcion.countDocuments(filtro)
      ]);

      return res.status(200).json({
        page,
        limit,
        total,
        totalPaginas: Math.ceil(total / limit) || 1,
        datos: items
      });
    }

    const filtradas = inscripcionesMemoria.filter(
      (ins) =>
        ins.operativoId === id && (!esTutor(req.usuario) || ins.tutorRut === req.usuario.rut)
    );
    const total = filtradas.length;
    const datos = filtradas.slice(skip, skip + limit);

    return res.status(200).json({
      page,
      limit,
      total,
      totalPaginas: Math.ceil(total / limit) || 1,
      datos
    });
  } catch {
    return enviarError(res, 500, "ERROR_LISTAR_INSCRIPCIONES", "No se pudieron obtener las inscripciones");
  }
});

// HU-07 y HU-02: inscribir un animal (si no hay cupo queda en lista de espera)
router.post(
  "/",
  requerirPerfil(["vecino", "comunitario", "funcionario", "admin"]),
  async (req, res) => {
    try {
      const { id } = req.params;
      const faltantes = validarCamposRequeridos(req.body, ["animalId"]);
      if (faltantes.length > 0) {
        return enviarError(res, 400, "DATOS_INVALIDOS", "El campo animalId es obligatorio");
      }

      const animalId = String(req.body.animalId).trim();
      const tipoProcedimiento = req.body.tipoProcedimiento || "esterilizacion";
      if (!["esterilizacion", "chipeo", "ambos"].includes(tipoProcedimiento)) {
        return enviarError(
          res,
          400,
          "PROCEDIMIENTO_INVALIDO",
          "tipoProcedimiento debe ser esterilizacion, chipeo o ambos"
        );
      }

      let operativoDoc = null;
      if (dbConectada()) {
        if (!mongoose.Types.ObjectId.isValid(id)) {
          return enviarError(res, 404, "OPERATIVO_NO_ENCONTRADO", "El operativo indicado no existe");
        }
        operativoDoc = await Operativo.findById(id);
        if (!operativoDoc) {
          return enviarError(res, 404, "OPERATIVO_NO_ENCONTRADO", "El operativo indicado no existe");
        }
        if (operativoDoc.estado === "cerrado") {
          return enviarError(res, 409, "OPERATIVO_CERRADO", "El operativo está cerrado para inscripciones");
        }
      } else {
        
        operativoDoc = operativosMemoria.find((op) => op._id === id) || null;
      }

      // Consulta al M1 (solo GET): el animal debe existir y ser elegible
      const elegibilidad = await validarElegibilidadAnimal({
        animalId,
        tipoProcedimiento,
        tutorRutSolicitado: req.body.tutorRut,
        usuarioRut: req.usuario.rut,
        authHeader: req.headers.authorization
      });

      if (!elegibilidad.ok) {
        return enviarError(res, elegibilidad.status, elegibilidad.codigo, elegibilidad.mensaje);
      }

      // HU-09: un tutor bloqueado por inasistencias reiteradas no puede inscribir
      const bloqueo = await consultarBloqueo(elegibilidad.rutTutor);
      if (bloqueo.bloqueado) {
        return enviarError(
          res,
          409,
          "RESPONSABLE_BLOQUEADO",
          `Responsable bloqueado por inasistencias reiteradas hasta ${bloqueo.hasta}`
        );
      }

      const dbActiva = dbConectada();

      // Un animal solo puede tener UNA inscripción activa (en cualquier operativo)
      const yaInscrito = dbActiva
        ? await Inscripcion.findOne({
            animalId,
            estado: { $in: ["inscrito", "lista_espera"] }
          })
        : inscripcionesMemoria.find(
            (ins) => ins.animalId === animalId && ["inscrito", "lista_espera"].includes(ins.estado)
          );
      if (yaInscrito) {
        return enviarError(
          res,
          409,
          "ANIMAL_YA_INSCRITO",
          "El animal ya tiene una inscripción activa. Cancélala antes de inscribirlo de nuevo"
        );
      }

      // Decide si queda con cupo o en lista de espera
      const { estado, posicionEspera } = await asignarCupoOEspera({
        dbActiva,
        operativoId: id,
        operativoDoc,
        inscripcionesMemoria
      });

      const payload = {
        operativoId: id,
        animalId,
        tutorRut: elegibilidad.rutTutor,
        tipoProcedimiento,
        bloqueHorario: req.body.bloqueHorario ? String(req.body.bloqueHorario).trim() : "",
        estado,
        posicionEspera,
        registradoPor: req.usuario.rut || req.usuario.nombre || "usuario"
      };

      let creada;
      if (dbActiva) {
        creada = await Inscripcion.create(payload);
      } else {
        creada = {
          _id: `insc_${Date.now()}`,
          ...payload,
          createdAt: new Date().toISOString()
        };
        inscripcionesMemoria.push(creada);
        recalcularCuposMemoria(operativoDoc, inscripcionesMemoria); // descuenta el cupo
      }

      // HU-03: avisa al tutor si quedó inscrito o en lista de espera
      await notificarSeguro({
        tutorRut: creada.tutorRut,
        operativoId: String(id),
        inscripcionId: String(creada._id),
        animalId,
        tipoEvento: estado === "inscrito" ? "inscripcion" : "lista_espera",
        mensaje:
          estado === "inscrito"
            ? `${animalId} quedó inscrito en el operativo ${id}`
            : `${animalId} quedó en lista de espera (posición ${posicionEspera}) en el operativo ${id}`
      });

      return res.status(201).json({ id: creada._id, datos: creada });
    } catch {
      return enviarError(res, 500, "ERROR_INSCRIBIR", "No se pudo procesar la inscripción");
    }
  }
);

// HU-08: cancelar una inscripción activa 
router.patch(
  "/:inscId/cancelar",
  requerirPerfil(["vecino", "comunitario", "admin"]),
  async (req, res) => {
    try {
      const resultado = await cancelarInscripcion({
        dbActiva: dbConectada(),
        operativoId: req.params.id,
        inscId: req.params.inscId,
        usuario: req.usuario,
        inscripcionesMemoria
      });

      if (!resultado.ok) {
        return enviarError(res, resultado.status, resultado.codigo, resultado.mensaje);
      }

      if (!dbConectada()) {
        // Sin MongoDB: devuelve el cupo liberado
        const operativoMem = operativosMemoria.find((op) => op._id === req.params.id);
        recalcularCuposMemoria(operativoMem, inscripcionesMemoria);
      }

      return res.status(200).json({
        id: resultado.datos._id,
        datos: resultado.datos,
        promovida: resultado.promovida
      });
    } catch {
      return enviarError(res, 500, "ERROR_CANCELAR_INSCRIPCION", "No se pudo cancelar la inscripción");
    }
  }
);

module.exports = router;