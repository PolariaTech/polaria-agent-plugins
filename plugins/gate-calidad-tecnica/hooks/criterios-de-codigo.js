// Criterios del Gate de Calidad Técnica que decide el código (POL-494): cada función recibe los datos ya reunidos del
// cambio y devuelve la fila de su criterio ({ numero, nombre, estado, evidencia }). Sin IA, sin leer git ni correr nada:
// emitir-veredicto.js reúne los datos y los combina. La misma entrada da siempre la misma fila.

const path = require('path');

const { buscarSecretos, buscarDebug } = require('./patrones-criterios');
const { esCodigoMedible } = require('./medir-tamano');
const { seProbaSolo } = require('./buscar-prueba');

const NOMBRES = {
  1: 'Nomenclatura',
  2: 'Manejo de Errores',
  3: 'Secretos / Credenciales',
  4: 'Código de Debug',
  5: 'Convenciones Polaria',
  6: 'Pruebas',
  7: 'Validación de Formularios',
  8: 'Build de Despliegue',
  9: 'Tamaño y Complejidad',
  10: 'Lint y Dependencias',
  11: 'Un Solo Frente',
  12: 'Datos Reales de Clientes',
};
const CRITERIOS_DE_IA = [2, 7];
const MAXIMO_DE_HALLAZGOS_POR_CRITERIO = 3;

