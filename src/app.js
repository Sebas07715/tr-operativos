const path = require("path");
const express = require("express");
const cors = require("cors");

const saludRoutes = require("./routes/salud.routes");
const animalesRoutes = require("./routes/animales.routes");
const bloqueosRoutes = require("./routes/bloqueos.routes");
const notificacionesRoutes = require("./routes/notificaciones.routes");
const operativosRoutes = require("./routes/operativos.routes");
const inscripcionesRoutes = require("./routes/inscripciones.routes");
const inasistenciasRoutes = require("./routes/inasistencias.routes");
const procedimientosRoutes = require("./routes/procedimientos.routes");
const { enviarError } = require("./middlewares/validaciones");

const app = express();

// Configuración básica
app.disable("x-powered-by");
app.use(cors());
app.use(express.json());

// Interfaz web del módulo (carpeta public)
app.use(express.static(path.join(__dirname, "..", "public")));

// 1. Rutas fijas primero: si van después de "/:id", Express las confunde con un id
app.use("/api/operativos", saludRoutes);          // /salud, /sesion, /catalogos/:tipo, /m1/animales/:animalId
app.use("/api/operativos", animalesRoutes);       // HU-01 y HU-11: /animales/:animalId
app.use("/api/operativos", bloqueosRoutes);       // HU-09: /bloqueos/:rut
app.use("/api/operativos", notificacionesRoutes); // HU-03: /notificaciones

// 2. Operativos (HU-06): incluye las rutas con "/:id"
app.use("/api/operativos", operativosRoutes);

// 3. Inscripciones, lista de espera y cancelación (HU-02 / HU-07 / HU-08)
app.use("/api/operativos/:id/inscripciones", inscripcionesRoutes);

// 4. Inasistencia (HU-12) y procedimientos clínicos / asistencia (HU-04 / HU-10)
app.use("/api/operativos", inasistenciasRoutes);
app.use("/api/operativos/:id/inscripciones/:inscId/procedimiento", procedimientosRoutes);

// 5. Si ninguna ruta respondió, 404; los errores inesperados van al final
app.use((req, res) => {
  return enviarError(res, 404, "NO_ENCONTRADO", "Ruta o recurso no encontrado");
});

app.use((err, req, res, next) => {
  console.error(err);
  return enviarError(res, 500, "ERROR_INTERNO", "Error interno del servidor");
});

module.exports = app;