// Carga inicial de 2 operativos de ejemplo.
// Las sedes y especies NO se inventan: se leen con GET desde el catálogo del Núcleo.
require("dotenv").config();
const mongoose = require("mongoose");
const Operativo = require("../src/models/Operativo");
const { consultarCatalogoNucleo } = require("../src/services/nucleoClient");

// El catálogo puede llegar como array, { items }, { datos } o { data }
function extraerLista(respuesta) {
  if (Array.isArray(respuesta)) return respuesta;
  for (const clave of ["items", "datos", "data", "resultados"]) {
    if (respuesta && respuesta[clave] !== undefined) {
      return extraerLista(respuesta[clave]);
    }
  }
  return [];
}

// Mismo campo que valida el backend al crear un operativo: codigo, id o nombre
function valorCatalogo(item) {
  if (typeof item === "string") return item;
  return String(item.codigo || item.id || item.nombre || "");
}

async function ejecutarSeed() {
  if (!process.env.MONGODB_URI) {
    console.error("Falta MONGODB_URI en el archivo .env");
    process.exit(1);
  }

  const sedes = extraerLista(await consultarCatalogoNucleo("sedes")).map(valorCatalogo).filter(Boolean);
  const especies = extraerLista(await consultarCatalogoNucleo("especies")).map(valorCatalogo).filter(Boolean);
  if (sedes.length === 0 || especies.length === 0) {
    console.error("El Núcleo no devolvió sedes o especies. No se creó ningún operativo.");
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGODB_URI);

  const existentes = await Operativo.countDocuments();
  if (existentes > 0) {
    console.log(`Ya existen ${existentes} operativos registrados. No se duplicaron datos.`);
    await mongoose.disconnect();
    return;
  }

  const enDosDias = new Date(Date.now() + 48 * 60 * 60 * 1000);
  const finEnDosDias = new Date(enDosDias.getTime() + 6 * 60 * 60 * 1000);

  const enUnaSemana = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const finEnUnaSemana = new Date(enUnaSemana.getTime() + 6 * 60 * 60 * 1000);

  await Operativo.insertMany([
    {
      sede: sedes[0],
      fechaInicio: enDosDias.toISOString(),
      fechaTermino: finEnDosDias.toISOString(),
      especiesAtendidas: especies,
      bloquesHorarios: ["09:00-12:00", "14:00-17:00"],
      funcionarioResponsable: "17777777-3",
      cuposTotales: 20,
      cuposDisponibles: 20,
      estado: "disponible"
    },
    {
      sede: sedes[1] || sedes[0],
      fechaInicio: enUnaSemana.toISOString(),
      fechaTermino: finEnUnaSemana.toISOString(),
      especiesAtendidas: especies,
      bloquesHorarios: ["09:30-13:30"],
      funcionarioResponsable: "17777777-3",
      cuposTotales: 15,
      cuposDisponibles: 15,
      estado: "disponible"
    }
  ]);

  console.log("Seed ejecutado correctamente: 2 operativos creados.");
  await mongoose.disconnect();
}

ejecutarSeed().catch((err) => {
  console.error("Error al ejecutar seed:", err.message);
  process.exit(1);
});