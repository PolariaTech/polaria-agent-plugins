# Límites de tamaño y complejidad (criterio 9 del gate) y reglas de nombres y debug (criterios 1 y 4)

Esta carpeta trae la configuración de ESLint que mide el criterio 9 y, desde el gate v1.5, las reglas de ESLint de los criterios 1 y 4. Se copia a cada repo de código de Polaria (web y api). Los repos de flujos n8n quedan fuera.

| Límite | Valor | Regla |
|---|---|---|
| Líneas por archivo | 300, sin contar líneas en blanco ni comentarios | `max-lines` |
| Líneas por función | 50, sin contar líneas en blanco ni comentarios | `max-lines-per-function` |
| Complejidad cognitiva por función | 15 | `sonarjs/cognitive-complexity` (S3776) |

| Nombres ambiguos (criterio 1) | lista fija: `x`, `temp`, `tmp`, `foo`, `bar`, `baz`, `aux`, `asdf`, `data1` a `data3` | `id-denylist` |
| Código de debug (criterio 4) | ni `console` ni `debugger` ni código inalcanzable | `no-console`, `no-debugger`, `no-unreachable` |

El criterio 5 (convenciones) lo decide Prettier cuando el repo lo configura (`.prettierrc*`, `prettier.config.*` o la clave `prettier` de `package.json`): el gate corre `prettier --check` sobre los archivos del diff. Sin Prettier ni reglas de convenciones de ESLint, el criterio 5 sale `N/A`.

El gate decide los criterios 1, 3 y 4 sobre las líneas nuevas del diff con patrones propios, así que no depende de que el repo tenga estas reglas. Las reglas de ESLint de esta plantilla sirven para que el dev las vea en el editor mientras escribe; lo que las reglas ya tenían congelado en `eslint-suppressions.json` no se reporta.

El código que ya incumple estos límites no bloquea el gate: se congela en `eslint-suppressions.json` y solo puede quedar igual o mejorar. Lo nuevo sí bloquea.

## Poner el baseline en un repo (lo hace el dev, una sola vez)

El gate es de solo lectura: nunca genera el baseline. Lo genera el dev en una rama propia.

1. Confirma que ESLint es 9.24.0 o superior: `npx eslint --version`. Si es menor, súbelo antes de seguir.
2. Instala el plugin: `npm install --save-dev eslint-plugin-sonarjs`.
3. Copia `eslint.config.limites.mjs` a la raíz del repo y súmalo a `eslint.config.mjs` como indica el comentario del archivo.
4. Genera el baseline: `npx eslint --suppress-all`. Crea `eslint-suppressions.json` en la raíz con los incumplimientos que existen hoy.
5. Revisa `eslint-suppressions.json`: debe listar solo archivos y funciones que ya existían. Commitéalo junto con el cambio de configuración.
6. No corras `prettier --write` sobre archivos enteros para preparar el baseline. En el api mezclan CRLF y LF y el commit termina tocando archivos que nada tienen que ver.

## Cómo lo usa el gate

- `hooks/medir-tamano.js` compara contra la rama principal los archivos del diff y entrega el resultado de las 300 líneas:
  - Archivo nuevo, o que cruza las 300 líneas: `FAIL`.
  - Archivo heredado ya excedido que crece: `FAIL`. Si pasa de 1.000 líneas, el aviso lo dice, y no tiene excepción.
  - Archivo heredado ya excedido que no crece: advertencia que no bloquea.
  - `eslint-suppressions.json` que suma incumplimientos respecto de la rama principal: `FAIL`.
  - `eslint-suppressions.json` que no es un JSON válido: `FAIL`.
  - `eslint-suppressions.json` que no existía en la rama principal (el baseline inicial del repo): advertencia, porque no hay con qué comparar. La primera vez que un repo adopta el criterio, alguien debe revisar a mano que el baseline liste solo código que ya existía.
- `hooks/emitir-veredicto.js` corre `npx eslint --max-warnings 0 --format json <archivos del diff>` para las líneas por función y la complejidad y manda cada mensaje a su criterio según la regla. Lo congelado en `eslint-suppressions.json` no se reporta; una función nueva que pasa de 50 líneas o de 15 de complejidad, sí.

## Qué hacer cuando el gate rechaza

Parte el archivo o la función. No agregues el incumplimiento a `eslint-suppressions.json`: el gate lo rechaza porque ese archivo solo puede encogerse. Para limpiar lo que ya se arregló: `npx eslint --prune-suppressions`.

## Límite conocido

ESLint cuenta incumplimientos por archivo y regla, no por tamaño. Si una función heredada que ya pasaba de 50 líneas crece, el conteo sigue igual y ESLint no la marca. Para archivos, `medir-tamano.js` cubre ese hueco. Para funciones no hay cobertura todavía.

## Fuentes

[ESLint bulk suppressions](https://eslint.org/docs/latest/use/suppressions), [max-lines](https://eslint.org/docs/latest/rules/max-lines), [max-lines-per-function](https://eslint.org/docs/latest/rules/max-lines-per-function), SonarJS S3776 (complejidad cognitiva, umbral 15) y S104 (archivos de más de 1.000 líneas). Los números son valores por defecto de esas herramientas, no verdades científicas: el criterio se justifica por mantenibilidad (revisión, conflictos, pruebas), no por tasa de bugs.
