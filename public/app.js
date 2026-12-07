const API = "/api/operativos";
const NUCLEO_BASE = (window.NUCLEO_URL || "https://nucleo-tr.onrender.com").replace(/\/+$/, "");

const estado = {
  token: localStorage.getItem("tokenOp") || "",
  usuario: JSON.parse(localStorage.getItem("usuarioOp") || "null"),
  operativoActual: null,
  inscripcionesPorOperativo: {},
  nombresSedes: {} // código de sede -> nombre, para mostrarlo en la lista
};

const $ = (id) => document.getElementById(id);

// ===== Utilidades comunes (HU-05) =====

function mostrarMensaje(texto, esError = false) {
  const msg = $("mensaje");
  if (!msg) return;
  msg.textContent = texto || "";
  msg.className = esError ? "error" : "ok";
}

function normalizarRut(rut = "") {
  return String(rut).replace(/\./g, "").replace(/\s+/g, "").trim().toLowerCase();
}

function perfilActual() {
  return estado.usuario?.perfil || "";
}

function esTutor() {
  return ["vecino", "comunitario"].includes(perfilActual());
}

// Agrega una línea de texto a una lista (textContent evita inyectar HTML)
function agregarItem(ul, texto) {
  const li = document.createElement("li");
  const span = document.createElement("span");
  span.textContent = texto;
  li.appendChild(span);
  ul.appendChild(li);
  return li;
}

function agregarBoton(li, texto, accion) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = texto;
  btn.addEventListener("click", accion);
  li.appendChild(btn);
}

// Los catálogos pueden llegar como array, { items }, { datos } o { data }
function extraerLista(respuesta) {
  if (Array.isArray(respuesta)) return respuesta;
  for (const clave of ["items", "datos", "data", "resultados"]) {
    if (respuesta && respuesta[clave] !== undefined) {
      return extraerLista(respuesta[clave]);
    }
  }
  return [];
}

// Llamada a la API de este módulo con el token de sesión
async function pedirApi(ruta, opciones = {}, silenciar404 = false) {
  const headers = {
    "Content-Type": "application/json",
    ...(opciones.headers || {})
  };
  if (estado.token) {
    headers.Authorization = `Bearer ${estado.token}`;
  }

  const resp = await fetch(`${API}${ruta}`, { ...opciones, headers });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    if (silenciar404 && resp.status === 404) {
      return null;
    }
    if (resp.status === 401 && estado.token) {
      cerrarSesion("Tu sesión expiró, inicia sesión de nuevo");
    }
    const err = new Error(data.error?.mensaje || data.mensaje || "Error en la consulta");
    err.status = resp.status;
    throw err;
  }
  return data;
}

// HU-05: muestra u oculta las secciones según el perfil (atributo data-perfiles del HTML)
function ajustarPorPerfil() {
  const perfil = perfilActual();
  document.querySelectorAll("[data-perfiles]").forEach((sec) => {
    const permitidos = sec.getAttribute("data-perfiles").split(/\s+/).filter(Boolean);
    sec.hidden = !permitidos.includes(perfil);
  });
}

function refrescarPantalla() {
  const activo = Boolean(estado.token && estado.usuario);
  $("login").hidden = activo;
  $("app").hidden = !activo;
  $("salir").hidden = !activo;

  if (activo) {
    $("quien").textContent = `${estado.usuario.nombre || estado.usuario.rut} (${estado.usuario.perfil})`;
    ajustarPorPerfil();
    cargarPantalla();
  } else {
    $("quien").textContent = "";
  }
}

async function cargarPantalla() {
  await cargarCatalogos(); // primero los catálogos, para mostrar el nombre de cada sede
  cargarOperativos();
  cargarMisInscripciones();
  cargarNotificaciones();
}

// ===== Inicio y cierre de sesión =====

function cerrarSesion(texto) {
  estado.token = "";
  estado.usuario = null;
  estado.operativoActual = null;
  estado.inscripcionesPorOperativo = {};
  localStorage.removeItem("tokenOp");
  localStorage.removeItem("usuarioOp");
  mostrarMensaje(texto || "Sesión cerrada");
  refrescarPantalla();
}

