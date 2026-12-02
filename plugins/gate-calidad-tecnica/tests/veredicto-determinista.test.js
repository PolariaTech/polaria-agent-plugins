// Pruebas del veredicto determinista del gate (POL-494): los criterios de código los decide emitir-veredicto.js sin
// llamar a ninguna IA, y la IA solo evalúa los criterios 2 y 7 cuando el diff los activa.
// Los valores de secretos y de debug se arman al ejecutar: el plugin es público y el diff de este PR no puede
// contener un secreto ni un console.log literal.
// Se corren con: node --test "plugins/gate-calidad-tecnica/tests/*.test.js"

const test = require('node:test');
const assert = require('node:assert');

const {
  evaluarVeredicto,
  parsearDiff,
  parsearReporteIa,
  criterioDeRegla,
} = require('../hooks/emitir-veredicto');
const { criteriosConFail } = require('../hooks/registrar-veredicto');
const { leerMarca } = require('../hooks/ronda-previa');

const LLAVE_AWS = ['AKIA', 'A'.repeat(16)].join('');
const LINEA_DEBUG = `${['console', 'log'].join('.')}("buscando usuario");`;
const LINEA_TODO = `// ${['TODO', 'borrar'].join(' ')} esto`;

const CODIGO = { ruta: 'src/precio.ts', lineasNuevas: [{ linea: 1, texto: 'export const total = 1;' }] };
const PRUEBA = { ruta: 'src/precio.test.ts', lineasNuevas: [{ linea: 1, texto: "it('suma el total', () => {});" }] };

function verificaciones(sobre = {}) {
  return {
    PRUEBAS: { estado: 'OK', salida: 'tests 3 / pass 3 / fail 0' },
    BUILD: { estado: 'OK', salida: 'Compiled successfully' },
    ARBOL: { estado: 'OK', salida: 'sin cambios' },
    ESLINT: { estado: 'NO_APLICA', salida: '' },
    LINT: { estado: 'NO_APLICA', salida: '' },
    AUDIT: { estado: 'NO_APLICA', salida: '' },
    TICKETS: { estado: 'OK', salida: '1 ticket(s): POL-81 (máximo 3).' },
    PRETTIER: { estado: 'NO_APLICA', salida: '' },
    mensajesEslint: [],
    ...sobre,
  };
}

function entrada(sobre = {}) {
  return {
    tipo: 'Feature',
    clasificacion: 'CON_CODIGO_PROPIO',
    archivos: [CODIGO, PRUEBA],
    verificaciones: verificaciones(),
    tamano: { fails: [], advertencias: [] },
    ronda: { ronda: 'COMPLETA' },
    iaReporte: null,
    sinIa: false,
    ...sobre,
  };
}

function conLinea(texto, ruta = 'src/precio.ts') {
  return { ruta, lineasNuevas: [{ linea: 7, texto }] };
}

function estadoDe(resultado, numero) {
  return resultado.filas.find((fila) => fila.numero === numero).estado;
}

// ---------- Un caso que falla y uno que pasa por cada criterio de código (CA3) ----------

test('criterio 1: un nombre ambiguo es FAIL y un nombre claro es PASS', () => {
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada({ archivos: [conLinea('const temp = calcular();'), PRUEBA] })), 1), 'FAIL');
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada({ archivos: [conLinea('const data2 = calcular();'), PRUEBA] })), 1), 'FAIL');
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada()), 1), 'PASS');
});

test('criterio 3: una llave armada al ejecutarse es FAIL y el mismo archivo sin ella es PASS', () => {
  const conLlave = evaluarVeredicto(entrada({ archivos: [conLinea(`const clave = "${LLAVE_AWS}";`), PRUEBA] }));
  assert.strictEqual(estadoDe(conLlave, 3), 'FAIL');
  assert.ok(!JSON.stringify(conLlave).includes(LLAVE_AWS), 'el reporte nunca muestra el valor del secreto');
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada()), 3), 'PASS');
});