const EXTENSIONES_DE_CODIGO = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.mts', '.cts', '.py', '.go', '.java', '.cs', '.php', '.rb']);
const CARPETAS_AJENAS = /(^|\/)(node_modules|dist|build|coverage|\.next|\.specify|\.claude|\.cursor|\.git)\//;
const ES_PRUEBA = /\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)(__tests__|tests?|spec)\/|(^|\/)test_[^/]*\.py$|_test\.go$/i;
const LINEA_DE_TEST_NUEVO = /^\s*(it|test)(\.only|\.each\([^)]*\))?\s*\(|\bdef test_|\bfunc Test\w+\(/;

// Nombres ambiguos del criterio 1 (R3 provisional: lista fija, la misma de plantillas/eslint-limites/). Solo declaraciones,
// no parámetros de funciones flecha.
const NOMBRE_AMBIGUO = '(?:x|temp|tmp|foo|bar|baz|aux|asdf|data[1-3])';
const DECLARACION_AMBIGUA = new RegExp(`\\b(?:const|let|var)\\s+${NOMBRE_AMBIGUO}\\b`);
const ASIGNACION_AMBIGUA_PYTHON = new RegExp(`^\\s*${NOMBRE_AMBIGUO}\\s*=[^=]`);

// Qué activa a la IA. El criterio 2 mira llamadas que pueden fallar; el 7, formularios y sus schemas.
const LLAMADA_QUE_PUEDE_FALLAR = /\bawait\b|\bfetch\s*\(|\.query\s*\(|JSON\.parse\s*\(|\baxios\b|\bsupabase\./;
const LINEA_DE_FORMULARIO = /<form\b|<input\b|\buseForm\s*\(|\bzodResolver\b|\bz\.object\s*\(|\byup\.object\s*\(/;
const RUTA_DE_FORMULARIO = /(?:^|[/_.-])(?:forms?|formularios?)(?=[/_.-]|$)|[a-z]Form(?=[A-Z.]|$)/;
const RUTA_DE_SCHEMA_DE_FORMULARIO = /(^|\/)schemas\/schema_[^/]*\.md$/i;

// Criterio de cada regla de ESLint. Lo que no esté aquí es lint general (criterio 10).
const CRITERIO_POR_REGLA = {
  'id-denylist': 1,
  'no-console': 4,
  'no-debugger': 4,
  'no-warning-comments': 4,
  'no-unreachable': 4,
  'no-unused-vars': 4,
  '@typescript-eslint/no-unused-vars': 4,
  'prettier/prettier': 5,
  '@typescript-eslint/explicit-module-boundary-types': 5,
  '@typescript-eslint/explicit-function-return-type': 5,
  'max-lines': 9,
  'max-lines-per-function': 9,
  'sonarjs/cognitive-complexity': 9,
};

function criterioDeRegla(regla) {
  return CRITERIO_POR_REGLA[regla] || 10;
}

// ---------- Criterios de código ----------

function esArchivoDeCodigo(ruta) {
  return EXTENSIONES_DE_CODIGO.has(path.extname(ruta).toLowerCase()) && !CARPETAS_AJENAS.test(ruta);
}

function resumir(hallazgos) {
  const lista = hallazgos.slice(0, MAXIMO_DE_HALLAZGOS_POR_CRITERIO);
  const resto = hallazgos.length - lista.length;
  return lista.join('; ') + (resto > 0 ? `; y ${resto} más` : '');
}

function hallazgosDeLineas(archivos, buscar) {
  const hallazgos = [];
  for (const archivo of archivos) {
    if (!esArchivoDeCodigo(archivo.ruta)) continue;
    const extension = path.extname(archivo.ruta).toLowerCase();
    const encontrados = buscar(archivo.lineasNuevas.map((l) => l.texto), extension);
    for (const hallazgo of encontrados) {
      const origen = archivo.lineasNuevas[hallazgo.linea - 1];
      hallazgos.push(`${archivo.ruta}:${origen ? origen.linea : '?'} — ${hallazgo.texto}`);
    }
  }
  return hallazgos;
}

function mensajesDelCriterio(verificaciones, criterio) {
  return (verificaciones.mensajesEslint || [])
    .filter((mensaje) => criterioDeRegla(mensaje.ruleId) === criterio)
    .map((mensaje) => `${mensaje.ruta}:${mensaje.line || '?'} — ${mensaje.ruleId || 'error'}: ${mensaje.message}`);
}

function fila(numero, estado, evidencia) {
  return { numero, nombre: NOMBRES[numero], estado, evidencia: String(evidencia).replace(/\|/g, '/').replace(/\s+/g, ' ').trim() };
}

function resultadoSiFalla(numero, hallazgos, textoPass) {
  return hallazgos.length ? fila(numero, 'FAIL', resumir(hallazgos)) : fila(numero, 'PASS', textoPass);
}

// Cierto si la posición cae dentro de un texto entre comillas de la misma línea (por ejemplo, un diff de prueba escrito
// como cadena): ahí el nombre no se declara, se cita.
function estaDentroDeTexto(linea, indice) {
  let abierta = null;
  for (let i = 0; i < indice; i += 1) {
    const caracter = linea[i];
    if (abierta) {
      if (caracter === '\\') i += 1;
      else if (caracter === abierta) abierta = null;
    } else if (caracter === "'" || caracter === '"' || caracter === '`') {
      abierta = caracter;
    }
  }
  return abierta !== null;
}

function declaraNombreAmbiguo(texto, extension) {
  if (extension === '.py') return ASIGNACION_AMBIGUA_PYTHON.test(texto);
  const coincidencia = DECLARACION_AMBIGUA.exec(texto);
  return Boolean(coincidencia) && !estaDentroDeTexto(texto, coincidencia.index);
}

function criterio1(datos) {
  const porLinea = hallazgosDeLineas(datos.archivos, (lineas, extension) =>
    lineas.flatMap((texto, indice) =>
      declaraNombreAmbiguo(texto, extension)
        ? [{ linea: indice + 1, texto: 'nombre ambiguo (x, temp, data2…): usa un nombre que diga qué guarda' }]
        : []));
  return resultadoSiFalla(1, [...porLinea, ...mensajesDelCriterio(datos.verificaciones, 1)], 'Sin nombres ambiguos en las líneas nuevas.');
}

function criterio3(datos) {
  return resultadoSiFalla(3, hallazgosDeLineas(datos.archivos, buscarSecretos), 'Sin secretos ni credenciales en las líneas nuevas.');
}

function criterio4(datos) {
  const hallazgos = [...hallazgosDeLineas(datos.archivos, buscarDebug), ...mensajesDelCriterio(datos.verificaciones, 4)];
  return resultadoSiFalla(4, hallazgos, 'Sin código de debug en las líneas nuevas.');
}

function criterio5(datos) {
  const { PRETTIER = { estado: 'NO_APLICA' }, ESLINT = { estado: 'NO_APLICA' }, LINT = { estado: 'NO_APLICA' } } = datos.verificaciones;
  const hallazgos = mensajesDelCriterio(datos.verificaciones, 5);
  if (PRETTIER.estado === 'FAIL' || PRETTIER.estado === 'TIMEOUT') hallazgos.push(`Prettier no pasa: ${String(PRETTIER.salida || '').split('\n')[0]}`);
  if (hallazgos.length) return fila(5, 'FAIL', resumir(hallazgos));
  const huboHerramienta = PRETTIER.estado === 'OK' || ESLINT.estado !== 'NO_APLICA' || LINT.estado !== 'NO_APLICA';
  return huboHerramienta
    ? fila(5, 'PASS', 'Prettier y las reglas de convenciones de ESLint no reportan nada.')
    : fila(5, 'N/A', 'El repo no tiene Prettier ni reglas de convenciones de ESLint configuradas.');
}

function criterio6(datos) {
  if (datos.clasificacion === 'SIN_CODIGO_PROPIO') return fila(6, 'N/A', 'El cambio no tiene código propio.');
  const { PRUEBAS = { estado: 'NO_DETERMINADO' } } = datos.verificaciones;
  const hallazgos = [];
  if (PRUEBAS.estado !== 'OK') {
    hallazgos.push(`PRUEBAS ${PRUEBAS.estado}: ${String(PRUEBAS.salida || 'sin salida').split('\n').slice(-1)[0]}. Sin una salida real de pruebas en verde el criterio es FAIL; si no se pueden correr en local, pega la salida real de CI y justifícalo`);
  }
  const codigoQueSeProbaSolo = datos.archivos.filter((a) => !ES_PRUEBA.test(a.ruta) && seProbaSolo(a.ruta.replace(/\//g, path.sep)));
  const archivosDePrueba = datos.archivos.filter((a) => ES_PRUEBA.test(a.ruta));
  if (codigoQueSeProbaSolo.length && !archivosDePrueba.length) {
    hallazgos.push(`el diff toca código (${codigoQueSeProbaSolo[0].ruta}) y no toca ningún archivo de prueba`);
  }
  if (datos.tipo === 'Bug' && !archivosDePrueba.some((a) => a.lineasNuevas.some((l) => LINEA_DE_TEST_NUEVO.test(l.texto)))) {
    hallazgos.push('es un Bug y el diff no agrega ningún test nuevo que lo reproduzca');
  }
  return resultadoSiFalla(6, hallazgos, `PRUEBAS en verde${datos.tipo === 'Bug' ? ' y el Bug trae su test nuevo' : ''}.`);
}

function criterio8(datos) {
  const { BUILD = { estado: 'NO_DETERMINADO' }, ARBOL = { estado: 'OK' } } = datos.verificaciones;
  if (BUILD.estado === 'NO_APLICA' || BUILD.estado === 'NO_DETERMINADO') return fila(8, 'N/A', `Sin build de despliegue (${BUILD.estado}).`);
  const hallazgos = [];
  if (BUILD.estado !== 'OK') hallazgos.push(`BUILD ${BUILD.estado}: ${String(BUILD.salida || '').split('\n').filter(Boolean).slice(-1)[0] || 'sin salida'}`);
  if (ARBOL.estado !== 'OK') hallazgos.push(`el build modificó archivos versionados: ${String(ARBOL.salida || '').split('\n').slice(0, 3).join(', ')}`);
  return resultadoSiFalla(8, hallazgos, 'El build compila y no modifica archivos versionados.');
}

function criterio9(datos) {
  const hayCodigoMedible = datos.clasificacion !== 'SIN_CODIGO_PROPIO' && datos.archivos.some((a) => esCodigoMedible(a.ruta));
  if (!hayCodigoMedible) return fila(9, 'N/A', 'El diff no trae código JS/TS propio.');
  const hallazgos = [...((datos.tamano && datos.tamano.fails) || []), ...mensajesDelCriterio(datos.verificaciones, 9)];
  return resultadoSiFalla(9, hallazgos, 'Archivos y funciones dentro de los límites (300 líneas, 50 por función, complejidad 15).');
}

function criterio10(datos) {
  const { LINT = { estado: 'NO_APLICA' }, AUDIT = { estado: 'NO_APLICA' }, mensajesEslint = [] } = datos.verificaciones;
  if (LINT.estado === 'NO_APLICA' && AUDIT.estado === 'NO_APLICA') return fila(10, 'N/A', 'Ni LINT ni AUDIT aplican en este repo.');
  const hallazgos = [];
  if (LINT.estado === 'FAIL' || LINT.estado === 'TIMEOUT') {
    const deLint = mensajesDelCriterio(datos.verificaciones, 10);
    if (deLint.length) hallazgos.push(...deLint);
    else if (!mensajesEslint.length) hallazgos.push(`LINT ${LINT.estado}: ${String(LINT.salida || '').split('\n').filter(Boolean).slice(-1)[0] || 'sin salida'}`);
  }
  if (AUDIT.estado === 'FAIL') hallazgos.push(`AUDIT: ${String(AUDIT.salida || '').split('\n').filter(Boolean)[0] || 'vulnerabilidades altas nuevas'}`);
  return resultadoSiFalla(10, hallazgos, 'Lint sin errores en los archivos del diff y sin vulnerabilidades altas nuevas.');
}

function criterio11(datos) {
  const { TICKETS = { estado: 'NO_APLICA' } } = datos.verificaciones;
  if (TICKETS.estado === 'NO_APLICA') return fila(11, 'N/A', 'La rama no cita ningún ticket.');
  if (TICKETS.estado === 'FAIL') return fila(11, 'FAIL', TICKETS.salida);
  return fila(11, 'PASS', TICKETS.salida || 'Hasta 3 tickets.');
}

function criterio12() {
  return fila(12, 'N/A', 'Pendiente de integrar el detector de datos reales de POL-490: todavía no hay regla de código para este criterio.');
}

function activaciones(archivos) {
  let llamada = false;
  let formulario = false;
  for (const archivo of archivos) {
    if (RUTA_DE_SCHEMA_DE_FORMULARIO.test(archivo.ruta)) formulario = true;
    if (!esArchivoDeCodigo(archivo.ruta) || ES_PRUEBA.test(archivo.ruta)) continue;
    if (RUTA_DE_FORMULARIO.test(archivo.ruta)) formulario = true;
    for (const { texto } of archivo.lineasNuevas) {
      if (LLAMADA_QUE_PUEDE_FALLAR.test(texto)) llamada = true;
      if (LINEA_DE_FORMULARIO.test(texto)) formulario = true;
    }
  }
  return { 2: llamada, 7: formulario };
}


module.exports = {
  NOMBRES,
  CRITERIOS_DE_IA,
  ES_PRUEBA,
  criterioDeRegla,
  esArchivoDeCodigo,
  fila,
  activaciones,
  criterio1,
  criterio3,
  criterio4,
  criterio5,
  criterio6,
  criterio8,
  criterio9,
  criterio10,
  criterio11,
  criterio12,
};