$("formLogin").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    const resp = await fetch(`${NUCLEO_BASE}/api/nucleo/sesiones`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        rut: $("rut").value.trim(),
        clave: $("clave").value
      })
    });

    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(data.error?.mensaje || data.mensaje || "Error al iniciar sesión");
    }

    estado.token = data.token;
    estado.usuario = data.usuario || {
      rut: data.rut,
      perfil: data.perfil,
      nombre: data.nombre
    };
    localStorage.setItem("tokenOp", estado.token);
    localStorage.setItem("usuarioOp", JSON.stringify(estado.usuario));
    $("clave").value = "";
    mostrarMensaje("Sesión iniciada");
    refrescarPantalla();
  } catch (err) {
    mostrarMensaje(err.message, true);
  }
});

$("salir").addEventListener("click", () => cerrarSesion("Sesión cerrada"));

// ===== HU-06: catálogos (GET al Núcleo) y creación de operativos =====

function llenarSelect(select, lista, textoVacio) {
  select.innerHTML = "";
  if (lista.length === 0) {
    const vacio = document.createElement("option");
    vacio.value = "";
    vacio.textContent = textoVacio;
    select.appendChild(vacio);
    return;
  }
  lista.forEach(({ valor, nombre }) => {
    const opcion = document.createElement("option");
    opcion.value = valor;
    opcion.textContent = nombre;
    select.appendChild(opcion);
  });
}

// El valor es el mismo campo que valida el backend: codigo, id o nombre
function leerItemCatalogo(item) {
  if (typeof item === "string") return { valor: item, nombre: item };
  const valor = String(item.codigo || item.id || item.nombre || "");
  return { valor, nombre: item.nombre || valor };
}

async function cargarCatalogos() {
  try {
    const [respSedes, respEspecies] = await Promise.all([
      pedirApi("/catalogos/sedes"),
      pedirApi("/catalogos/especies")
    ]);

    const sedes = extraerLista(respSedes).map(leerItemCatalogo).filter((s) => s.valor);
    const especies = extraerLista(respEspecies).map(leerItemCatalogo).filter((e) => e.valor);

    estado.nombresSedes = {};
    sedes.forEach((s) => {
      estado.nombresSedes[s.valor] = s.nombre;
    });

    llenarSelect($("sedeId"), sedes, "No hay sedes disponibles");
    llenarSelect($("especies"), especies, "No hay especies disponibles");
  } catch (err) {
    llenarSelect($("sedeId"), [], "No se pudieron cargar las sedes");
    llenarSelect($("especies"), [], "No se pudieron cargar las especies");
    if (perfilActual() === "funcionario") {
      mostrarMensaje(`No se pudieron cargar los catálogos: ${err.message}`, true);
    }
  }
}

$("formOperativo").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (perfilActual() !== "funcionario") {
    return mostrarMensaje("Solo el perfil funcionario puede crear operativos", true);
  }

  const sede = $("sedeId").value;
  const especies = Array.from($("especies").selectedOptions)
    .map((o) => o.value)
    .filter(Boolean);
  const inicio = new Date($("fechaInicio").value);
  const termino = new Date($("fechaTermino").value);

  if (!sede) {
    return mostrarMensaje("Elige una sede (si la lista está vacía, falló la carga del catálogo)", true);
  }
  if (especies.length === 0) {
    return mostrarMensaje("Elige al menos una especie", true);
  }
  if (Number.isNaN(inicio.getTime()) || Number.isNaN(termino.getTime()) || termino < inicio) {
    return mostrarMensaje("Revisa las fechas: el término no puede ser anterior al inicio", true);
  }

  try {
    const bloquesHorarios = $("bloques").value.split(",").map((b) => b.trim()).filter(Boolean);

    await pedirApi("", {
      method: "POST",
      body: JSON.stringify({
        sede,
        especiesAtendidas: especies,
        fechaInicio: inicio.toISOString(),
        fechaTermino: termino.toISOString(),
        cuposTotales: Number($("cupos").value),
        bloquesHorarios
      })
    });
    mostrarMensaje("Operativo creado");
    $("formOperativo").reset();
    cargarOperativos();
  } catch (err) {
    mostrarMensaje(err.message, true);
  }
});

// ===== Lista de operativos (HU-06) con acciones según perfil (HU-05) =====

