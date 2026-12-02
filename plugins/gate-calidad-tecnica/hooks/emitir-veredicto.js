#!/usr/bin/env node
// Emite el veredicto del Gate de Calidad Técnica con código, sin llamar a ninguna IA (POL-494).
// Los criterios 1, 3, 4, 5, 6, 8, 9, 10, 11 y 12 los decide este script; la IA solo evalúa los criterios 2 y 7 y solo
// si el diff los activa. Lo ejecuta la skill gate-calidad-tecnica-pre-merge-polaria en su Paso 1, desde la raíz del repo:
//   node "<raíz del plugin>/hooks/emitir-veredicto.js" <rama principal> [--tipo Bug|Feature|Improvement] [--sin-ia]
//        [--pruebas "<comando>"] [--build "<comando>" | --sin-build] [--minutos-maximo N]
//   ... | node "<raíz del plugin>/hooks/emitir-veredicto.js" <rama principal> --ia   (reporte del revisor por stdin)
// Primera llamada: imprime la tabla con los criterios de código, `IA_ACTIVADOS: 2,7` (o `ninguno`) y el veredicto.
// Si el veredicto es PENDIENTE_IA, la skill despacha el revisor con esos criterios y vuelve a llamar con --ia.
// Con --sin-ia (o si la IA no está disponible) un criterio de IA activo sale NO EVALUADO y el veredicto nunca es
// APROBADO. La misma entrada da siempre el mismo reporte.
// Solo lee: corre los mismos comandos de solo lectura de correr-verificaciones.js (el build puede escribir en carpetas
// ignoradas por git) y nunca edita archivos del proyecto. Termina con código 0 aunque haya FAIL; 1 solo si faltan argumentos.

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const { buscarSecretos, buscarDebug } = require('./patrones-criterios');
const { esCodigoMedible } = require('./medir-tamano');
const { seProbaSolo } = require('./buscar-prueba');
const { clasificar } = require('./clasificar-diff');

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

// ---------- Lectura del diff y del reporte de la IA ----------

