const mongoose = require("mongoose");

const ESTADOS_INSCRIPCION = [
  "inscrito",
  "lista_espera",
  "asistio",
  "atendido",
  "no_asistio",
  "cancelado"
];

const inscripcionSchema = new mongoose.Schema(
  {
    operativoId: { type: String, required: true, index: true },
    animalId: { type: String, required: true, trim: true },
    tutorRut: { type: String, required: true, trim: true },
    tipoProcedimiento: {
      type: String,
      enum: ["esterilizacion", "chipeo", "ambos"],
      default: "esterilizacion"
    },
    bloqueHorario: { type: String, default: "" },
    estado: {
      type: String,
      enum: ESTADOS_INSCRIPCION,
      required: true
    },
    posicionEspera: { type: Number, default: null },
    fechaCancelacion: { type: Date, default: null },
    registradoPor: { type: String, required: true }
  },
  { timestamps: true }
);

module.exports = mongoose.model("Inscripcion", inscripcionSchema);
module.exports.ESTADOS_INSCRIPCION = ESTADOS_INSCRIPCION;