async function cargarOperativos() {
  const ul = $("listaOperativos");
  ul.innerHTML = "";

  try {
    const data = await pedirApi("");
    const lista = data.items || data.datos || [];
    const perfil = perfilActual();

    if (lista.length === 0) {
      agregarItem(ul, "No hay operativos registrados todavía.");
      return;
    }

    lista.forEach((op) => {
      const opId = op._id || op.id;
      const sede = estado.nombresSedes[op.sede] || op.sede;
      const fecha = op.fechaInicio ? new Date(op.fechaInicio).toLocaleString("es-CL") : "sin fecha";
      const especies = (op.especiesAtendidas || []).join(", ");
      const bloques = (op.bloquesHorarios || []).join(", ") || "sin bloques";

      const li = agregarItem(
        ul,
        `${sede} · ${fecha} · Especies: ${especies} · Bloques: ${bloques} · Estado: ${op.estado} · Cupos: ${op.cuposDisponibles}/${op.cuposTotales}`
      );

      if (esTutor()) {
        agregarBoton(li, "Inscribir", () => inscribir(opId));
      }
      if (["funcionario", "veterinario", "jefatura", "admin"].includes(perfil)) {
        agregarBoton(li, "Ver inscripciones", () => cargarInscripcionesOperativo(opId));
      }
    });
  } catch (err) {
    mostrarMensaje(err.message, true);
  }
}

// ===== HU-07 y HU-02: inscribir (si no hay cupo queda en lista de espera) =====

function animalYaInscritoEnOperativo(operativoId, animalId) {
  const inscs = estado.inscripcionesPorOperativo[operativoId] || [];
  return inscs.some(
    (i) =>
      String(i.animalId || "").trim().toLowerCase() === String(animalId || "").trim().toLowerCase() &&
      ["inscrito", "lista_espera"].includes(i.estado)
  );
}

async function inscribir(operativoId) {
  if (!esTutor()) {
    return mostrarMensaje("Tu rol no tiene permiso para inscribir animales", true);
  }

  const animalId = $("animalId").value.trim();
  const tipoProcedimiento = $("tipo").value;
  if (!animalId) {
    return mostrarMensaje("Ingresa el ID del animal (ej: SIM-000001)", true);
  }
  if (animalYaInscritoEnOperativo(operativoId, animalId)) {
    return mostrarMensaje(`El animal ${animalId} ya está inscrito en este operativo`, true);
  }

  try {
    const data = await pedirApi(`/${operativoId}/inscripciones`, {
      method: "POST",
      body: JSON.stringify({ animalId, tipoProcedimiento })
    });

    const insc = data.datos || {};
    if (insc.estado === "lista_espera") {
      mostrarMensaje(`No había cupos: quedaste en lista de espera (posición ${insc.posicionEspera})`);
    } else {
      mostrarMensaje("Inscripción registrada: tienes cupo");
    }

    await cargarMisInscripciones();
    await cargarOperativos();
    await cargarNotificaciones();
  } catch (err) {
    mostrarMensaje(err.message, true);
  }
}

// ===== HU-08: mis inscripciones y cancelación =====

async function cargarMisInscripciones() {
  if (!esTutor()) return;
  const ul = $("listaMias");
  ul.innerHTML = "";

  try {
    const opsData = await pedirApi("");
    const ops = opsData.items || opsData.datos || [];
    const miRut = normalizarRut(estado.usuario.rut);
    let hayInscripciones = false;

    for (const op of ops) {
      const opId = op._id || op.id;
      const insData = await pedirApi(`/${opId}/inscripciones`, {}, true);
      const listaIns = insData?.datos || [];
      const mias = listaIns.filter((i) => normalizarRut(i.tutorRut) === miRut);
      estado.inscripcionesPorOperativo[opId] = mias;

      mias.forEach((ins) => {
        hayInscripciones = true;
        const espera = ins.estado === "lista_espera" ? ` (posición ${ins.posicionEspera})` : "";
        const li = agregarItem(ul, `Operativo ${opId} · Animal ${ins.animalId} · Estado: ${ins.estado}${espera}`);

        if (["inscrito", "lista_espera"].includes(ins.estado)) {
          agregarBoton(li, "Cancelar", () => cancelar(opId, ins._id || ins.id, ins.tutorRut));
        }
      });
    }

    if (!hayInscripciones) {
      agregarItem(ul, "Aún no tienes inscripciones.");
    }
  } catch {
    agregarItem(ul, "No se pudieron cargar tus inscripciones.");
  }
}

