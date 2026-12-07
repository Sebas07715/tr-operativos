// HU-12: ruta para registrar que un animal no asistió al operativo desde el funcionario
const express = require("express");
const { requerirPerfil } = require("../middlewares/auth");
const { registrarInasistencia } = require("../services/inasistenciasService");
const { enviarError } = require("../middlewares/validaciones");

const router = express.Router();

// Esta ruta se monta en /api/operativos, por eso el path incluye ":id/inscripciones"
// URL final: PATCH /api/operativos/:id/inscripciones/:inscId/inasistencia
router.patch(
  "/:id/inscripciones/:inscId/inasistencia",
  requerirPerfil(["funcionario", "veterinario"]),
  async (req, res) => {
    try {
      const resultado = await registrarInasistencia({
        operativoId: req.params.id,
        inscId: req.params.inscId
      });

      if (!resultado.ok) {
        return enviarError(res, resultado.status, resultado.codigo, resultado.mensaje);
      }

      return res.status(200).json({
        id: resultado.datos._id,
        datos: resultado.datos,
        bloqueo: resultado.bloqueo
      });
    } catch {
      return enviarError(res, 500, "ERROR_INASISTENCIA", "No se pudo registrar la inasistencia");
    }
  }
);

module.exports = router;