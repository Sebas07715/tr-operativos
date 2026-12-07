function enviarError(res, status, codigo, mensaje) {
  return res.status(status).json({
    error: { codigo, mensaje }
  });
}

// Lee ?page y ?limit de la URL (por defecto página 1 con 10 registros)
function obtenerPaginacion(query) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 10));
  const skip = (page - 1) * limit;
  return { page, limit, skip };
}

// Devuelve la lista de campos que vienen vacíos o no vienen
function validarCamposRequeridos(cuerpo, campos) {
  return campos.filter(
    (campo) => cuerpo[campo] === undefined || cuerpo[campo] === null || cuerpo[campo] === ""
  );
}

// HU-10: crea un error 400 que las rutas convierten en respuesta JSON
function datosInvalidos(mensaje) {
  const error = new Error(mensaje);
  error.status = 400;
  error.codigo = "DATOS_INVALIDOS";
  return error;
}

// HU-10: comprueba que el valor sea texto con un largo entre min y max
function esTexto(valor, min = 1, max = 255) {
  if (typeof valor !== "string") return false;
  const largo = valor.trim().length;
  return largo >= min && largo <= max;
}

module.exports = {
  enviarError,
  obtenerPaginacion,
  validarCamposRequeridos,
  datosInvalidos,
  esTexto
};