async function cancelar(operativoId, inscId, tutorRut = "") {
  const perfil = perfilActual();
  const esDuenio = tutorRut && normalizarRut(tutorRut) === normalizarRut(estado.usuario?.rut || "");

  if (esTutor() && !esDuenio) {
    return mostrarMensaje("Solo puedes cancelar inscripciones de tu propio animal", true);
  }
  if (!["vecino", "comunitario", "admin"].includes(perfil)) {
    return mostrarMensaje("Tu rol no tiene permiso para cancelar inscripciones", true);
  }

  try {
    await pedirApi(`/${operativoId}/inscripciones/${inscId}/cancelar`, { method: "PATCH" });
    mostrarMensaje("Inscripción cancelada");
    if (esTutor()) {
      await cargarMisInscripciones();
      await cargarNotificaciones();
    }
    if (estado.operativoActual) {
      await cargarInscripcionesOperativo(estado.operativoActual);
    }
    await cargarOperativos();
  } catch (err) {
    mostrarMensaje(err.message || "No se pudo cancelar la inscripción", true);
  }
}

// ===== HU-03: notificaciones =====

async function cargarNotificaciones() {
  if (!esTutor()) return;
  const ul = $("listaNotificaciones");
  ul.innerHTML = "";

  try {
    const data = await pedirApi("/notificaciones", {}, true);
    const lista = data?.datos || [];

    if (lista.length === 0) {
      agregarItem(ul, "Sin notificaciones por el momento.");
      return;
    }

    lista.forEach((n) => {
      const li = agregarItem(ul, `${n.mensaje} ${n.leida ? "(leída)" : ""}`);
      if (!n.leida) {
        agregarBoton(li, "Marcar leída", async () => {
          try {
            await pedirApi(`/notificaciones/${n._id || n.id}/leer`, { method: "PATCH" });
          } catch (err) {
            mostrarMensaje(err.message, true);
          }
          cargarNotificaciones();
        });
      }
    });
  } catch {
    agregarItem(ul, "Sin notificaciones por el momento.");
  }
}

// ===== HU-01 y HU-11: consultar el animal en el M1 =====

$("formAnimal").addEventListener("submit", async (e) => {
  e.preventDefault();
  const salida = $("resultadoAnimal");
  salida.textContent = "Consultando...";
  salida.className = "resultado";

  try {
    const animalId = encodeURIComponent($("consultaAnimalId").value.trim());
    const data = await pedirApi(`/animales/${animalId}`);
    const a = data.datos;

    const chip = a.tieneMicrochip ? `sí (${a.microchip})` : "no";
    const partes = [
      `Animal ${a.animalId} ${a.nombre ? "(" + a.nombre + ")" : ""}`,
      `Estado en el registro: ${a.estadoRegistro}`,
      `¿Ya tiene microchip?: ${chip}`,
      `¿Puede chipearse?: ${a.puedeChipearse ? "sí" : "no"}`,
      `¿Elegible para operativo?: ${a.elegibleParaOperativo ? "sí" : "no"}`
    ];
    if (a.motivosBloqueo && a.motivosBloqueo.length > 0) {
      partes.push(`Motivos: ${a.motivosBloqueo.join("; ")}`);
    }
    salida.textContent = partes.join(" · ");
  } catch (err) {
    salida.textContent = err.message;
    salida.className = "resultado error";
  }
});

// ===== HU-09: consultar bloqueo de un tutor =====

$("formBloqueo").addEventListener("submit", async (e) => {
  e.preventDefault();
  const salida = $("resultadoBloqueo");
  salida.textContent = "Consultando...";
  salida.className = "resultado";

  try {
    const rut = encodeURIComponent($("consultaRut").value.trim());
    const b = await pedirApi(`/bloqueos/${rut}`);

    salida.textContent = b.bloqueado
      ? `El tutor ${b.rut} está bloqueado hasta ${new Date(b.hasta).toLocaleString("es-CL")} (faltas seguidas: ${b.faltasConsecutivas})`
      : `El tutor ${b.rut} no está bloqueado (faltas seguidas: ${b.faltasConsecutivas})`;
  } catch (err) {
    salida.textContent = err.message;
    salida.className = "resultado error";
  }
});

// ===== HU-04 y HU-12: gestionar asistencia e inasistencia; supervisión (HU-05) =====

