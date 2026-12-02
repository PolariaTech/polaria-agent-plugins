#!/usr/bin/env node
// Corre las verificaciones ejecutables del gate que el CI no cubre: ESLint (criterios 1, 4, 5 y 9), Prettier
// (criterio 5) y el conteo de tickets (criterio 11). Suite, build y npm audit los valida el CI del repo: aquí salen
// NO_APLICA. Lo ejecuta la skill gate-calidad-tecnica-pre-merge-polaria en su Paso 1, desde la raíz del repo:
//   node "<raíz del plugin>/hooks/correr-verificaciones.js" <rama principal> [--minutos-maximo N]
// Los flags --pruebas / --build / --sin-build se aceptan por compatibilidad pero se ignoran.
// Es de solo lectura sobre el proyecto y nunca corre eslint con --fix, --suppress-all ni --prune-suppressions.
// Salida: texto. Un bloque "--- <NOMBRE>: <ESTADO>" por verificación (OK, FAIL, TIMEOUT, NO_DETERMINADO o NO_APLICA),
// seguido del final de su salida. El script termina con código 0 aunque una verificación falle: el resultado es dato
// para el veredicto, no una decisión. Código 1 solo si faltan argumentos.

const { spawn, spawnSync, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const { ticketsDeLaRama, resultadoDeTickets } = require('./lint-audit-tickets');

const MOTIVO_CI_PRUEBAS = 'La suite la valida el CI del repo: el gate no la corre.';
const MOTIVO_CI_BUILD = 'El build lo valida el CI del repo: el gate no lo corre.';
const MOTIVO_CI_AUDIT = 'npm audit lo valida el CI del repo: el gate no lo corre.';
const MOTIVO_CI_LINT = 'El lint general lo valida el CI del repo: el gate solo corre ESLint para las reglas de los criterios 1, 4, 5 y 9.';

const MAXIMO_LINEAS_DE_SALIDA = 60;
const MAXIMO_CARACTERES_DE_SALIDA = 6000;
const MINUTOS_MAXIMO_POR_DEFECTO = 20;
const EXTENSIONES_DE_CODIGO = ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs'];

function leerJson(ruta) {
  try {
    return JSON.parse(fs.readFileSync(ruta, 'utf8'));
  } catch {
    return null;
  }
}

// Comando de pruebas del repo: el que pidió quien llama, o el script `test` de package.json, o `go test`.
// Devuelve null si no se puede determinar (el revisor lo resuelve con las reglas de su criterio 6).
function elegirComandoPruebas(raiz, comandoPedido) {
  if (comandoPedido) return comandoPedido;
  const paquete = leerJson(path.join(raiz, 'package.json'));
  if (paquete && paquete.scripts && paquete.scripts.test) return 'npm test';
  if (fs.existsSync(path.join(raiz, 'go.mod'))) return 'go test ./...';
  return null;
}

// Comando de build en el orden del criterio 8: el pedido (viene del MCP de Vercel o del dev), luego `buildCommand`
// de vercel.json, luego el script `vercel-build` y por último el script `build`. Devuelve null si no hay ninguno.
function elegirComandoBuild(raiz, comandoPedido) {
  if (comandoPedido) return comandoPedido;
  const vercel = leerJson(path.join(raiz, 'vercel.json'));
  if (vercel && vercel.buildCommand) return vercel.buildCommand;
  const paquete = leerJson(path.join(raiz, 'package.json'));
  if (paquete && paquete.scripts && paquete.scripts['vercel-build']) return 'npm run vercel-build';
  if (paquete && paquete.scripts && paquete.scripts.build) return 'npm run build';
  return null;
}

// El criterio 9(b) solo aplica si el repo tiene un eslint.config.* con las dos reglas (en el mismo archivo o en
// uno que empiece por eslint.config, como eslint.config.limites.mjs de la plantilla).
function hayReglasEslint(raiz) {
  const textos = fs
    .readdirSync(raiz)
    .filter((nombre) => nombre.startsWith('eslint.config'))
    .map((nombre) => fs.readFileSync(path.join(raiz, nombre), 'utf8'));
  const junto = textos.join('\n');
  return junto.includes('max-lines-per-function') && junto.includes('sonarjs/cognitive-complexity');
}

// El criterio 10a aplica con cualquier configuración de ESLint del repo (no solo con las reglas de tamaño del criterio 9).
function hayConfigEslint(raiz) {
  return fs.readdirSync(raiz).some((nombre) => nombre.startsWith('eslint.config') || nombre.startsWith('.eslintrc'));
}

function archivosDeCodigoDelDiff(raiz, principal) {
  const salida = execFileSync('git', ['diff', '--name-only', '--diff-filter=ACMR', `${principal}...HEAD`], {
    cwd: raiz,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return salida
    .split('\n')
    .map((linea) => linea.trim())
    .filter((linea) => linea && EXTENSIONES_DE_CODIGO.includes(path.extname(linea).toLowerCase()));
}

function citarParaShell(ruta) {
  return `"${ruta.replace(/"/g, '\\"')}"`;
}

function ultimasLineas(texto) {
  const lineas = texto.replace(/\r/g, '').trimEnd().split('\n');
  let recorte = lineas.slice(-MAXIMO_LINEAS_DE_SALIDA).join('\n');
  if (recorte.length > MAXIMO_CARACTERES_DE_SALIDA) recorte = recorte.slice(-MAXIMO_CARACTERES_DE_SALIDA);
  return recorte;
}

function matarArbolDeProcesos(proceso) {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(proceso.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try {
      process.kill(-proceso.pid, 'SIGKILL');
    } catch {
      proceso.kill('SIGKILL');
    }
  }
}

// Ejecuta un comando en la raíz del repo y devuelve { nombre, comando, estado, codigo, segundos, salida }.
function ejecutar({ nombre, comando, raiz, milisegundosMaximo }) {
  return new Promise((resolver) => {
    const inicio = Date.now();
    let salida = '';
    let vencio = false;
    const proceso = spawn(comando, { cwd: raiz, shell: true, windowsHide: true, detached: process.platform !== 'win32' });
    const reloj = setTimeout(() => {
      vencio = true;
      matarArbolDeProcesos(proceso);
    }, milisegundosMaximo);
    proceso.stdout.on('data', (trozo) => { salida += trozo; });
    proceso.stderr.on('data', (trozo) => { salida += trozo; });
    const terminar = (codigo, errorDeArranque) => {
      clearTimeout(reloj);
      const segundos = Math.round((Date.now() - inicio) / 100) / 10;
      if (errorDeArranque) salida += `\nNo se pudo arrancar el comando: ${errorDeArranque.message}`;
      const estado = vencio ? 'TIMEOUT' : codigo === 0 ? 'OK' : 'FAIL';
      resolver({ nombre, comando, estado, codigo, segundos, salida: ultimasLineas(salida), salidaCompleta: salida });
    };
    proceso.on('error', (error) => terminar(1, error));
    proceso.on('close', (codigo) => terminar(codigo));
  });
}

function sinEjecutar(nombre, estado, motivo) {
  return Promise.resolve({ nombre, comando: null, estado, codigo: null, segundos: 0, salida: motivo });
}

function formatearBloque(resultado) {
  const detalle = resultado.comando
    ? ` | comando: ${resultado.comando} | código: ${resultado.codigo} | ${resultado.segundos} s`
    : '';
  return `--- ${resultado.nombre}: ${resultado.estado}${detalle}\n${resultado.salida}`;
}

function leerArgumentos(argumentos) {
  const opciones = { principal: null, pruebas: null, build: null, sinBuild: false, minutosMaximo: MINUTOS_MAXIMO_POR_DEFECTO };
  for (let posicion = 0; posicion < argumentos.length; posicion += 1) {
    const argumento = argumentos[posicion];
    if (argumento === '--sin-build') opciones.sinBuild = true;
    else if (argumento === '--pruebas') opciones.pruebas = argumentos[++posicion];
    else if (argumento === '--build') opciones.build = argumentos[++posicion];
    else if (argumento === '--minutos-maximo') opciones.minutosMaximo = Number(argumentos[++posicion]);
    else if (!opciones.principal) opciones.principal = argumento;
  }
  return opciones;
}

function correrBuild({ comandoBuild, sinBuild, raiz, milisegundosMaximo }) {
  if (comandoBuild) return ejecutar({ nombre: 'BUILD', comando: comandoBuild, raiz, milisegundosMaximo });
  if (sinBuild) return sinEjecutar('BUILD', 'NO_APLICA', MOTIVO_CI_BUILD);
  return sinEjecutar('BUILD', 'NO_DETERMINADO', 'No hay buildCommand, vercel-build ni build.');
}

// ESLINT corre solo. PRUEBAS y BUILD salen NO_APLICA (los valida el CI). Devuelve siempre el orden
// PRUEBAS, BUILD, ESLINT. Los parámetros comandoPruebas/comandoBuild/sinBuild siguen existiendo para las
// pruebas unitarias que ejercitan la ejecución paralela antigua.
async function correrEnTandas({ comandoPruebas, comandoBuild, comandoEslint, sinBuild, raiz, milisegundosMaximo }) {
  const pruebas = comandoPruebas
    ? ejecutar({ nombre: 'PRUEBAS', comando: comandoPruebas, raiz, milisegundosMaximo })
    : sinEjecutar('PRUEBAS', 'NO_APLICA', MOTIVO_CI_PRUEBAS);
  const eslint = comandoEslint
    ? ejecutar({ nombre: 'ESLINT', comando: comandoEslint, raiz, milisegundosMaximo })
    : sinEjecutar('ESLINT', 'NO_APLICA', 'El repo no tiene las reglas del criterio 9 (falta la plantilla eslint-limites) o el diff no trae código JS/TS.');
  const [resultadoPruebas, resultadoEslint] = await Promise.all([pruebas, eslint]);
  const resultadoBuild = await correrBuild({ comandoBuild, sinBuild, raiz, milisegundosMaximo });
  return [resultadoPruebas, resultadoBuild, resultadoEslint];
}

// LINT (criterio 10a): ESLint sobre los archivos JS/TS del diff, con la config que tenga el repo. Si el bloque ESLINT ya corrió
// el mismo comando, se reutiliza su resultado en vez de volver a correrlo. Nunca --fix.
async function resultadoDeLint({ raiz, archivosDeCodigo, resultadoEslint, milisegundosMaximo, formatoJson = false }) {
  if (!archivosDeCodigo.length || !hayConfigEslint(raiz)) {
    return { nombre: 'LINT', comando: null, estado: 'NO_APLICA', codigo: null, segundos: 0, salida: 'El repo no tiene configuración de ESLint o el diff no trae código JS/TS.' };
  }
  if (resultadoEslint && resultadoEslint.comando) return { ...resultadoEslint, nombre: 'LINT' };
  const comando = `npx eslint --max-warnings 0${formatoJson ? ' --format json' : ''} ${archivosDeCodigo.map(citarParaShell).join(' ')}`;
  return ejecutar({ nombre: 'LINT', comando, raiz, milisegundosMaximo });
}

function arbolModificado(raiz) {
  return spawnSync('git', ['status', '--porcelain'], { cwd: raiz, encoding: 'utf8' }).stdout.trim();
}

// Prettier solo corre si el repo lo configura (.prettierrc*, prettier.config.* o la clave "prettier" de package.json).
function hayConfigPrettier(raiz) {
  if (fs.readdirSync(raiz).some((nombre) => nombre.startsWith('.prettierrc') || nombre.startsWith('prettier.config'))) return true;
  const paquete = leerJson(path.join(raiz, 'package.json'));
  return Boolean(paquete && paquete.prettier);
}

// PRETTIER (criterio 5): `prettier --check` sobre los archivos JS/TS del diff. Solo lee: nunca --write.
function resultadoDePrettier({ raiz, archivosDeCodigo, milisegundosMaximo }) {
  if (!archivosDeCodigo.length || !hayConfigPrettier(raiz)) {
    return Promise.resolve({ nombre: 'PRETTIER', comando: null, estado: 'NO_APLICA', codigo: null, segundos: 0, salida: 'El repo no configura Prettier o el diff no trae código JS/TS.' });
  }
  return ejecutar({ nombre: 'PRETTIER', comando: `npx prettier --check ${archivosDeCodigo.map(citarParaShell).join(' ')}`, raiz, milisegundosMaximo });
}

// Si el bloque corrió ESLint con `--format json`, saca de su salida los mensajes ({ ruta, ruleId, line, message, severity })
// y deja en `salida` un texto legible en vez del JSON. Si la salida no es JSON, el bloque queda como estaba.
function mensajesDeEslint(bloque, raiz) {
  if (!bloque || !bloque.comando || !bloque.comando.includes('--format json')) return [];
  let archivos;
  try {
    archivos = JSON.parse(bloque.salidaCompleta);
  } catch {
    return [];
  }
  const mensajes = [];
  for (const archivo of archivos) {
    const ruta = path.relative(raiz, archivo.filePath).replace(/\\/g, '/');
    for (const mensaje of archivo.messages || []) {
      mensajes.push({ ruta, ruleId: mensaje.ruleId, line: mensaje.line, message: mensaje.message, severity: mensaje.severity });
    }
  }
  const texto = mensajes.length
    ? mensajes.map((m) => `${m.ruta}:${m.line || '?'} ${m.severity === 2 ? 'error' : 'warning'} ${m.ruleId || ''} ${m.message}`).join('\n')
    : 'Sin errores ni advertencias de ESLint.';
  bloque.salida = ultimasLineas(texto);
  return mensajes;
}

// Corre todas las verificaciones y devuelve los datos: { resultados, mensajesEslint, arbolCambio, segundosTotales,
// sumaSecuencial }. `resultados` va en el orden PRUEBAS, BUILD, ESLINT, PRETTIER, LINT, AUDIT, TICKETS.
// Suite, build, lint general y audit salen NO_APLICA (CI). Solo corren ESLint (reglas de 1/4/5/9), Prettier y tickets.
// Con `formatoJson` ESLint entrega sus mensajes como datos (lo usa emitir-veredicto.js para clasificarlos por criterio).
// `pruebas` / `build` / `sinBuild` se ignoran (compatibilidad de la CLI antigua).
async function ejecutarVerificaciones({ principal, minutosMaximo = MINUTOS_MAXIMO_POR_DEFECTO, raiz = process.cwd(), formatoJson = false }) {
  const milisegundosMaximo = minutosMaximo * 60 * 1000;
  const inicioTotal = Date.now();
  const arbolAntes = arbolModificado(raiz);

  const archivosDeCodigo = archivosDeCodigoDelDiff(raiz, principal);
  const eslintAplica = archivosDeCodigo.length > 0 && hayReglasEslint(raiz);
  const formato = formatoJson ? ' --format json' : '';

  const comandoEslint = eslintAplica ? `npx eslint --max-warnings 0${formato} ${archivosDeCodigo.map(citarParaShell).join(' ')}` : null;
  const [resultados, prettier] = await Promise.all([
    correrEnTandas({ comandoPruebas: null, comandoBuild: null, comandoEslint, sinBuild: true, raiz, milisegundosMaximo }),
    resultadoDePrettier({ raiz, archivosDeCodigo, milisegundosMaximo }),
  ]);

  const eslint = resultados.find((r) => r.nombre === 'ESLINT');
  const lint = { nombre: 'LINT', comando: null, estado: 'NO_APLICA', codigo: null, segundos: 0, salida: MOTIVO_CI_LINT };
  const audit = { nombre: 'AUDIT', comando: null, estado: 'NO_APLICA', codigo: null, segundos: 0, salida: MOTIVO_CI_AUDIT };
  const arbolDespues = arbolModificado(raiz);
  resultados.push(prettier, lint, audit, resultadoDeTickets(ticketsDeLaRama(raiz, principal)));
  return {
    resultados,
    mensajesEslint: mensajesDeEslint(eslint, raiz),
    arbolCambio: arbolDespues === arbolAntes ? null : arbolDespues,
    segundosTotales: Math.round((Date.now() - inicioTotal) / 100) / 10,
    sumaSecuencial: Math.round(resultados.reduce((suma, r) => suma + r.segundos, 0) * 10) / 10,
  };
}

async function main() {
  const opciones = leerArgumentos(process.argv.slice(2));
  if (!opciones.principal) {
    process.stderr.write('Uso: correr-verificaciones.js <rama principal> [--minutos-maximo N]\n');
    process.exit(1);
  }
  const datos = await ejecutarVerificaciones({
    principal: opciones.principal,
    minutosMaximo: opciones.minutosMaximo,
  });
  const lineas = [
    `VERIFICACIONES EN PARALELO: ${datos.segundosTotales} s en total (la suma de las tres, en secuencia, serían ${datos.sumaSecuencial} s)`,
    `Node: ${process.version}`,
    '',
    ...datos.resultados.filter((r) => r.nombre !== 'PRETTIER').map(formatearBloque),
    '',
    'ARBOL: el gate no corre el build (lo valida el CI); no se compara el árbol de git',
  ];
  process.stdout.write(`${lineas.join('\n')}\n`);
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write(`No se pudieron correr las verificaciones: ${error && error.message ? error.message : error}\n`);
    process.exit(1);
  });
}

module.exports = { elegirComandoPruebas, elegirComandoBuild, hayReglasEslint, hayConfigEslint, hayConfigPrettier, resultadoDeLint, ultimasLineas, formatearBloque, leerArgumentos, correrEnTandas, ejecutarVerificaciones };
