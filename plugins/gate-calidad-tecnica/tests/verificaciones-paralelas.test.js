// Pruebas de correr-verificaciones.js: elección de comandos (legado), ESLint del criterio 9 y ejecución en tandas.
// Suite, build y audit ya no corren por defecto (los valida el CI); las tandas con comandoPruebas/comandoBuild
// siguen cubiertas vía correrEnTandas para no perder la prueba de paralelismo.
// Se corren con: node --test "plugins/gate-calidad-tecnica/tests/*.test.js"

const test = require('node:test');
const assert = require('node:assert');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  elegirComandoPruebas,
  elegirComandoBuild,
  hayReglasEslint,
  ultimasLineas,
  leerArgumentos,
  correrEnTandas,
} = require('../hooks/correr-verificaciones');

const SCRIPT = path.join(__dirname, '..', 'hooks', 'correr-verificaciones.js');

function carpetaTemporal(prefijo) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefijo));
}

function git(carpeta, ...argumentos) {
  return execFileSync('git', argumentos, { cwd: carpeta, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

// Repo con main (commit base) y una rama "cambio" con un archivo .js nuevo. `scripts` va a package.json.
function crearRepo({ scripts, archivosExtra = {} }) {
  const carpeta = carpetaTemporal('gate-verificaciones-');
  git(carpeta, 'init', '-q', '-b', 'main');
  git(carpeta, 'config', 'user.email', 'prueba@polaria.tech');
  git(carpeta, 'config', 'user.name', 'Prueba');
  fs.writeFileSync(path.join(carpeta, '.gitignore'), 'salida/\n');
  if (scripts) fs.writeFileSync(path.join(carpeta, 'package.json'), JSON.stringify({ name: 'repo-prueba', scripts }));
  for (const [nombre, contenido] of Object.entries(archivosExtra)) fs.writeFileSync(path.join(carpeta, nombre), contenido);
  git(carpeta, 'add', '-A');
  git(carpeta, 'commit', '-q', '-m', 'base');
  git(carpeta, 'checkout', '-q', '-b', 'cambio');
  fs.writeFileSync(path.join(carpeta, 'nuevo.js'), 'module.exports = 1;\n');
  git(carpeta, 'add', '-A');
  git(carpeta, 'commit', '-q', '-m', 'cambio');
  return carpeta;
}

function correr(carpeta, ...argumentos) {
  const resultado = spawnSync(process.execPath, [SCRIPT, 'main', ...argumentos], { cwd: carpeta, encoding: 'utf8' });
  return { codigo: resultado.status, salida: resultado.stdout, error: resultado.stderr };
}

function esperar(segundos) {
  return `node -e "setTimeout(() => {}, ${segundos * 1000})"`;
}

test('elegirComandoPruebas: el pedido manda, luego el script test, y sin nada devuelve null', () => {
  const conTest = crearRepo({ scripts: { test: 'echo ok' } });
  const sinNada = carpetaTemporal('gate-sin-nada-');
  assert.strictEqual(elegirComandoPruebas(conTest, 'pytest -q'), 'pytest -q');
  assert.strictEqual(elegirComandoPruebas(conTest, null), 'npm test');
  assert.strictEqual(elegirComandoPruebas(sinNada, null), null);
});

test('elegirComandoBuild respeta el orden del criterio 8: pedido, vercel.json, vercel-build, build, nada', () => {
  const todo = crearRepo({
    scripts: { 'vercel-build': 'x', build: 'y' },
    archivosExtra: { 'vercel.json': JSON.stringify({ buildCommand: 'npm run compilar' }) },
  });
  const soloVercelBuild = crearRepo({ scripts: { 'vercel-build': 'x', build: 'y' } });
  const soloBuild = crearRepo({ scripts: { build: 'y' } });
  const nada = crearRepo({ scripts: { lint: 'z' } });
  assert.strictEqual(elegirComandoBuild(todo, 'npm run del-mcp'), 'npm run del-mcp');
  assert.strictEqual(elegirComandoBuild(todo, null), 'npm run compilar');
  assert.strictEqual(elegirComandoBuild(soloVercelBuild, null), 'npm run vercel-build');
  assert.strictEqual(elegirComandoBuild(soloBuild, null), 'npm run build');
  assert.strictEqual(elegirComandoBuild(nada, null), null);
});

test('hayReglasEslint exige las dos reglas del criterio 9, aunque estén en otro archivo eslint.config*', () => {
  const ambas = carpetaTemporal('gate-eslint-ambas-');
  fs.writeFileSync(path.join(ambas, 'eslint.config.mjs'), 'export default [];\n');
  fs.writeFileSync(
    path.join(ambas, 'eslint.config.limites.mjs'),
    "export default [{ rules: { 'max-lines-per-function': 'error', 'sonarjs/cognitive-complexity': 'error' } }];\n",
  );
  const unaSola = carpetaTemporal('gate-eslint-una-');
  fs.writeFileSync(path.join(unaSola, 'eslint.config.mjs'), "export default [{ rules: { 'max-lines-per-function': 'error' } }];\n");
  const ninguna = carpetaTemporal('gate-eslint-ninguna-');
  assert.strictEqual(hayReglasEslint(ambas), true);
  assert.strictEqual(hayReglasEslint(unaSola), false);
  assert.strictEqual(hayReglasEslint(ninguna), false);
});

test('ultimasLineas conserva solo el final de una salida larga', () => {
  const larga = Array.from({ length: 200 }, (_, indice) => `línea ${indice + 1}`).join('\n');
  const recorte = ultimasLineas(larga);
  assert.ok(recorte.includes('línea 200'));
  assert.ok(!recorte.includes('línea 1\n'));
  assert.ok(recorte.split('\n').length <= 60);
});

test('leerArgumentos separa la rama principal de las opciones', () => {
  const opciones = leerArgumentos(['origin/main', '--build', 'npm run x', '--pruebas', 'pytest', '--minutos-maximo', '5']);
  assert.deepStrictEqual(opciones, { principal: 'origin/main', pruebas: 'pytest', build: 'npm run x', sinBuild: false, minutosMaximo: 5 });
  assert.strictEqual(leerArgumentos(['main', '--sin-build']).sinBuild, true);
});

test('CLI: PRUEBAS, BUILD, LINT y AUDIT salen NO_APLICA (CI) aunque el repo tenga scripts test/build', () => {
  const carpeta = crearRepo({ scripts: { test: 'echo no-deberia-correr', build: 'echo no-deberia-correr' } });
  const { codigo, salida } = correr(carpeta);
  assert.strictEqual(codigo, 0);
  assert.match(salida, /--- PRUEBAS: NO_APLICA/);
  assert.match(salida, /--- BUILD: NO_APLICA/);
  assert.match(salida, /--- LINT: NO_APLICA/);
  assert.match(salida, /--- AUDIT: NO_APLICA/);
  assert.match(salida, /lo valida el CI|valida el CI/i);
  assert.ok(!salida.includes('no-deberia-correr'));
  assert.match(salida, /ARBOL: el gate no corre el build/);
});

test('sin rama principal termina con código 1 y el uso', () => {
  const resultado = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' });
  assert.strictEqual(resultado.status, 1);
  assert.match(resultado.stderr, /Uso: correr-verificaciones\.js/);
});

test('correrEnTandas: pruebas y ESLint corren a la vez cuando se pasan comandos (legado/paralelismo)', async () => {
  const inicio = Date.now();
  const resultados = await correrEnTandas({
    comandoPruebas: esperar(2),
    comandoBuild: null,
    comandoEslint: esperar(2),
    sinBuild: true,
    raiz: carpetaTemporal('gate-tandas-'),
    milisegundosMaximo: 60000,
  });
  const segundos = (Date.now() - inicio) / 1000;
  assert.deepStrictEqual(resultados.map((r) => r.nombre), ['PRUEBAS', 'BUILD', 'ESLINT']);
  assert.deepStrictEqual(resultados.map((r) => r.estado), ['OK', 'NO_APLICA', 'OK']);
  assert.ok(segundos < 3.6, `en paralelo deberían tardar poco más de 2 s y tardaron ${segundos} s`);
});

test('correrEnTandas: el build no arranca hasta que terminan las pruebas (POL-412)', async () => {
  const marca = path.join(carpetaTemporal('gate-marca-'), 'pruebas-terminaron.txt').replace(/\\/g, '/');
  const escribirAlTerminar = `node -e "setTimeout(() => require('fs').writeFileSync('${marca}', '1'), 1500)"`;
  const falla7SiNoTerminaron = `node -e "process.exit(require('fs').existsSync('${marca}') ? 0 : 7)"`;
  const resultados = await correrEnTandas({
    comandoPruebas: escribirAlTerminar,
    comandoBuild: falla7SiNoTerminaron,
    comandoEslint: null,
    sinBuild: false,
    raiz: carpetaTemporal('gate-orden-'),
    milisegundosMaximo: 60000,
  });
  assert.deepStrictEqual(resultados.map((r) => r.nombre), ['PRUEBAS', 'BUILD', 'ESLINT']);
  assert.strictEqual(resultados[0].estado, 'OK');
  assert.strictEqual(resultados[1].estado, 'OK');
  assert.strictEqual(resultados[2].estado, 'NO_APLICA');
});

test('correrEnTandas: una verificación que falla se reporta como FAIL y no tumba las demás', async () => {
  const resultados = await correrEnTandas({
    comandoPruebas: 'node -e "console.error(\'boom\'); process.exit(3)"',
    comandoBuild: 'echo compilado',
    comandoEslint: null,
    sinBuild: false,
    raiz: carpetaTemporal('gate-fail-'),
    milisegundosMaximo: 60000,
  });
  assert.strictEqual(resultados[0].estado, 'FAIL');
  assert.match(resultados[0].salida, /boom/);
  assert.strictEqual(resultados[1].estado, 'OK');
});

test('correrEnTandas: una verificación que pasa el tiempo máximo se corta y queda como TIMEOUT', async () => {
  const inicio = Date.now();
  const resultados = await correrEnTandas({
    comandoPruebas: esperar(30),
    comandoBuild: 'echo compilado',
    comandoEslint: null,
    sinBuild: false,
    raiz: carpetaTemporal('gate-timeout-'),
    milisegundosMaximo: 9000,
  });
  assert.strictEqual(resultados[0].estado, 'TIMEOUT');
  assert.strictEqual(resultados[1].estado, 'OK');
  assert.ok(Date.now() - inicio < 28000, 'el corte por tiempo máximo debe ocurrir antes de que termine el comando de 30 s');
});

test('CLI: sin scripts de test/build igual reporta PRUEBAS y BUILD como NO_APLICA por CI', () => {
  const carpeta = crearRepo({ scripts: null });
  const { codigo, salida } = correr(carpeta);
  assert.strictEqual(codigo, 0);
  assert.match(salida, /--- PRUEBAS: NO_APLICA/);
  assert.match(salida, /--- BUILD: NO_APLICA/);
});