async function cargarInscripcionesOperativo(operativoId) {
  const perfil = perfilActual();
  if (esTutor()) {
    return cargarMisInscripciones();
  }

  estado.operativoActual = operativoId;
  $("tituloInscripciones").textContent = `Inscripciones del operativo ${operativoId}`;
  const ul = $("listaInscripciones");
  ul.innerHTML = "";

  try {
    const data = await pedirApi(`/${operativoId}/inscripciones`);
    const lista = data.datos || [];

    if (lista.length === 0) {
      agregarItem(ul, "Este operativo no tiene inscripciones.");
      return;
    }

    lista.forEach((ins) => {
      const inscId = ins._id || ins.id;
      const li = agregarItem(
        ul,
        `${inscId} · Animal: ${ins.animalId} · Tutor: ${ins.tutorRut} · Estado: ${ins.estado}`
      );

      // Solo funcionario y veterinario marcan asistencia; solo si la inscripción tiene cupo
      if (["funcionario", "veterinario"].includes(perfil) && ins.estado === "inscrito") {
        agregarBoton(li, "Asistió", () => marcarAsistencia(operativoId, inscId));
        agregarBoton(li, "No asistió", () => marcarInasistencia(operativoId, inscId));
      }

      // El admin puede cancelar inscripciones
      if (perfil === "admin" && ["inscrito", "lista_espera"].includes(ins.estado)) {
        agregarBoton(li, "Cancelar", () => cancelar(operativoId, inscId, ins.tutorRut));
      }

      // El veterinario pasa la inscripción al formulario clínico
      if (perfil === "veterinario" && ["inscrito", "asistio", "atendido"].includes(ins.estado)) {
        agregarBoton(li, "Usar en clínica", () => {
          $("procInscripcion").value = inscId;
          mostrarMensaje(`Inscripción ${inscId} lista para registrar el procedimiento`);
        });
      }
    });
  } catch (err) {
    mostrarMensaje(err.message, true);
  }
}

async function marcarAsistencia(operativoId, inscId) {
  try {
    await pedirApi(`/${operativoId}/inscripciones/${inscId}/procedimiento/asistencia`, { method: "PATCH" });
    mostrarMensaje("Asistencia confirmada");
    cargarInscripcionesOperativo(operativoId);
  } catch (err) {
    mostrarMensaje(err.message, true);
  }
}

async function marcarInasistencia(operativoId, inscId) {
  try {
    const data = await pedirApi(`/${operativoId}/inscripciones/${inscId}/inasistencia`, { method: "PATCH" });
    const bloqueado = data.bloqueo?.bloqueado;
    mostrarMensaje(bloqueado ? "Inasistencia registrada: el tutor quedó bloqueado" : "Inasistencia registrada");
    cargarInscripcionesOperativo(operativoId);
  } catch (err) {
    mostrarMensaje(err.message, true);
  }
}

// ===== HU-10 (y HU-04): registrar procedimiento clínico =====
// Los nombres de los campos coinciden con los que valida src/services/procedimientoFactory.js:
// pesoAnimal, tipoAnestesia, medicacion, numeroChip, ubicacionChip, observaciones, altaMedica

// Muestra solo los campos que corresponden al tipo elegido
function mostrarCamposProcedimiento() {
  const tipo = $("procTipo").value;
  $("camposEsterilizacion").hidden = tipo !== "esterilizacion";
  $("camposChipeo").hidden = tipo !== "chipeo";
  $("procMedicacion").hidden = tipo === "chipeo";
}

$("procTipo").addEventListener("change", mostrarCamposProcedimiento);
mostrarCamposProcedimiento();

$("formProcedimiento").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (perfilActual() !== "veterinario") {
    return mostrarMensaje("Solo el perfil veterinario puede registrar procedimientos", true);
  }
  if (!estado.operativoActual) {
    return mostrarMensaje("Selecciona primero un operativo con 'Ver inscripciones'", true);
  }

  const tipo = $("procTipo").value;
  const cuerpo = {
    tipo,
    observaciones: $("procObs").value.trim(),
    altaMedica: $("procAlta").checked
  };

  if (tipo === "esterilizacion") {
    cuerpo.pesoAnimal = Number($("procPeso").value);
    cuerpo.tipoAnestesia = $("procAnestesia").value.trim();
  }
  if (tipo === "chipeo") {
    cuerpo.numeroChip = $("procChip").value.trim();
    cuerpo.ubicacionChip = $("procUbicacion").value.trim();
  }
  if (tipo !== "chipeo" && $("procMedicacion").value.trim()) {
    cuerpo.medicacion = $("procMedicacion").value.trim();
  }

  try {
    const inscId = $("procInscripcion").value.trim();
    await pedirApi(`/${estado.operativoActual}/inscripciones/${inscId}/procedimiento`, {
      method: "POST",
      body: JSON.stringify(cuerpo)
    });
    mostrarMensaje("Procedimiento registrado");
    $("formProcedimiento").reset();
    mostrarCamposProcedimiento();
    cargarInscripcionesOperativo(estado.operativoActual);
  } catch (err) {
    mostrarMensaje(err.message, true);
  }
});

refrescarPantalla();