test('criterio 4 (CA2): un console.log nuevo es FAIL con el revisor de IA desactivado y sin ninguna llamada a la IA', () => {
  let llamadas = 0;
  const resultado = evaluarVeredicto(entrada({ archivos: [conLinea(LINEA_DEBUG), PRUEBA], sinIa: true }), {
    revisor: () => { llamadas += 1; },
  });
  assert.strictEqual(estadoDe(resultado, 4), 'FAIL');
  assert.strictEqual(llamadas, 0);
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada({ archivos: [conLinea(LINEA_TODO), PRUEBA] })), 4), 'FAIL');
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada()), 4), 'PASS');
});

test('criterio 5: Prettier fallando es FAIL, Prettier en verde es PASS y sin herramientas es N/A', () => {
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada({ verificaciones: verificaciones({ PRETTIER: { estado: 'FAIL', salida: 'src/precio.ts' } }) })), 5), 'FAIL');
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada({ verificaciones: verificaciones({ PRETTIER: { estado: 'OK', salida: '' } }) })), 5), 'PASS');
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada()), 5), 'N/A');
});

test('criterio 5: una regla de convenciones de ESLint cuenta como criterio 5', () => {
  const mensajesEslint = [{ ruta: 'src/precio.ts', ruleId: '@typescript-eslint/explicit-module-boundary-types', line: 1, message: 'falta el tipo', severity: 2 }];
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada({ verificaciones: verificaciones({ ESLINT: { estado: 'FAIL' }, LINT: { estado: 'FAIL' }, mensajesEslint }) })), 5), 'FAIL');
});

test('criterio 6: la suite en rojo, código sin ningún archivo de prueba y un Bug sin test nuevo son FAIL', () => {
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada({ verificaciones: verificaciones({ PRUEBAS: { estado: 'FAIL', salida: 'fail 1' } }) })), 6), 'FAIL');
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada({ archivos: [CODIGO] })), 6), 'FAIL');
  const bugSinTest = evaluarVeredicto(entrada({ tipo: 'Bug', archivos: [CODIGO, { ruta: 'src/precio.test.ts', lineasNuevas: [{ linea: 1, texto: '// ajuste menor' }] }] }));
  assert.strictEqual(estadoDe(bugSinTest, 6), 'FAIL');
});

test('criterio 6: un Bug con un test nuevo pasa y una clasificación sin código propio es N/A', () => {
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada({ tipo: 'Bug' })), 6), 'PASS');
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada({ clasificacion: 'SIN_CODIGO_PROPIO', archivos: [{ ruta: 'README.md', lineasNuevas: [] }] })), 6), 'N/A');
});

test('criterio 6: sin comando de pruebas no hay salida real y es FAIL', () => {
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada({ verificaciones: verificaciones({ PRUEBAS: { estado: 'NO_DETERMINADO', salida: 'sin comando' } }) })), 6), 'FAIL');
});

test('criterio 8: build en error o árbol modificado es FAIL; build en verde es PASS; sin build es N/A', () => {
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada({ verificaciones: verificaciones({ BUILD: { estado: 'FAIL', salida: 'Type error' } }) })), 8), 'FAIL');
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada({ verificaciones: verificaciones({ ARBOL: { estado: 'FAIL', salida: 'M dist/x.js' } }) })), 8), 'FAIL');
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada()), 8), 'PASS');
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada({ verificaciones: verificaciones({ BUILD: { estado: 'NO_APLICA', salida: '' } }) })), 8), 'N/A');
});

test('criterio 9: un hallazgo de medir-tamano o una regla de tamaño de ESLint es FAIL; sin ellos es PASS; sin código propio es N/A', () => {
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada({ tamano: { fails: ['FAIL max-lines src/precio.ts (310 líneas, límite 300)'], advertencias: [] } })), 9), 'FAIL');
  const mensajesEslint = [{ ruta: 'src/precio.ts', ruleId: 'sonarjs/cognitive-complexity', line: 3, message: 'complejidad 22', severity: 2 }];
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada({ verificaciones: verificaciones({ ESLINT: { estado: 'FAIL' }, mensajesEslint }) })), 9), 'FAIL');
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada()), 9), 'PASS');
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada({ clasificacion: 'SIN_CODIGO_PROPIO', archivos: [{ ruta: 'README.md', lineasNuevas: [] }] })), 9), 'N/A');
});

