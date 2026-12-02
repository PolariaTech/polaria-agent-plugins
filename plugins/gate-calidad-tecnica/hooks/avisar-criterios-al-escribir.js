#!/usr/bin/env node
// Hook del plugin gate-calidad-tecnica, compartido por Claude Code y Cursor.
// Después de que la IA escribe o edita un archivo de código, avisa de los criterios del Gate de Calidad
// Técnica que se pueden medir sin juicio, para corregirlos mientras se escribe y no en la revisión final:
//   - Criterio 3 (secretos): llaves, tokens, claves privadas y contraseñas escritas en el código.
//   - Criterio 4 (código de debug): console.log, debugger, print y "TODO borrar".
//   - Criterio 9 (tamaño y complejidad): más de 300 líneas de código en el archivo (medir-tamano.js) y, si el
//     repo tiene ESLint local con las reglas de la plantilla plantillas/eslint-limites/, funciones de más de
//     50 líneas o complejidad cognitiva mayor de 15.
//   - Criterio 10 (lint y dependencias): cualquier error de ESLint del archivo que se acaba de tocar (aprovechar que ya
//     se edita para corregirlo) y, si se edita package.json, las dependencias con vulnerabilidades altas de npm audit.
//   - Criterio 6 (pruebas): si el archivo JS/TS no tiene su archivo de prueba (buscar-prueba.js). Solo comprueba
//     que exista; que la prueba cubra el cambio lo revisa el gate.
// Solo avisa: nunca borra ni revierte nada. El veredicto lo da el revisor aislado del gate, no este hook.
// Los demás criterios (1, 2, 5, 7, 8) piden juicio y los guía la skill escribir-codigo-conforme-al-gate.
//
// Claude Code (PostToolUse sobre Write|Edit|MultiEdit, hooks.json): recibe
//   { hook_event_name: "PostToolUse", tool_input: { file_path }, cwd };
//   salida 0 = nada que decir, salida 2 = el mensaje de stderr vuelve a Claude.
// Cursor (postToolUse sobre Write, cursor-hooks.json): recibe
//   { hook_event_name: "postToolUse", tool_input, cwd | workspace_roots };
//   no puede bloquear: responde por stdout { additional_context } para avisar al agente.
// El mensaje nunca incluye el valor del secreto, solo el número de línea y el tipo.

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const { LIMITE_LINEAS, contarLineasDeCodigo, esCodigoMedible } = require('./medir-tamano');
const { avisoDePruebaFaltante } = require('./buscar-prueba');
const { buscarSecretos, buscarDebug } = require('./patrones-criterios');
const { correrNpmAudit, vulnerabilidadesAltas } = require('./lint-audit-tickets');

const EXTENSIONES_DE_CODIGO = new Set([
  '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.mts', '.cts',
  '.py', '.go', '.java', '.cs', '.php', '.rb',
]);
const CARPETAS_AJENAS = /(^|\/)(node_modules|dist|build|coverage|\.next|\.specify|\.claude|\.cursor|\.git)\//;
const MAXIMO_DE_AVISOS = 10;
const REGLAS_DE_ESLINT = new Set(['max-lines-per-function', 'sonarjs/cognitive-complexity']);

function medirTamano(ruta, contenido) {
  if (!esCodigoMedible(ruta)) return [];
  const medido = contarLineasDeCodigo(contenido);
  if (medido <= LIMITE_LINEAS) return [];
  return [{ criterio: 9, linea: null, texto: `el archivo tiene ${medido} líneas de código y el límite es ${LIMITE_LINEAS}: divídelo antes de seguir` }];
}

// Recibe la ruta (relativa, con "/") y el contenido; devuelve los avisos de los criterios 3, 4 y 9 por archivo.
function analizarArchivo(ruta, contenido) {
  const extension = path.extname(ruta).toLowerCase();
  if (!EXTENSIONES_DE_CODIGO.has(extension) || CARPETAS_AJENAS.test(ruta.replace(/\\/g, '/'))) return [];
  const lineas = contenido.replace(/^﻿/, '').split(/\r?\n/);
  return [...buscarSecretos(lineas), ...buscarDebug(lineas, extension), ...medirTamano(ruta, contenido)];
}

// ESLint local del repo, sin instalar nada: solo corre si existe node_modules/eslint junto al proyecto.
function buscarEslint(archivo) {
  let carpeta = path.dirname(archivo);
  for (;;) {
    const binario = path.join(carpeta, 'node_modules', 'eslint', 'bin', 'eslint.js');
    if (fs.existsSync(binario)) return { carpeta, binario };
    const padre = path.dirname(carpeta);
    if (padre === carpeta) return null;
    carpeta = padre;
  }
}

