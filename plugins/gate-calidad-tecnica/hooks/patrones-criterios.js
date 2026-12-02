// Patrones de los criterios 3 (secretos) y 4 (código de debug) del Gate de Calidad Técnica, compartidos por:
//   - avisar-criterios-al-escribir.js: avisa mientras la IA escribe el archivo.
//   - emitir-veredicto.js: emite el veredicto de esos criterios sobre las líneas nuevas del diff.
// Son la misma regla en los dos sitios: lo que avisa al escribir es lo que hace FAIL en el gate.
// Los mensajes nunca incluyen el valor del secreto, solo el número de línea y el tipo.

// Valores que son marcas de posición y no un secreto real.
const VALOR_DE_EJEMPLO = /^(x+|\*+|\.+|<.*>|\$\{.*\}|your[-_ ].*|changeme|change[-_]me|example.*|placeholder.*|dummy.*|test|secret|password|token)$/i;

const PATRONES_DE_SECRETO = [
  { tipo: 'llave de acceso de AWS', patron: /\bAKIA[0-9A-Z]{16}\b/ },
  { tipo: 'token de GitHub', patron: /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}\b/ },
  { tipo: 'llave de API tipo sk-', patron: /\bsk-[A-Za-z0-9_-]{20,}/ },
  { tipo: 'token de Slack', patron: /\bxox[baprs]-[A-Za-z0-9-]{10,}/ },
  { tipo: 'clave privada', patron: /-----BEGIN (RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY( BLOCK)?-----/ },
  { tipo: 'JWT', patron: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
];
// Asignación de un texto fijo de 8 o más caracteres a un nombre que suena a credencial (clave, token, secreto…).
const ASIGNACION_DE_SECRETO =
  /\b[\w.-]*(password|passwd|pwd|secret|api[_-]?key|access[_-]?key|auth[_-]?token|token)\w*["']?\s*[:=]\s*(["'`])([^"'`\s]{8,})\2/i;

// Las marcas y los verbos de la nota pendiente se arman por partes: así el texto de este archivo no coincide con lo
// que el propio detector busca y no se marca a sí mismo.
const MARCAS_DE_NOTA = ['TO' + 'DO', 'FIX' + 'ME', 'X'.repeat(3)].join('|');
const VERBOS_DE_BORRAR = ['bor' + 'rar', 'elimi' + 'nar', 'qui' + 'tar', 'remo' + 've', 'dele' + 'te'].join('|');
const NOTA_PENDIENTE_DE_BORRAR = new RegExp(`\\b(${MARCAS_DE_NOTA})\\b[^\\n]{0,20}\\b(${VERBOS_DE_BORRAR})\\b`, 'i');

const PATRONES_DE_DEBUG = [
  { tipo: 'console.log/debug/trace', patron: /\bconsole\.(log|debug|trace)\s*\(/ },
  { tipo: 'debugger', patron: /^\s*debugger\s*;?\s*$/ },
  { tipo: 'print de depuración', patron: /^\s*print\s*\(/, soloEn: new Set(['.py']) },
  { tipo: 'nota pendiente de borrar', patron: NOTA_PENDIENTE_DE_BORRAR },
];

// `lineas` es un arreglo de textos; el número de línea que devuelve es el índice + 1.
function buscarSecretos(lineas) {
  const hallazgos = [];
  lineas.forEach((linea, indice) => {
    const conocido = PATRONES_DE_SECRETO.find(({ patron }) => patron.test(linea));
    if (conocido) {
      hallazgos.push({ criterio: 3, linea: indice + 1, texto: `posible ${conocido.tipo} escrito en el código` });
      return;
    }
    const asignacion = ASIGNACION_DE_SECRETO.exec(linea);
    if (asignacion && !VALOR_DE_EJEMPLO.test(asignacion[3])) {
      hallazgos.push({ criterio: 3, linea: indice + 1, texto: 'posible credencial asignada como texto fijo' });
    }
  });
  return hallazgos;
}

function buscarDebug(lineas, extension) {
  const hallazgos = [];
  lineas.forEach((linea, indice) => {
    const encontrado = PATRONES_DE_DEBUG.find(
      ({ patron, soloEn }) => (!soloEn || soloEn.has(extension)) && patron.test(linea)
    );
    if (encontrado) hallazgos.push({ criterio: 4, linea: indice + 1, texto: `código de debug (${encontrado.tipo})` });
  });
  return hallazgos;
}

module.exports = { buscarSecretos, buscarDebug, PATRONES_DE_SECRETO, PATRONES_DE_DEBUG };
