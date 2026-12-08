// Pruebas de reglas y endpoints del Módulo 2 (no necesitan MongoDB ni internet)
const test = require("node:test");
const assert = require("node:assert/strict");
const app = require("../src/app");
const Inscripcion = require("../src/models/Inscripcion");
const { ProcedimientoFactory } = require("../src/services/procedimientoFactory");

let servidor;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    servidor = app.listen(0, () => {
      const { port } = servidor.address();
      baseUrl = `http://127.0.0.1:${port}/api/operativos`;
      resolve();
    });
  });
});

test.after(async () => {
  if (servidor) {
    await new Promise((resolve) => servidor.close(resolve));
  }
});

test("GET /salud responde estado ok", async () => {
  const res = await fetch(`${baseUrl}/salud`);
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.estado, "ok");
});

test("GET / sin autorización devuelve 401", async () => {
  const res = await fetch(baseUrl);
  assert.equal(res.status, 401);
});

test("GET /ruta/inexistente devuelve 404 con estructura estándar", async () => {
  const res = await fetch(`${baseUrl}/ruta/inexistente`);
  const data = await res.json();
  assert.equal(res.status, 404);
  const codigo = data.codigo || data.error?.codigo;
  assert.equal(codigo, "NO_ENCONTRADO");
});

// Si una ruta no está montada en app.js respondería 404 en vez de 401
test("las rutas de HU-01, HU-03, HU-09 y HU-12 están montadas (401 sin token)", async () => {
  const pruebas = [
    ["GET", "/animales/SIM-000001"],
    ["GET", "/notificaciones"],
    ["GET", "/bloqueos/11111111-1"],
    ["PATCH", "/abc/inscripciones/def/inasistencia"],
    ["PATCH", "/abc/inscripciones/def/procedimiento/asistencia"],
    ["PATCH", "/abc/inscripciones/def/cancelar"],
    ["DELETE", "/abc"]
  ];

  for (const [metodo, ruta] of pruebas) {
    const res = await fetch(`${baseUrl}${ruta}`, { method: metodo });
    assert.equal(res.status, 401, `${metodo} ${ruta} debería responder 401`);
  }
});

test("Inscripcion acepta todos los estados del sistema", () => {
  const permitidos = Inscripcion.schema.path("estado").enumValues;
  for (const estado of ["inscrito", "lista_espera", "atendido", "cancelado", "no_asistio", "asistio"]) {
    assert.ok(permitidos.includes(estado), `falta el estado ${estado}`);
  }
});

test("Factory valida los datos de esterilización y chipeo (HU-10)", () => {
  const ok = ProcedimientoFactory.crearProcedimiento("esterilizacion", {
    pesoAnimal: 8.5,
    tipoAnestesia: "inhalatoria"
  });
  assert.doesNotThrow(() => ok.validar());

  const chipMalo = ProcedimientoFactory.crearProcedimiento("chipeo", {
    numeroChip: "123",
    ubicacionChip: "cuello"
  });
  assert.throws(() => chipMalo.validar(), (err) => err.status === 400);
});