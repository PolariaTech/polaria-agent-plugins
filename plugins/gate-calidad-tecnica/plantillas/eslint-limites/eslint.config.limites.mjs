// Límites de tamaño y complejidad del criterio 9 del Gate de Calidad Técnica (POL-399) y reglas de los criterios 1 (nombres
// ambiguos) y 4 (código de debug), que el gate decide por código (POL-494).
// Cópialo a la raíz del repo y súmalo a tu eslint.config.mjs:
//   import limites from './eslint.config.limites.mjs';
//   export default [...tuConfiguracionActual, ...limites];
// Pasos completos (baseline con eslint-suppressions.json): LEEME.md, en esta misma carpeta.
// Requiere ESLint 9.24.0 o superior (bulk suppressions) y eslint-plugin-sonarjs con soporte de flat config.

import sonarjs from 'eslint-plugin-sonarjs';

const SIN_BLANCOS_NI_COMENTARIOS = { skipBlankLines: true, skipComments: true };

// Criterio 1: los nombres ambiguos que el gate rechaza (la misma lista que usa hooks/emitir-veredicto.js).
const NOMBRES_AMBIGUOS = ['x', 'temp', 'tmp', 'foo', 'bar', 'baz', 'aux', 'asdf', 'data1', 'data2', 'data3'];

export default [
  {
    ignores: ['**/node_modules/**', '**/dist/**', '**/build/**', '**/coverage/**', '**/.next/**', '**/*.d.ts'],
  },
  {
    files: ['**/*.{js,jsx,ts,tsx,mjs,cjs}'],
    plugins: { sonarjs },
    rules: {
      'max-lines': ['error', { max: 300, ...SIN_BLANCOS_NI_COMENTARIOS }],
      'max-lines-per-function': ['error', { max: 50, ...SIN_BLANCOS_NI_COMENTARIOS }],
      'sonarjs/cognitive-complexity': ['error', 15],
      'id-denylist': ['error', ...NOMBRES_AMBIGUOS],
      'no-console': 'error',
      'no-debugger': 'error',
      'no-unreachable': 'error',
    },
  },
];