test('criterio 9: una advertencia de archivo heredado no es FAIL y sale en las advertencias no bloqueantes', () => {
  const resultado = evaluarVeredicto(entrada({ tamano: { fails: [], advertencias: ['ADVERTENCIA max-lines src/viejo.ts (420 líneas)'] } }));
  assert.strictEqual(estadoDe(resultado, 9), 'PASS');
  assert.ok(resultado.advertencias.some((linea) => linea.includes('src/viejo.ts')));
});

test('criterio 10: un error de lint o una vulnerabilidad nueva es FAIL; todo en verde es PASS; sin lint ni audit es N/A', () => {
  const mensajesEslint = [{ ruta: 'src/precio.ts', ruleId: 'no-undef', line: 2, message: 'x no está definida', severity: 2 }];
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada({ verificaciones: verificaciones({ LINT: { estado: 'FAIL' }, mensajesEslint }) })), 10), 'FAIL');
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada({ verificaciones: verificaciones({ AUDIT: { estado: 'FAIL', salida: 'NUEVAS: lodash (high)' } }) })), 10), 'FAIL');
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada({ verificaciones: verificaciones({ LINT: { estado: 'OK' }, AUDIT: { estado: 'OK' } }) })), 10), 'PASS');
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada()), 10), 'N/A');
});

test('criterio 11: más de 3 tickets es FAIL; hasta 3 es PASS; ninguno es N/A', () => {
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada({ verificaciones: verificaciones({ TICKETS: { estado: 'FAIL', salida: '4 tickets: POL-1, POL-2, POL-3, POL-4' } }) })), 11), 'FAIL');
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada()), 11), 'PASS');
  assert.strictEqual(estadoDe(evaluarVeredicto(entrada({ verificaciones: verificaciones({ TICKETS: { estado: 'NO_APLICA', salida: '' } }) })), 11), 'N/A');
});

test('criterio 12: mientras no exista el detector de datos reales (POL-490) sale N/A y lo dice', () => {
  const fila = evaluarVeredicto(entrada()).filas.find((f) => f.numero === 12);
  assert.strictEqual(fila.estado, 'N/A');
  assert.match(fila.evidencia, /POL-490/);
});

test('un lint con solo errores de otras reglas (criterios 1, 4, 5, 9) no hace FAIL el criterio 10', () => {
  const mensajesEslint = [{ ruta: 'src/precio.ts', ruleId: 'no-console', line: 2, message: 'sin console', severity: 2 }];
  const resultado = evaluarVeredicto(entrada({ verificaciones: verificaciones({ LINT: { estado: 'FAIL' }, ESLINT: { estado: 'FAIL' }, mensajesEslint }) }));
  assert.strictEqual(estadoDe(resultado, 4), 'FAIL');
  assert.strictEqual(estadoDe(resultado, 10), 'PASS');
});

test('criterioDeRegla manda cada regla de ESLint a su criterio', () => {
  assert.strictEqual(criterioDeRegla('id-denylist'), 1);
  assert.strictEqual(criterioDeRegla('no-console'), 4);
  assert.strictEqual(criterioDeRegla('prettier/prettier'), 5);
  assert.strictEqual(criterioDeRegla('max-lines-per-function'), 9);
  assert.strictEqual(criterioDeRegla('no-undef'), 10);
  assert.strictEqual(criterioDeRegla(null), 10);
});

// ---------- La IA solo evalúa 2 y 7, y solo si el diff los activa (CA6) ----------

test('CA6: un diff que no activa ningún criterio de IA no invoca al revisor y se aprueba', () => {
  let llamadas = 0;
  const resultado = evaluarVeredicto(entrada(), { revisor: () => { llamadas += 1; } });
  assert.strictEqual(llamadas, 0);
  assert.deepStrictEqual(resultado.iaActivados, []);
  assert.strictEqual(estadoDe(resultado, 2), 'N/A');
  assert.strictEqual(estadoDe(resultado, 7), 'N/A');
  assert.strictEqual(resultado.veredicto, 'APROBADO');
  assert.match(resultado.texto, /IA_ACTIVADOS: ninguno/);
});

test('una llamada con await activa el criterio 2 y un archivo de formulario activa el 7', () => {
  const conAwait = evaluarVeredicto(entrada({ archivos: [conLinea('const r = await fetch(url);'), PRUEBA] }));
  assert.deepStrictEqual(conAwait.iaActivados, [2]);
  const conFormulario = evaluarVeredicto(entrada({ archivos: [{ ruta: 'schemas/schema_orden_venta.md', lineasNuevas: [] }, CODIGO, PRUEBA] }));
  assert.deepStrictEqual(conFormulario.iaActivados, [7]);
});

