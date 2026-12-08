const API = "/api/operativos";
const NUCLEO_BASE = (window.NUCLEO_URL || "https://nucleo-tr.onrender.com").replace(/\/+$/, "");

const estado = {
  token: localStorage.getItem("tokenOp") || "",
  usuario: JSON.parse(localStorage.getItem("usuarioOp") || "null"),
  operativoActual: null,
  inscripcionesPorOperativo: {},
  nombresSedes: {}, // código de sede -> "Nombre (código)", para mostrarlo en la tarjeta
  nombresEspecies: {} // código de especie -> nombre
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

// Especies como checkboxes simples (Perro, Gato... según el catálogo del Núcleo)
function llenarChecks(contenedor, lista, textoVacio) {
  contenedor.innerHTML = "";
  if (lista.length === 0) {
    const aviso = document.createElement("small");
    aviso.textContent = textoVacio;
    contenedor.appendChild(aviso);
    return;
  }
  lista.forEach(({ valor, nombre }) => {
    const etiqueta = document.createElement("label");
    const check = document.createElement("input");
    check.type = "checkbox";
    check.name = "especie";
    check.value = valor;
    etiqueta.appendChild(check);
    etiqueta.appendChild(document.createTextNode(nombre));
    contenedor.appendChild(etiqueta);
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

    // La sede se muestra como "Nombre (código)", ej: Sede Vecinal Corvallis (SV-02)
    const sedes = extraerLista(respSedes)
      .map(leerItemCatalogo)
      .filter((s) => s.valor)
      .map((s) => ({ valor: s.valor, nombre: s.nombre === s.valor ? s.nombre : `${s.nombre} (${s.valor})` }));
    const especies = extraerLista(respEspecies).map(leerItemCatalogo).filter((e) => e.valor);

    estado.nombresSedes = {};
    sedes.forEach((s) => {
      estado.nombresSedes[s.valor] = s.nombre;
    });
    estado.nombresEspecies = {};
    especies.forEach((e) => {
      estado.nombresEspecies[e.valor] = e.nombre;
    });

    llenarSelect($("sedeId"), sedes, "No hay sedes disponibles");
    llenarChecks($("especies"), especies, "No hay especies disponibles");
  } catch (err) {
    llenarSelect($("sedeId"), [], "No se pudieron cargar las sedes");
    llenarChecks($("especies"), [], "No se pudieron cargar las especies");
    if (["funcionario", "admin"].includes(perfilActual())) {
      mostrarMensaje(`No se pudieron cargar los catálogos: ${err.message}`, true);
    }
  }
}

// --- Ayudas para fechas y horas ---

function dosDigitos(n) {
  return String(n).padStart(2, "0");
}

// 2026-12-07T11:30:00.000Z -> 07-12-2026 (hora local del navegador)
function formatoFecha(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "sin fecha";
  return `${dosDigitos(d.getDate())}-${dosDigitos(d.getMonth() + 1)}-${d.getFullYear()}`;
}

// 2026-12-07T11:30:00.000Z -> 08:30 (hora local, 24 h)
function formatoHora(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--:--";
  return `${dosDigitos(d.getHours())}:${dosDigitos(d.getMinutes())}`;
}

function aMinutos(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function mismoDia(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

const FORMATO_BLOQUE = /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/;

// Revisa los bloques escritos (ej: "08:30-12:30, 13:30-14:30"). Devuelve { bloques } o { error }
function leerBloques(texto, inicio, termino) {
  const bloques = texto.split(",").map((b) => b.replace(/\s+/g, "")).filter(Boolean);
  if (bloques.length === 0) {
    return { error: "Escribe al menos un bloque horario. Ej: 08:30-12:30, 13:30-14:30" };
  }

  const minutosInicio = inicio.getHours() * 60 + inicio.getMinutes();
  const minutosTermino = termino.getHours() * 60 + termino.getMinutes();

  for (const bloque of bloques) {
    if (!FORMATO_BLOQUE.test(bloque)) {
      return { error: `El bloque "${bloque}" no tiene el formato HH:MM-HH:MM en 24 horas (ej: 08:30-12:30)` };
    }
    const [desde, hasta] = bloque.split("-");
    if (aMinutos(desde) >= aMinutos(hasta)) {
      return { error: `En el bloque "${bloque}" la hora de inicio debe ser menor que la de término` };
    }
    if (aMinutos(desde) < minutosInicio || aMinutos(hasta) > minutosTermino) {
      return {
        error: `El bloque "${bloque}" queda fuera del horario del operativo (${dosDigitos(inicio.getHours())}:${dosDigitos(inicio.getMinutes())} a ${dosDigitos(termino.getHours())}:${dosDigitos(termino.getMinutes())})`
      };
    }
  }
  return { bloques };
}

// Al elegir el inicio, el término se pone el mismo día (solo hay que ajustar la hora)
$("fechaInicio").addEventListener("change", () => {
  const inicio = $("fechaInicio").value; // ej: 2026-12-07T08:30
  if (!inicio) return;
  const termino = $("fechaTermino").value;
  if (!termino || termino.slice(0, 10) !== inicio.slice(0, 10)) {
    const hora = termino ? termino.slice(11, 16) : inicio.slice(11, 16);
    $("fechaTermino").value = `${inicio.slice(0, 10)}T${hora}`;
  }
});

$("formOperativo").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!["funcionario", "admin"].includes(perfilActual())) {
    return mostrarMensaje("Solo funcionario o admin pueden crear operativos", true);
  }

  const sede = $("sedeId").value;
  const especies = Array.from($("especies").querySelectorAll("input:checked")).map((c) => c.value);
  const inicio = new Date($("fechaInicio").value);
  const termino = new Date($("fechaTermino").value);

  if (!sede) {
    return mostrarMensaje("Elige una sede (si la lista está vacía, falló la carga del catálogo)", true);
  }
  if (especies.length === 0) {
    return mostrarMensaje("Marca al menos una especie", true);
  }
  if (Number.isNaN(inicio.getTime()) || Number.isNaN(termino.getTime())) {
    return mostrarMensaje("Completa la fecha y hora de inicio y de término", true);
  }
  if (!mismoDia(inicio, termino)) {
    return mostrarMensaje("El término debe ser el mismo día del inicio", true);
  }
  if (termino <= inicio) {
    return mostrarMensaje("La hora de término debe ser mayor que la de inicio", true);
  }

  const lecturaBloques = leerBloques($("bloques").value, inicio, termino);
  if (lecturaBloques.error) {
    return mostrarMensaje(lecturaBloques.error, true);
  }

  try {
    await pedirApi("", {
      method: "POST",
      body: JSON.stringify({
        sede,
        especiesAtendidas: especies,
        fechaInicio: inicio.toISOString(),
        fechaTermino: termino.toISOString(),
        cuposTotales: Number($("cupos").value),
        bloquesHorarios: lecturaBloques.bloques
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

// Agrega una línea "Título: texto" a la tarjeta
function lineaTarjeta(tarjeta, titulo, texto) {
  const p = document.createElement("p");
  const negrita = document.createElement("strong");
  negrita.textContent = `${titulo}: `;
  p.appendChild(negrita);
  p.appendChild(document.createTextNode(texto));
  tarjeta.appendChild(p);
}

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
      const tarjeta = document.createElement("li");
      tarjeta.className = "tarjeta";

      const titulo = document.createElement("h3");
      titulo.textContent = estado.nombresSedes[op.sede] || op.sede;
      tarjeta.appendChild(titulo);

      const especies = (op.especiesAtendidas || []).map((e) => estado.nombresEspecies[e] || e);
      lineaTarjeta(tarjeta, "Fecha", formatoFecha(op.fechaInicio));
      lineaTarjeta(tarjeta, "Horario", `${formatoHora(op.fechaInicio)} a ${formatoHora(op.fechaTermino)}`);
      lineaTarjeta(tarjeta, "Bloques horarios", (op.bloquesHorarios || []).join(", ") || "sin bloques");
      lineaTarjeta(tarjeta, "Especies", especies.join(", "));
      lineaTarjeta(tarjeta, "Cupos", `${op.cuposDisponibles} / ${op.cuposTotales}`);
      lineaTarjeta(tarjeta, "Estado", op.estado);

      const acciones = document.createElement("div");
      acciones.className = "acciones";

      if (esTutor()) {
        agregarBoton(acciones, "Inscribir", () => inscribir(opId));
      }
      if (["funcionario", "veterinario", "jefatura", "admin"].includes(perfil)) {
        agregarBoton(acciones, "Ver inscripciones", () => cargarInscripcionesOperativo(opId));
      }

      // Eliminar: solo funcionario o admin, y solo los operativos creados por esa misma persona
      const esMio = normalizarRut(op.funcionarioResponsable) === normalizarRut(estado.usuario?.rut);
      if (["funcionario", "admin"].includes(perfil) && esMio) {
        agregarBoton(acciones, "Eliminar", () => eliminarOperativo(opId));
      }

      tarjeta.appendChild(acciones);
      ul.appendChild(tarjeta);
    });
  } catch (err) {
    mostrarMensaje(err.message, true);
  }
}

async function eliminarOperativo(opId) {
  if (!window.confirm("¿Eliminar este operativo? Esta acción no se puede deshacer.")) return;

  try {
    await pedirApi(`/${opId}`, { method: "DELETE" });
    mostrarMensaje("Operativo eliminado");
    if (estado.operativoActual === opId) {
      estado.operativoActual = null;
      $("listaInscripciones").innerHTML = "";
    }
    cargarOperativos();
  } catch (err) {
    mostrarMensaje(err.message, true);
  }
}

// ===== HU-07 y HU-02: inscribir (si no hay cupo queda en lista de espera) =====

// Un animal solo puede tener una inscripción activa (en cualquier operativo)
function animalTieneInscripcionActiva(animalId) {
  const buscado = String(animalId || "").trim().toLowerCase();
  return Object.values(estado.inscripcionesPorOperativo)
    .flat()
    .some(
      (i) =>
        String(i.animalId || "").trim().toLowerCase() === buscado &&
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
  if (animalTieneInscripcionActiva(animalId)) {
    return mostrarMensaje(`El animal ${animalId} ya tiene una inscripción activa. Cancélala antes de inscribirlo de nuevo`, true);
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

      // Solo funcionario y admin marcan asistencia, y solo mientras la inscripción está "inscrito"
      if (["funcionario", "admin"].includes(perfil) && ins.estado === "inscrito") {
        agregarBoton(li, "Asistió", () => marcarAsistencia(operativoId, inscId));
        agregarBoton(li, "No asistió", () => marcarInasistencia(operativoId, inscId));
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