function avisosDeEslint(archivo) {
  if (!esCodigoMedible(archivo)) return [];
  const eslint = buscarEslint(archivo);
  if (!eslint) return [];
  let salida;
  try {
    salida = execFileSync(process.execPath, [eslint.binario, '--format', 'json', archivo], {
      cwd: eslint.carpeta,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 20000,
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch (error) {
    salida = error && error.stdout ? String(error.stdout) : ''; // ESLint sale con 1 cuando hay errores de lint.
  }
  try {
    const mensajes = (JSON.parse(salida)[0] || {}).messages || [];
    // Criterio 9: las dos reglas de tamaño. Criterio 10: cualquier otro error de lint del archivo que se acaba de tocar.
    return mensajes
      .filter((mensaje) => mensaje.severity === 2 || REGLAS_DE_ESLINT.has(mensaje.ruleId))
      .map((mensaje) => {
        const deTamano = REGLAS_DE_ESLINT.has(mensaje.ruleId);
        const texto = `${mensaje.ruleId || 'error'}: ${mensaje.message}`;
        return { criterio: deTamano ? 9 : 10, linea: mensaje.line || null, texto: deTamano ? texto : `${texto} (ya que tocas este archivo, corrígelo ahora)` };
      });
  } catch {
    return []; // ESLint no corrió o no entregó JSON: este hook no es quien decide eso.
  }
}

// Criterio 10b: si se edita package.json, avisa de las dependencias directas con vulnerabilidades altas o críticas para
// actualizarlas ahora que se toca el manifiesto. Solo informa; el gate decide por lo que el PR empeora.
function avisosDeAudit(archivo) {
  if (path.basename(archivo) !== 'package.json') return [];
  const carpeta = path.dirname(archivo);
  if (!fs.existsSync(path.join(carpeta, 'package-lock.json'))) return [];
  let dependencias;
  try {
    dependencias = new Set(Object.keys(JSON.parse(fs.readFileSync(archivo, 'utf8')).dependencies || {}));
  } catch {
    return [];
  }
  const auditoria = correrNpmAudit(carpeta);
  if (!auditoria) return [];
  return [...vulnerabilidadesAltas(auditoria)]
    .filter(([nombre]) => dependencias.has(nombre))
    .map(([nombre, severidad]) => ({ criterio: 10, linea: null, texto: `la dependencia ${nombre} tiene una vulnerabilidad ${severidad} (npm audit): aprovecha que tocas package.json para actualizarla` }));
}

function formatear(archivo, hallazgos) {
  const lista = hallazgos
    .slice(0, MAXIMO_DE_AVISOS)
    .map((h) => `- Criterio ${h.criterio}${h.linea ? `, línea ${h.linea}` : ''}: ${h.texto}`);
  const resto = hallazgos.length > MAXIMO_DE_AVISOS ? [`- (y ${hallazgos.length - MAXIMO_DE_AVISOS} más)`] : [];
  return [
    `Gate de Calidad Técnica: ${path.basename(archivo)} no cumpliría estos criterios en la revisión final:`,
    ...lista,
    ...resto,
    'Corrígelo ahora. Si es un secreto, no lo copies a ninguna parte: muévelo a una variable de entorno y avisa al dev para que lo rote.',
  ].join('\n');
}

let esCursor = false;

function nadaQueDecir() {
  if (esCursor) process.stdout.write('{}');
  process.exit(0);
}

function avisar(mensaje) {
  if (esCursor) {
    process.stdout.write(JSON.stringify({ additional_context: mensaje }));
    process.exit(0);
  }
  process.stderr.write(`${mensaje}\n`);
  process.exit(2);
}

function leerEvento(entrada) {
  const evento = JSON.parse(entrada.replace(/^﻿/, '')); // Cursor manda el stdin con BOM.
  esCursor = evento.hook_event_name === 'postToolUse';
  const parametros = evento.tool_input || {};
  const ruta = parametros.file_path || parametros.path || parametros.target_file || evento.file_path || '';
  const directorio =
    evento.cwd || (evento.workspace_roots && evento.workspace_roots[0]) || process.env.CURSOR_PROJECT_DIR || process.cwd();
  return ruta ? path.resolve(directorio, ruta) : '';
}

function main() {
  let entrada = '';
  process.stdin.on('data', (fragmento) => (entrada += fragmento));
  process.stdin.on('end', () => {
    let archivo;
    try {
      archivo = leerEvento(entrada);
    } catch {
      nadaQueDecir(); // Evento ilegible: no es responsabilidad de este hook decidir.
    }
    if (!archivo) nadaQueDecir();

    let contenido;
    try {
      contenido = fs.readFileSync(archivo, 'utf8');
    } catch {
      nadaQueDecir(); // El archivo no existe (ej. se borró): nada que verificar.
    }

    const sinPrueba = avisoDePruebaFaltante(archivo);
    const hallazgos = [...analizarArchivo(archivo, contenido), ...(sinPrueba ? [sinPrueba] : []), ...avisosDeEslint(archivo), ...avisosDeAudit(archivo)];
    if (hallazgos.length === 0) nadaQueDecir();
    avisar(formatear(archivo, hallazgos));
  });
}

if (require.main === module) main();

module.exports = { analizarArchivo, formatear };