test('con un criterio de IA activo y sin su reporte el veredicto queda PENDIENTE_IA, nunca APROBADO', () => {
  const resultado = evaluarVeredicto(entrada({ archivos: [conLinea('const r = await fetch(url);'), PRUEBA] }));
  assert.strictEqual(resultado.veredicto, 'PENDIENTE_IA');
  assert.strictEqual(estadoDe(resultado, 2), 'PENDIENTE_IA');
});

test('con la IA desactivada o no disponible, el criterio activo sale NO EVALUADO y el veredicto no puede ser APROBADO', () => {
  const resultado = evaluarVeredicto(entrada({ archivos: [conLinea('const r = await fetch(url);'), PRUEBA], sinIa: true }));
  assert.strictEqual(estadoDe(resultado, 2), 'NO EVALUADO');
  assert.strictEqual(resultado.veredicto, 'RECHAZADO');
  assert.match(resultado.texto, /NO EVALUADO/);
});

test('con el reporte de la IA el criterio 2 toma su estado y el veredicto se completa', () => {
  const iaReporte = '| **2. Manejo de Errores** | `[PASS]` | La llamada revisa `error`. |';
  const aprobado = evaluarVeredicto(entrada({ archivos: [conLinea('const r = await fetch(url);'), PRUEBA], iaReporte }));
  assert.strictEqual(estadoDe(aprobado, 2), 'PASS');
  assert.strictEqual(aprobado.veredicto, 'APROBADO');
  const rechazado = evaluarVeredicto(entrada({ archivos: [conLinea('const r = await fetch(url);'), PRUEBA], iaReporte: iaReporte.replace('PASS', 'FAIL') }));
  assert.strictEqual(estadoDe(rechazado, 2), 'FAIL');
  assert.strictEqual(rechazado.veredicto, 'RECHAZADO');
});

test('en una ronda acotada los criterios de IA que el delta no activa y no fallaron antes salen HEREDADO', () => {
  const resultado = evaluarVeredicto(entrada({
    ronda: { ronda: 'ACOTADA', shaPrevio: '9f2c41ab7d3e', criteriosFail: [4] },
    archivos: [conLinea('const r = await fetch(url);'), PRUEBA],
    archivosDelta: [CODIGO],
  }));
  assert.strictEqual(estadoDe(resultado, 2), 'HEREDADO');
  assert.deepStrictEqual(resultado.iaActivados, []);
});

// ---------- Reproducibilidad (CA7) y equivalencia con el revisor actual (R8) ----------

test('CA7: la misma entrada dos veces da exactamente el mismo reporte', () => {
  const datos = entrada({ archivos: [conLinea(`const clave = "${LLAVE_AWS}";`), conLinea(LINEA_DEBUG), PRUEBA], tipo: 'Bug' });
  assert.strictEqual(JSON.stringify(evaluarVeredicto(datos)), JSON.stringify(evaluarVeredicto(datos)));
  assert.strictEqual(evaluarVeredicto(datos).texto, evaluarVeredicto(datos).texto);
});

test('R8: el ejemplo 1 del revisor (secreto, debug, Bug sin test, build roto) da FAIL en 3, 4, 6 y 8 y RECHAZADO', () => {
  const resultado = evaluarVeredicto(entrada({
    tipo: 'Bug',
    archivos: [{ ruta: 'services/user.ts', lineasNuevas: [{ linea: 11, texto: `const token = "${LLAVE_AWS}";` }, { linea: 12, texto: LINEA_DEBUG }] }],
    verificaciones: verificaciones({ BUILD: { estado: 'FAIL', salida: 'Type error: Property comprador no existe' } }),
  }));
  const fallan = resultado.filas.filter((fila) => fila.estado === 'FAIL').map((fila) => fila.numero);
  assert.deepStrictEqual(fallan, [3, 4, 6, 8]);
  assert.strictEqual(resultado.veredicto, 'RECHAZADO');
});