// Recibe el texto de `git diff -U0` y devuelve [{ ruta, lineasNuevas: [{ linea, texto }] }].
function parsearDiff(textoDeDiff) {
  const archivos = [];
  let actual = null;
  let siguienteLinea = 0;
  for (const linea of String(textoDeDiff).split(/\r?\n/)) {
    if (linea.startsWith('+++ ')) {
      const ruta = linea.slice(4).replace(/^b\//, '');
      actual = ruta === '/dev/null' ? null : { ruta, lineasNuevas: [] };
      if (actual) archivos.push(actual);
      continue;
    }
    if (linea.startsWith('--- ') || linea.startsWith('diff --git')) continue;
    const bloque = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(linea);
    if (bloque) {
      siguienteLinea = Number(bloque[1]);
      continue;
    }
    if (!actual) continue;
    if (linea.startsWith('+')) {
      actual.lineasNuevas.push({ linea: siguienteLinea, texto: linea.slice(1) });
      siguienteLinea += 1;
    } else if (linea.startsWith(' ')) {
      siguienteLinea += 1;
    }
  }
  return archivos;
}

const FILA_DEL_REPORTE = /^\|\s*\*\*\s*(\d{1,2})\.[^|]*\|\s*`?\[?\s*(PASS|FAIL|N\/A|HEREDADO)\s*\]?`?\s*\|(.*)\|\s*$/;

// Lee las filas de la tabla del revisor: [{ numero, estado, evidencia }].
function parsearReporteIa(reporte) {
  const filas = [];
  for (const linea of String(reporte || '').split(/\r?\n/)) {
    const fila = FILA_DEL_REPORTE.exec(linea.trim());
    if (fila) filas.push({ numero: Number(fila[1]), estado: fila[2], evidencia: fila[3].trim() });
  }
  return filas;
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

function criterio1(datos) {
  const porLinea = hallazgosDeLineas(datos.archivos, (lineas, extension) =>
    lineas.flatMap((texto, indice) => {
      const ambigua = extension === '.py' ? ASIGNACION_AMBIGUA_PYTHON.test(texto) : DECLARACION_AMBIGUA.test(texto);
      return ambigua ? [{ linea: indice + 1, texto: 'nombre ambiguo (x, temp, data2…): usa un nombre que diga qué guarda' }] : [];
    }));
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

// ---------- Criterios de IA: qué los activa y cómo se combinan ----------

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

function criteriosDeIaActivos(datos) {
  const acotada = datos.ronda && datos.ronda.ronda === 'ACOTADA';
  const delDiff = activaciones(acotada ? datos.archivosDelta || [] : datos.archivos);
  return CRITERIOS_DE_IA.filter((n) => delDiff[n] || (acotada && (datos.ronda.criteriosFail || []).includes(n)));
}

function filasDeIa(datos, activos, filasDelReporte, sinIa) {
  const acotada = datos.ronda && datos.ronda.ronda === 'ACOTADA';
  return CRITERIOS_DE_IA.map((numero) => {
    if (!activos.includes(numero)) {
      return acotada
        ? fila(numero, 'HEREDADO', `Heredado de la ronda anterior (${String(datos.ronda.shaPrevio || '').slice(0, 7)}).`)
        : fila(numero, 'N/A', numero === 2 ? 'El diff no agrega llamadas que puedan fallar (await, fetch, query, parsing).' : 'El diff no toca un formulario ni su schema.');
    }
    const delRevisor = filasDelReporte.find((f) => f.numero === numero);
    if (delRevisor) return fila(numero, delRevisor.estado, delRevisor.evidencia);
    return sinIa
      ? fila(numero, 'NO EVALUADO', 'La IA está desactivada o no disponible: el criterio no se evaluó. Escala al Responsable (sección 5 del documento).')
      : fila(numero, 'PENDIENTE_IA', 'Falta el reporte del revisor de IA para este criterio.');
  });
}

// ---------- Veredicto ----------

function decidirVeredicto(filas) {
  if (filas.some((f) => f.estado === 'FAIL')) return 'RECHAZADO';
  if (filas.some((f) => f.estado === 'NO EVALUADO')) return 'RECHAZADO';
  if (filas.some((f) => f.estado === 'PENDIENTE_IA')) return 'PENDIENTE_IA';
  return 'APROBADO';
}

function armarTexto({ filas, iaActivados, advertencias, ronda, veredicto }) {
  const lineas = [
    '### 🛡️ Reporte de Revisión Técnica — Polaria',
    '',
    '| Criterio | Estado | Evidencia / Justificación |',
    '| :--- | :---: | :--- |',
    ...filas.map((f) => `| **${f.numero}. ${f.nombre}** | \`[${f.estado}]\` | ${f.evidencia} |`),
    '',
    `IA_ACTIVADOS: ${iaActivados.length ? iaActivados.join(',') : 'ninguno'}`,
  ];
  if (advertencias.length) lineas.push('', 'Advertencias no bloqueantes:', ...advertencias.map((a) => `- ${a}`));
  const heredados = filas.filter((f) => f.estado === 'HEREDADO').map((f) => f.numero);
  if (heredados.length && ronda && ronda.shaPrevio) {
    lineas.push('', `Revisión acotada: criterios ${heredados.join(', ')} heredados de la ronda anterior (${String(ronda.shaPrevio).slice(0, 7)})`);
  }
  lineas.push('', `**Veredicto Final**: \`${veredicto}\``);
  const fallas = filas.filter((f) => f.estado === 'FAIL' || f.estado === 'NO EVALUADO');
  if (fallas.length) lineas.push('', '#### 🔧 Cómo corregir los FAIL', ...fallas.map((f) => `- **${f.numero}. ${f.nombre}:** ${f.evidencia}`));
  return `${lineas.join('\n')}\n`;
}

// Núcleo puro: recibe los datos ya reunidos y devuelve { filas, iaActivados, advertencias, veredicto, texto }.
// `opciones.revisor(criterios)` es opcional: si se da, se llama una sola vez cuando hay criterios de IA activos
// sin reporte y la IA no está desactivada; debe devolver el texto de la tabla del revisor.
function evaluarVeredicto(datos, opciones = {}) {
  const activos = criteriosDeIaActivos(datos);
  let iaReporte = datos.iaReporte || null;
  if (!iaReporte && activos.length && !datos.sinIa && typeof opciones.revisor === 'function') iaReporte = opciones.revisor(activos);
  const delRevisor = parsearReporteIa(iaReporte);
  const deIa = filasDeIa(datos, activos, delRevisor, datos.sinIa);

  const filas = [
    criterio1(datos),
    deIa[0],
    criterio3(datos),
    criterio4(datos),
    criterio5(datos),
    criterio6(datos),
    deIa[1],
    criterio8(datos),
    criterio9(datos),
    criterio10(datos),
    criterio11(datos),
    criterio12(datos),
  ];
  const advertencias = (datos.tamano && datos.tamano.advertencias) || [];
  const veredicto = decidirVeredicto(filas);
  return { filas, iaActivados: activos, advertencias, veredicto, texto: armarTexto({ filas, iaActivados: activos, advertencias, ronda: datos.ronda, veredicto }) };
}

// ---------- Línea de comandos: reúne los datos reales y llama al núcleo ----------

function leerArgumentos(argumentos) {
  const opciones = { principal: null, tipo: null, sinIa: false, ia: false, pruebas: null, build: null, sinBuild: false, minutosMaximo: null };
  for (let posicion = 0; posicion < argumentos.length; posicion += 1) {
    const argumento = argumentos[posicion];
    if (argumento === '--sin-ia') opciones.sinIa = true;
    else if (argumento === '--ia') opciones.ia = true;
    else if (argumento === '--sin-build') opciones.sinBuild = true;
    else if (argumento === '--tipo') opciones.tipo = argumentos[++posicion];
    else if (argumento === '--pruebas') opciones.pruebas = argumentos[++posicion];
    else if (argumento === '--build') opciones.build = argumentos[++posicion];
    else if (argumento === '--minutos-maximo') opciones.minutosMaximo = Number(argumentos[++posicion]);
    else if (!opciones.principal) opciones.principal = argumento;
  }
  return opciones;
}

function git(argumentos, raiz) {
  return execFileSync('git', ['-c', 'core.quotepath=false', ...argumentos], { cwd: raiz, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 256 * 1024 * 1024 });
}

function correrScript(nombre, argumentos, raiz) {
  return execFileSync(process.execPath, [path.join(__dirname, nombre), ...argumentos], { cwd: raiz, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
}

function leerTamano(principal, raiz) {
  const lineas = correrScript('medir-tamano.js', [principal], raiz).split(/\r?\n/).filter(Boolean);
  return {
    fails: lineas.filter((l) => l.startsWith('FAIL ')),
    advertencias: lineas.filter((l) => l.startsWith('ADVERTENCIA ')),
  };
}

// Pasa los bloques de correr-verificaciones.js a la forma que lee evaluarVeredicto.
function normalizarVerificaciones(resultado) {
  const porNombre = {};
  for (const bloque of resultado.resultados) porNombre[bloque.nombre] = { estado: bloque.estado, salida: bloque.salida };
  porNombre.ARBOL = resultado.arbolCambio ? { estado: 'FAIL', salida: resultado.arbolCambio } : { estado: 'OK', salida: 'sin cambios' };
  porNombre.mensajesEslint = resultado.mensajesEslint || [];
  return porNombre;
}

function leerStdin() {
  try {
    return fs.readFileSync(0, 'utf8').replace(/^﻿/, '');
  } catch {
    return '';
  }
}

async function main() {
  const opciones = leerArgumentos(process.argv.slice(2));
  if (!opciones.principal) {
    process.stderr.write('Uso: emitir-veredicto.js <rama principal> [--tipo Bug|Feature|Improvement] [--sin-ia | --ia] [--pruebas "<comando>"] [--build "<comando>" | --sin-build]\n');
    process.exit(1);
  }
  const raiz = process.cwd();
  const archivoDeDatos = rutaDeLosDatos(raiz);

  // Segunda llamada (--ia): reutiliza los datos de la primera para no volver a correr pruebas, build y lint.
  let datos = opciones.ia ? leerDatosGuardados(archivoDeDatos) : null;
  if (!datos) {
    datos = await reunirDatos(opciones, raiz);
    guardarDatos(archivoDeDatos, datos);
  }
  const resultado = evaluarVeredicto({
    ...datos,
    tipo: opciones.tipo || datos.tipo,
    iaReporte: opciones.ia ? leerStdin() : null,
    sinIa: opciones.sinIa,
  });
  process.stdout.write(resultado.texto);
}

// Reúne los datos reales del repo: diff, clasificación, tamaño, ronda y las verificaciones (la parte lenta).
async function reunirDatos(opciones, raiz) {
  const { ejecutarVerificaciones } = require('./correr-verificaciones');
  const ronda = JSON.parse(correrScript('ronda-previa.js', [opciones.principal], raiz));
  const archivos = parsearDiff(git(['diff', '-U0', '--no-color', '--no-ext-diff', `${opciones.principal}...HEAD`], raiz));
  const archivosDelta = ronda.ronda === 'ACOTADA' ? parsearDiff(git(['diff', '-U0', '--no-color', '--no-ext-diff', `${ronda.shaPrevio}..HEAD`], raiz)) : [];
  const rutas = git(['diff', '--name-only', '--no-renames', '-z', `${opciones.principal}...HEAD`], raiz).split('\0').filter(Boolean);
  const verificaciones = normalizarVerificaciones(await ejecutarVerificaciones({
    principal: opciones.principal,
    pruebas: opciones.pruebas,
    build: opciones.build,
    sinBuild: opciones.sinBuild,
    minutosMaximo: opciones.minutosMaximo || undefined,
    raiz,
    formatoJson: true,
  }));
  return {
    tipo: opciones.tipo,
    clasificacion: clasificar(rutas).clasificacion,
    archivos,
    archivosDelta,
    verificaciones,
    tamano: leerTamano(opciones.principal, raiz),
    ronda,
  };
}

// Los datos de la primera llamada viven dentro de .git/polaria-gate/ (igual que la marca del veredicto), atados al commit.
// Nunca se crea ningún archivo en el proyecto.
function rutaDeLosDatos(raiz) {
  const commit = git(['rev-parse', 'HEAD'], raiz).trim();
  return path.join(path.resolve(raiz, git(['rev-parse', '--git-dir'], raiz).trim()), 'polaria-gate', `datos-${commit}.json`);
}

function leerDatosGuardados(archivo) {
  try {
    return JSON.parse(fs.readFileSync(archivo, 'utf8'));
  } catch {
    return null;
  }
}

function guardarDatos(archivo, datos) {
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  fs.writeFileSync(archivo, JSON.stringify(datos));
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write(`No se pudo emitir el veredicto: ${error && error.message ? error.message : error}\n`);
    process.exit(1);
  });
}

module.exports = { evaluarVeredicto, parsearDiff, parsearReporteIa, criterioDeRegla, leerArgumentos, normalizarVerificaciones, NOMBRES };
