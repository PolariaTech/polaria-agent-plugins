// Pruebas de la línea de comandos de emitir-veredicto.js sobre repos git temporales (POL-494): el veredicto sale por
// código, los datos de la primera corrida se guardan dentro de .git/ y la segunda llamada (--ia) los reutiliza.
// Los valores de debug se arman al ejecutar: el plugin es público y el diff de este PR no puede contener un console.log literal.
// Se corren con: node --test "plugins/gate-calidad-tecnica/tests/*.test.js"

const test = require('node:test');
const assert = require('node:assert');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const LINEA_DEBUG = `${['console', 'log'].join('.')}("buscando usuario");`;

const SCRIPT = path.join(__dirname, '..', 'hooks', 'emitir-veredicto.js');

function repoConCambio(archivos) {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-veredicto-'));
  const git = (...argumentos) => execFileSync('git', argumentos, { cwd: carpeta, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'prueba@polaria.tech');
  git('config', 'user.name', 'Prueba');
  fs.writeFileSync(path.join(carpeta, 'LEEME.md'), 'base\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  git('checkout', '-q', '-b', 'cambio');
  for (const [ruta, contenido] of Object.entries(archivos)) {
    fs.mkdirSync(path.dirname(path.join(carpeta, ruta)), { recursive: true });
    fs.writeFileSync(path.join(carpeta, ruta), contenido);
  }
  git('add', '-A');
  git('commit', '-q', '-m', 'cambio');
  return carpeta;
}

function correrCli(carpeta, argumentos, entradaEstandar = '') {
  const resultado = spawnSync(process.execPath, [SCRIPT, ...argumentos], { cwd: carpeta, encoding: 'utf8', input: entradaEstandar });
  return { codigo: resultado.status, salida: resultado.stdout, error: resultado.stderr };
}

const PRUEBAS_EN_VERDE = ['--pruebas', 'node -e "process.exit(0)"', '--sin-build'];

test('CLI: un repo con un console.log nuevo sale RECHAZADO por código, sin IA, y el código de salida es 0', () => {
  const carpeta = repoConCambio({
    'src/saludo.js': `const saludo = "hola";\n${LINEA_DEBUG}\nmodule.exports = saludo;\n`,
    'src/saludo.test.js': "it('saluda', () => {});\n",
  });
  const { codigo, salida } = correrCli(carpeta, ['main', ...PRUEBAS_EN_VERDE, '--tipo', 'Feature']);
  assert.strictEqual(codigo, 0, salida);
  assert.match(salida, /\| \*\*4\. Código de Debug\*\* \| `\[FAIL\]` \|/);
  assert.match(salida, /\| \*\*6\. Pruebas\*\* \| `\[PASS\]` \|/);
  assert.match(salida, /IA_ACTIVADOS: ninguno/);
  assert.match(salida, /\*\*Veredicto Final\*\*: `RECHAZADO`/);
});

test('CLI: un repo limpio sale APROBADO y repetir la corrida da exactamente el mismo reporte (CA7)', () => {
  const carpeta = repoConCambio({
    'src/saludo.js': 'const saludo = "hola";\nmodule.exports = saludo;\n',
    'src/saludo.test.js': "it('saluda', () => {});\n",
  });
  const primera = correrCli(carpeta, ['main', ...PRUEBAS_EN_VERDE]);
  const segunda = correrCli(carpeta, ['main', ...PRUEBAS_EN_VERDE]);
  assert.match(primera.salida, /\*\*Veredicto Final\*\*: `APROBADO`/, primera.salida + primera.error);
  assert.strictEqual(primera.salida, segunda.salida);
});

test('CLI: con await el veredicto queda PENDIENTE_IA; --ia reutiliza los datos guardados en .git y completa; --sin-ia lo rechaza', () => {
  const carpeta = repoConCambio({
    'src/datos.js': 'module.exports = async (url) => { const r = await fetch(url); return r; };\n',
    'src/datos.test.js': "it('trae datos', () => {});\n",
  });
  const primera = correrCli(carpeta, ['main', ...PRUEBAS_EN_VERDE]);
  assert.match(primera.salida, /IA_ACTIVADOS: 2/);
  assert.match(primera.salida, /\*\*Veredicto Final\*\*: `PENDIENTE_IA`/);
  const guardados = fs.readdirSync(path.join(carpeta, '.git', 'polaria-gate')).filter((nombre) => nombre.startsWith('datos-'));
  assert.strictEqual(guardados.length, 1);
  assert.ok(!fs.existsSync(path.join(carpeta, 'polaria-gate')), 'no se crea nada en el proyecto');

  const conIa = correrCli(carpeta, ['main', '--ia'], '| **2. Manejo de Errores** | `[PASS]` | La llamada va dentro de un try. |');
  assert.match(conIa.salida, /\| \*\*2\. Manejo de Errores\*\* \| `\[PASS\]` \|/);
  assert.match(conIa.salida, /\*\*Veredicto Final\*\*: `APROBADO`/);

  const sinIa = correrCli(carpeta, ['main', '--sin-ia', ...PRUEBAS_EN_VERDE]);
  assert.match(sinIa.salida, /`\[NO EVALUADO\]`/);
  assert.match(sinIa.salida, /\*\*Veredicto Final\*\*: `RECHAZADO`/);
});

test('CLI: sin rama principal sale con código 1 y explica el uso', () => {
  const carpeta = repoConCambio({ 'src/a.js': 'module.exports = 1;\n' });
  const { codigo, error } = correrCli(carpeta, []);
  assert.strictEqual(codigo, 1);
  assert.match(error, /Uso: emitir-veredicto\.js/);
});