test('R8: el ejemplo 2 del revisor (corrección del manejo de errores, ronda acotada) se aprueba con la IA en PASS', () => {
  const resultado = evaluarVeredicto(entrada({
    tipo: 'Bug',
    ronda: { ronda: 'ACOTADA', shaPrevio: '9f2c41ab7d3e', criteriosFail: [2] },
    archivos: [{ ruta: 'services/user.ts', lineasNuevas: [{ linea: 13, texto: 'if (error) throw new Error(error.message);' }] }, PRUEBA],
    archivosDelta: [{ ruta: 'services/user.ts', lineasNuevas: [{ linea: 12, texto: "const { data, error } = await supabase.from('users').select();" }] }],
    iaReporte: '| **2. Manejo de Errores** | `[PASS]` | La query revisa `error` y lanza una excepción. |',
  }));
  assert.strictEqual(estadoDe(resultado, 2), 'PASS');
  assert.strictEqual(resultado.veredicto, 'APROBADO');
});

// ---------- Formato y contrato con registrar-veredicto.js y ronda-previa.js ----------

test('la tabla conserva el formato que lee registrar-veredicto.js y trae el criterio 12', () => {
  const resultado = evaluarVeredicto(entrada({ archivos: [conLinea(LINEA_DEBUG), PRUEBA] }));
  assert.match(resultado.texto, /\| \*\*4\. Código de Debug\*\* \| `\[FAIL\]` \|/);
  assert.match(resultado.texto, /\| \*\*12\. /);
  assert.match(resultado.texto, /\*\*Veredicto Final\*\*: `RECHAZADO`/);
  assert.deepStrictEqual(criteriosConFail(resultado.texto), [4]);
});

test('registrar-veredicto y ronda-previa reconocen el criterio 12', () => {
  assert.deepStrictEqual(criteriosConFail('| **12. Datos reales** | `[FAIL]` | x |'), [12]);
  assert.deepStrictEqual(leerMarca('VEREDICTO: RECHAZADO\nCRITERIOS_FAIL: 4,12\n').criteriosFail, [4, 12]);
});

test('parsearDiff devuelve las líneas nuevas con su número de línea y ignora lo que se borra', () => {
  const diff = [
    'diff --git a/src/a.ts b/src/a.ts',
    '--- a/src/a.ts',
    '+++ b/src/a.ts',
    '@@ -3,2 +3,3 @@',
    ' const igual = 1;',
    '-const viejo = 2;',
    '+const nuevo = 3;',
    '+const otro = 4;',
    'diff --git a/src/b.ts b/src/b.ts',
    '--- a/src/b.ts',
    '+++ b/src/b.ts',
    '@@ -0,0 +1 @@',
    '+export {};',
  ].join('\n');
  const archivos = parsearDiff(diff);
  assert.deepStrictEqual(archivos.map((a) => a.ruta), ['src/a.ts', 'src/b.ts']);
  assert.deepStrictEqual(archivos[0].lineasNuevas, [{ linea: 4, texto: 'const nuevo = 3;' }, { linea: 5, texto: 'const otro = 4;' }]);
  assert.deepStrictEqual(archivos[1].lineasNuevas, [{ linea: 1, texto: 'export {};' }]);
});

test('parsearReporteIa lee las filas de la tabla del revisor', () => {
  const filas = parsearReporteIa('| **2. Manejo de Errores** | `[FAIL]` | Falta el catch. |\n| **7. Validación de Formularios** | `[N/A]` | No hay formulario. |');
  assert.deepStrictEqual(filas.map((f) => [f.numero, f.estado]), [[2, 'FAIL'], [7, 'N/A']]);
  assert.strictEqual(filas[0].evidencia, 'Falta el catch.');
});

test('CA6: cuando el diff activa el criterio 2 el revisor se invoca una sola vez y solo con ese criterio', () => {
  const pedidos = [];
  const resultado = evaluarVeredicto(entrada({ archivos: [conLinea('const r = await fetch(url);'), PRUEBA] }), {
    revisor: (criterios) => {
      pedidos.push(criterios);
      return '| **2. Manejo de Errores** | `[PASS]` | La llamada revisa `error`. |';
    },
  });
  assert.deepStrictEqual(pedidos, [[2]]);
  assert.strictEqual(resultado.veredicto, 'APROBADO');
});

// ---------- La línea de comandos sobre un repo real ----------

const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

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
