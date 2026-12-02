# GATE DE CALIDAD TÉCNICA PRE-MERGE

*Polaria | Técnico*

| Versión | Creado por | Aprobado por | Fecha |
|---|---|---|---|
| v1.5 | Responsable Metodología | Pendiente | Pendiente |

> **ESTADO DEL DOCUMENTO:** v1.5 en revisión (02/12/2026). Reemplaza a la v1.4, que nunca se aprobó, e incluye todo lo de ella. La v1.3 aprobada el 26/10/2026 sigue siendo la vigente hasta que esta versión se apruebe. Los valores de la subsección «Decisiones provisionales» de la sección 6 son una propuesta del asistente que el Responsable Metodología todavía no aprueba (POL-494).

*(antes "Revisión de Pares" — renombrado el 22/09/2026 porque el revisor real es una IA actuando como "segundo par", no un dev humano)*

## Glosario

| Término | Significado |
|---|---|
| Diff | La lista exacta de líneas que cambiaron entre la rama del dev y la rama principal (`+` agregadas, `-` quitadas). Es lo único que se revisa. |
| Commit / push / PR | Commit: guardar el cambio en la máquina del dev. Push: subirlo a GitHub. PR (Pull Request): pedir que se mezcle con la rama principal. |
| Veredicto | Resultado de la revisión: `APROBADO`, `RECHAZADO` o `RECHAZADO_JUSTIFICADO` (rechazado, pero el dev justificó por escrito cada falla como falso positivo). |
| CI / staging | CI: servidor que corre las pruebas automáticamente al subir código (ej. GitHub Actions). Staging: entorno de pruebas que imita producción. Su "salida" es el resultado impreso de las pruebas (ej. "42 pasaron, 0 fallaron"). |
| Build | El comando que prepara el código para publicarlo (ej. `npm run build`). Además de empaquetar, revisa los tipos de TypeScript: un error de tipos que no aparece al desarrollar ni al correr las pruebas hace fallar el build. |
| Despliegue / preview | Despliegue: publicar el código en la plataforma donde corre (hoy Vercel). Preview: el despliegue de prueba que la plataforma crea sola por cada `push` a una rama. |
| Código propio / sin código propio | Un cambio es **sin código propio** cuando todos los archivos del diff son documentación (`.md`) o código de terceros generado por spec-kit (carpeta `.specify/` y los `.md` de `specs/`). `.claude/` y `.cursor/` no cuentan como código de terceros, porque pueden traer hooks. Cualquier otro archivo (aunque esté borrado o renombrado) lo hace **con código propio**. Lo decide el script `clasificar-diff.js`, no la IA. |
| Solo documentación | Un `push` es **solo documentación** cuando todos los archivos que cambia, en todos los commits que se publican, son documentos que ninguna máquina ni IA ejecuta o lee como instrucción: archivos `.md` en cualquier carpeta; `README`, `CHANGELOG` y `LICENSE`; y dentro de `docs/` también `.mdx`, `.txt`, `.rst` e imágenes o PDF. **No** cuentan: lo que está en `.claude/`, `.cursor/`, `agents/`, `skills/`, `hooks/`, `commands/`, `rules/` o `prompts/`; `CLAUDE.md`, `AGENTS.md`, `GEMINI.md` y `SKILL.md`; los `.mdx` fuera de `docs/`; y cualquier código, configuración o manifiesto (`package.json`, `.env`, `.yml`). Lo decide el script `es-documentacion.js` desde el hook, no la IA ni el dev. Es más estricto que «sin código propio» (que acepta cualquier `.md`): un cambio de instrucciones de IA es sin código propio, pero sí pasa por el gate. |
| Ronda / revisión acotada | Ronda: cada vez que el gate revisa un commit de la misma rama. La primera ronda evalúa los 12 criterios sobre el diff completo. Una ronda posterior a un `RECHAZADO` es **acotada**: los criterios que decide el código se reevalúan siempre completos sobre el diff entero (cuesta lo mismo y siempre da el mismo resultado), y los criterios de IA (2 y 7) se reevalúan solo si fallaron antes o si lo que cambió desde el último commit revisado los activa; si no, quedan `[HEREDADO]` (pasó en la ronda anterior). Lo decide el script `ronda-previa.js`, no la IA. |
| Trinquete (archivos y funciones excedidos) | Regla del criterio 9: el código que ya superaba los límites antes del cambio puede quedar igual o mejorar, pero no crecer. Lo nuevo o modificado sí debe cumplirlos. Lo que ya existía se congela en `eslint-suppressions.json` (bulk suppressions de ESLint) y ese archivo solo puede encogerse. |
| Advertencia no bloqueante | Línea del reporte que lista un archivo heredado de más de 300 líneas que está en el diff y no creció. Informa, no cambia el veredicto. |
| Quién decide | Para cada criterio, si su veredicto lo emite **código** (un script o comando, siempre da el mismo resultado con la misma entrada) o la **IA** (el subagente revisor, solo donde no existe una regla verificable). Está en la sección 6. |
| No evaluado | Estado de un criterio de IA que el diff activó y que no se pudo evaluar porque la IA no estaba disponible. Nunca cuenta como `PASS`: el veredicto no puede ser `APROBADO`. |
| Skill / subagente / hook / MCP | Piezas del plugin, explicadas en la sección 3. |

## 1. Contexto

Aplica cada vez que un dev termina un cambio de código (Bug, Feature o Improvement), **antes de hacer `push`**. Existe porque la validación de "Done" (Metodología de Trabajo v1.2, sección 7) confirma que el comportamiento funciona, pero no revisa la calidad técnica del código: nombres, manejo de errores, credenciales, código de debug, pruebas ni que el build de despliegue compile. También es el gate por el que pasa la corrección de todo hallazgo del Protocolo de Auditoría Técnica, que detecta y revalida pero no corrige.

## 2. Objetivo

Que ningún cambio llegue a GitHub sin haber verificado su calidad técnica y ejecutado sus pruebas: con código determinista donde se puede escribir una regla, y con un revisor de IA independiente solo donde no, sin depender de que otro dev esté disponible en un equipo de 3.

## 3. Cómo funciona (Pasos)

Todo lo ejecuta el plugin `gate-calidad-tecnica`, instalado en cada repo de código desde el marketplace `PolariaTech/polaria-agent-plugins` (Claude Code y Cursor). Tiene estas piezas:

| Pieza | Qué hace |
|---|---|
| Skill `gate-calidad-tecnica-pre-merge-polaria` | Coordina todo el flujo. No revisa el código. |
| Script `emitir-veredicto.js` | Emite el veredicto de los criterios que decide el código (1, 3, 4, 5, 6, 8, 9, 10, 11 y 12) sin llamar a ninguna IA. Corre a la vez las pruebas, ESLint y Prettier y después el build, y suma `npm audit` y el conteo de tickets. |
| Subagente `revisor-tecnico-pre-merge` | Evalúa solo los criterios 2 y 7, y solo si el diff los activa, en un contexto aislado: no ve la conversación en la que se escribió el código. Solo lee. |
| Hook de `git push` | Bloquea el `push` que ejecuta la IA si ese commit no tiene veredicto. Si el hook falla, también bloquea en vez de dejar pasar. Requiere Node.js en la máquina del dev. |
| Hook `pre-push` de git | Lo instala el plugin en el repo al abrir cada sesión. Bloquea el `push` sin veredicto venga de donde venga: la IA, la terminal o el panel de Git del editor. |
| MCP de Linear y GitHub | Lee el tipo de issue y publica el reporte, siempre con confirmación del dev. |
| MCP de Vercel (temporal) | Lo trae el plugin. Lee qué comando de build y qué versión de Node usa Vercel en el repo, y el estado del preview antes del merge. Cada dev inicia sesión en Vercel la primera vez que lo usa. |

**Paso 0 — Arranque.** El dev dice algo como *"terminé, revísalo antes de hacer push"* o *"¿puedo subir esto?"*, y la skill se activa sola. Si el dev pide el `push` sin pasar por el gate, el hook lo bloquea y eso activa la skill.

**Paso 1 — Previo.** La skill confirma que hay commits locales contra la rama principal. Si hay cambios sin commit, pide al dev hacer un commit local primero: el veredicto queda atado a ese commit, y si el código cambia después hay que revisarlo de nuevo.

**Paso 2 — Diff y contexto.** La skill obtiene el diff (`git diff <principal>...HEAD`) y el tipo de cambio: lo lee de Linear si la rama o el commit citan `POL-XX`, o se lo pregunta al dev. Si el tipo es Bug, se exige test de regresión. Si el repo se despliega en Vercel, la skill averigua el comando de build y la versión de Node exactos que usa Vercel en ese repo (Vercel — temporal, ver la nota de la sección 6). El script `emitir-veredicto.js` corre `clasificar-diff.js` para saber si el cambio tiene código propio, `medir-tamano.js` para medir el tamaño de los archivos del diff contra la rama principal (criterio 9), y `ronda-previa.js` para saber si es la primera ronda de la rama (revisión completa) o una ronda posterior a un rechazo (revisión acotada, ver el Paso 3). Si el diff está vacío, responde `ERROR: No se detectó un diff de código válido para auditar en Polaria.` y se detiene; un diff de solo documentación no está vacío y sigue el flujo.

**Paso 3 — Veredicto por código y revisión aislada de los criterios de IA.** La skill corre `emitir-veredicto.js`, que decide con reglas, sin IA, los criterios 1, 3, 4, 5, 6, 8, 9, 10, 11 y 12 (tabla «quién decide» de la sección 6), corre las pruebas, ESLint, Prettier y el build, y entrega la tabla del veredicto en el mismo formato de siempre. Si el diff activa el criterio 2 (agrega una llamada que puede fallar) o el 7 (toca un formulario o su schema), la skill despacha al subagente solo para esos criterios, con el diff y el contexto, y combina su respuesta con la tabla del script; si no activa ninguno, no se invoca a la IA y esos criterios salen `N/A`. En una ronda acotada recibe solo el delta, evalúa por completo el criterio de IA que falló antes y marca el otro `[HEREDADO]`, con la línea «Revisión acotada: criterios X heredados de la ronda anterior (<sha>)». Si la IA no está disponible, el criterio de IA activo sale `[NO EVALUADO]` y el veredicto no puede ser `APROBADO` (sección 5). El reporte trae los criterios, el Veredicto Final, las advertencias no bloqueantes si hay y, debajo, cómo corregir cada `FAIL` (archivo, línea y qué cambiar). La skill lo muestra al dev en el chat sin cambios. El gate solo sugiere: el dev decide y aplica la corrección (ver la regla de solo lectura en la sección 4).

**Paso 4 — Veredicto.** La skill lo registra con un solo comando, que escribe una marca dentro de `.git/` (nunca se sube al repo ni se ve en el proyecto) con el veredicto, el reporte y los criterios en `FAIL`: es lo que usa la ronda siguiente. El script del Paso 3 también guarda dentro de `.git/` los datos de su corrida, para no repetir pruebas y build cuando la IA responde. El gate no crea ningún otro archivo: el reporte vive en el chat y después en el PR/Linear (en una ronda acotada, junto al de la ronda anterior).

| Veredicto | Qué pasa |
|---|---|
| `APROBADO` | El dev puede hacer `push`. |
| `RECHAZADO` | El dev corrige, hace un commit nuevo y vuelve al paso 1; esa ronda es acotada. El `push` queda bloqueado. |
| `RECHAZADO_JUSTIFICADO` | El dev justificó por escrito cada `FAIL` como falso positivo. Puede hacer `push`, y la justificación va junto al reporte en el PR/Linear. |

**Paso 5 — Push.** El dev pide el `push` después de ver el reporte; la IA no lo hace por su cuenta, aunque se lo hayan pedido antes del gate. Al ejecutar `git push`, los hooks revisan el veredicto del commit: si es `APROBADO` o `RECHAZADO_JUSTIFICADO`, dejan pasar; si no existe o es de un commit anterior, bloquean. Excepciones: el `push` cuyos archivos cambiados son todos documentación (ver «Solo documentación» en el Glosario) y el que solo publica el `CLAIM.md` del reclamo del ticket pasan sin veredicto.

**Paso 6 — PR y evidencia.** La skill ofrece abrir el PR y publicar el reporte completo como primer comentario del PR y/o en el issue de Linear. Siempre pide confirmación antes.

**Paso 7 — Merge.** Con el reporte publicado, el dev mergea. Si el repo se despliega en Vercel, antes del merge la skill revisa el preview de ese commit con el MCP de Vercel (sin MCP, le pide al dev revisarlo en Vercel): si quedó en error, trae el log y no da vía libre al merge hasta que se corrija (Vercel — temporal).

```mermaid
flowchart TD
    A["Dev termina → commit local"] --> B["Skill: diff + tipo de issue (Linear)"]
    B --> C["Script determinista:<br/>10 criterios de código + pruebas, build, ESLint, audit y tickets"]
    C --> C2["Subagente aislado, solo si el diff<br/>activa el criterio 2 o el 7"]
    C2 --> D{"Veredicto"}
    D -- RECHAZADO --> E{"¿Corrige o justifica<br/>cada FAIL?"}
    E -- "Corrige (commit nuevo,<br/>ronda acotada)" --> B
    E -- "Justifica por escrito" --> F
    D -- APROBADO --> F["Marca en .git/polaria-gate/&lt;commit&gt;.md"]
    F --> G["git push → el hook verifica la marca → pasa"]
    G --> H["PR + reporte como 1er comentario<br/>(con confirmación)"]
    H --> I["Merge"]
```

## 4. Reglas

| Regla | Por qué existe |
|---|---|
| Todo cambio con código pasa por este gate antes del `push`, sin excepción — incluidos los issues Urgent. Las únicas excepciones son las dos filas de esta tabla sobre el `push` de solo documentación y el del `CLAIM.md` | El SLA de Urgent es 24 horas y la revisión toma minutos. Eximir justo al código hecho bajo más presión lo dejaría sin ningún control técnico. |
| Un cambio sin código propio que no es «solo documentación» (por ejemplo, código de terceros de spec-kit o instrucciones de IA) sí pasa por el gate y siempre recibe una marca: los criterios 6 y 9 quedan en `N/A` y se revisan los otros 10. Un diff que mezcla documentación y código propio se revisa con los 12 criterios | Sin esta regla, el primer push de cada proyecto nuevo (solo documentación y spec-kit) quedaba bloqueado sin forma de obtener veredicto, o se esquivaba el gate. Que lo clasifique un script evita que la IA o el dev declaren «solo documentación» un cambio con código. |
| Todo el gate es solo lectura: desde que arranca hasta que entrega el reporte, la IA no edita ningún archivo (código, tests, schemas, docs) ni hace `commit`, `amend` u otro cambio en git, en ningún repo. Nunca ajusta un schema para que el criterio 7 pase. Las correcciones las pide el dev en un mensaje aparte, y después el gate empieza otra vez. La skill compara `HEAD` y `git status` al inicio y al final, y si algo cambió no registra el veredicto | Un gate que corrige lo que revisa deja de ser un segundo par: el dev pierde el control de su código, y bajar la exigencia del schema hace que un formulario incompleto pase como `APROBADO`. Pasó en una ejecución real: el agente editó modales, cambió un campo del schema de obligatorio a opcional e hizo commit sin que el dev lo pidiera |
| Código nuevo o modificado debe cumplir los límites de tamaño (300 líneas por archivo, 50 por función, complejidad cognitiva 15). El código heredado que ya los incumple no es `FAIL` mientras no empeore, pero sí aparece como advertencia no bloqueante si está en el diff. Un archivo heredado que crece es `FAIL`, y sin excepción si pasa de 1.000 líneas. El `eslint-suppressions.json` solo puede encogerse | Hoy el gate no mide el tamaño del código: `OrdenVentaCreateModal.tsx` llegó a 6.426 líneas, con una sola función de unas 5.700, sin que nada lo marcara. Cada REQ que toca un archivo así es difícil de revisar y de probar, y choca con otros tickets en paralelo. Bloquear solo lo nuevo evita frenar todo el trabajo por una deuda que ya existía. Los números son valores por defecto de ESLint y SonarJS, no verdades científicas: el criterio se justifica por mantenibilidad, no por tasa de bugs. |
| Los archivos que el cambio toca deben quedar sin errores de lint, y el cambio no puede empeorar `npm audit` ni citar más de 3 tickets. Si un archivo que se va a editar ya trae errores de lint, o el diff toca un paquete con una vulnerabilidad existente, se corrigen en el mismo cambio | La deuda de lint (unos 340 errores en `main` del backend, POL-340) y de dependencias (14 vulnerabilidades, POL-434) no se paga con un PR enorme sino de a poco, aprovechando cada archivo que ya se toca. Tomar muchos tickets de funcionalidades distintas a la vez le da demasiado alcance a la IA: corregir un lote reintrodujo fallas ya corregidas. |
| Desde la segunda ronda de una rama, los criterios de código se reevalúan completos y los de IA (2 y 7) solo si fallaron antes o si lo que cambió los activa. El resto queda `[HEREDADO]` y el reporte lo declara | En un PR real, quitar un campo sin uso (unas 5 líneas) obligó a revisar otra vez 4.000 líneas y 21 archivos, y el costo del revisor se iba en criterios que ya estaban en `PASS`. Heredar solo lo ya revisado y seguir revisando lo nuevo evita que una infracción nueva pase escondida detrás de un `PASS` viejo. |
| El `push` de solo documentación (ver el Glosario) no exige veredicto. Si un solo archivo de los commits que se publican no es documentación, o el hook no puede calcular qué archivos cambian, sí lo exige | El gate revisa código: nombres, errores, secretos, pruebas y build. Un cambio como el changelog no tiene nada de eso que revisar, y bloquearlo solo frena el trabajo y lleva a esquivar el gate. Lo decide el hook mirando los archivos de cada commit, no la IA ni el dev; ante la duda, bloquea. |
| El `push` que solo publica el `CLAIM.md` del reclamo del ticket no exige veredicto. Si el commit mezcla `CLAIM.md` con cualquier otro archivo, sí lo exige | Ese commit no tiene código que revisar, y el reclamo debe publicarse sin demora para que dos devs no toquen lo mismo (skill `trabajo-en-paralelo-polaria`). |
| Los criterios 2 y 7 los evalúa el subagente aislado, nunca la misma sesión de IA que escribió el código; el veredicto de los demás lo emite código | Una IA revisando su propio código comparte los supuestos que produjeron el defecto: eso es auto-revisión, no un segundo par. |
| No se hace `push` con `RECHAZADO` sin corregir o justificar por escrito cada `FAIL` | Publicar una rama que nace rechazada genera ruido al equipo y vuelve inútil la revisión. |
| El reporte completo (no solo el veredicto) queda en el PR o en Linear | Sin el detalle por criterio no hay forma de auditar qué se revisó realmente. |

## 5. Excepciones

| Situación | Qué hacer |
|---|---|
| La IA no está disponible | Los criterios de código se evalúan igual. Si el diff activó el 2 o el 7, ese criterio sale `[NO EVALUADO]` y el veredicto no puede ser `APROBADO`: el dev escala al Responsable, quien decide si otro dev revisa manualmente o se espera. |
| El entorno no soporta subagentes | La skill lanza un agente genérico con las instrucciones del revisor; si tampoco se puede, revisa ella misma y lo declara en el reporte ("Revisión sin aislamiento"). |
| El dev no está de acuerdo con un `FAIL` | Lo justifica por escrito (queda `RECHAZADO_JUSTIFICADO`). Si la duda es real, consulta al Responsable antes de decidir solo. |
| Las pruebas no se pueden correr en la máquina del dev (necesitan servicios o credenciales que no tiene) | El dev pega la salida real de CI o staging. Sin ninguna salida real, el criterio 6 es `FAIL`. |
| El repo ya tiene su propio `pre-push` o usa `core.hooksPath` (por ejemplo, husky) | El plugin no lo pisa y avisa al abrir la sesión. El dev agrega al `pre-push` existente la línea que indica el aviso. Hasta hacerlo, el `push` desde la terminal no se bloquea, y la falta del reporte en el PR lo hace visible. |
| El build de despliegue falla en local solo porque falta una variable de entorno que el dev no tiene | El dev corre el build con las variables del entorno preview (`vercel env run -e preview -- <comando de build>`) o pega la salida real del build del preview. Sin ninguna salida real, el criterio 8 es `FAIL` (Vercel — temporal). |
| No hay reporte previo guardado (la marca es de una versión anterior del plugin, o el historial cambió por un `rebase` o `amend`) | La revisión es completa, igual que en la primera ronda. |
| El dev hace el `push` con `--no-verify` | Salta el `pre-push`. Incumple el protocolo, y la falta del reporte en el PR lo hace visible. |

## 6. Los 12 criterios y quién decide cada uno

La definición completa (rol, formato de salida, ejemplo) de los criterios 2 y 7 vive en el subagente `revisor-tecnico-pre-merge` del plugin; la de los demás, en el script `emitir-veredicto.js`. **Veredicto `APROBADO` solo si ningún criterio queda en `FAIL` ni en `NO EVALUADO`**; un `N/A` o un `[HEREDADO]` nunca cuenta como `FAIL`.

### Quién decide

| # | Criterio | Decide | Regla o comando exacto |
|---|---|---|---|
| 1 | Nomenclatura | Código (parte mecánica) | Una línea nueva que declara (`const`, `let`, `var`) un nombre de la lista fija `x`, `temp`, `tmp`, `foo`, `bar`, `baz`, `aux`, `asdf`, `data1` a `data3` es `FAIL`. Más la regla `id-denylist` de ESLint con esa lista, si el repo usa la plantilla `eslint-limites`. |
| 2 | Manejo de errores | IA | Ver «Criterios 2 y 7: evaluación escrita». Solo se invoca si el diff agrega `await`, `fetch(`, `.query(`, `JSON.parse(`, `axios` o `supabase.`. |
| 3 | Secretos | Código | `buscarSecretos` de `patrones-criterios.js` sobre las líneas nuevas del diff (llaves de AWS, tokens de GitHub, Slack y tipo `sk-`, claves privadas, JWT y asignaciones de texto fijo a nombres que suenan a credencial). El valor nunca sale en el reporte. |
| 4 | Código de debug | Código | `buscarDebug` sobre las líneas nuevas (`console.log/debug/trace`, `debugger`, `print(` en Python, `TODO`/`FIXME` seguido de borrar o quitar) más las reglas de ESLint `no-console`, `no-debugger` y `no-unreachable` si el repo las tiene. |
| 5 | Convenciones Polaria | Código | `npx prettier --check <archivos del diff>` si el repo configura Prettier, más las reglas de convenciones de ESLint del repo. Sin ninguna de las dos, `N/A`. |
| 6 | Pruebas | Código (parte mecánica) | El comando de pruebas del repo termina en verde (`PRUEBAS: OK`); si el diff toca código que se prueba solo, toca también un archivo de prueba; y si el ticket es un Bug, el diff agrega una línea `it(` o `test(` en un archivo de prueba. La cobertura del diff no se mide (ver «Decisiones provisionales»). |
| 7 | Validación de formularios | IA, con prechequeo de código | Ver «Criterios 2 y 7: evaluación escrita». Solo se invoca si el diff toca un archivo de formulario o `schemas/schema_*.md`. |
| 8 | Build de despliegue | Código | El comando de build de la plataforma termina en código 0 y deja sin cambios los archivos versionados (`git status --porcelain` igual antes y después). |
| 9 | Tamaño y complejidad | Código | `medir-tamano.js` (300 líneas por archivo, trinquete, `eslint-suppressions.json`) más `npx eslint --max-warnings 0` con `max-lines-per-function` (50) y `sonarjs/cognitive-complexity` (15). |
| 10 | Lint y dependencias | Código | `npx eslint --max-warnings 0` sobre los archivos del diff, sin contar las reglas que ya cuentan en los criterios 1, 4, 5 y 9, y `npm audit --omit=dev` sin vulnerabilidades altas o críticas nuevas respecto de la rama principal. |
| 11 | Un solo frente | Código | El conteo de `POL-N` y `REQ-N` en el nombre de la rama y sus commits no pasa de 3. |
| 12 | Datos reales de clientes | Código (pendiente de integrar) | El detector de POL-490. Hasta que exista, sale `N/A` y el reporte lo dice. |

### Qué es `FAIL` en cada criterio

| # | Criterio | `FAIL` si… |
|---|---|---|
| 1 | Nomenclatura | Hay variables ambiguas (`x`, `temp`, `data2`). |
| 2 | Manejo de errores | Una llamada a API, query o parsing no tiene manejo de errores explícito. |
| 3 | Secretos | Hay API keys, tokens, contraseñas o credenciales en el código. |
| 4 | Código de debug | Quedan `console.log`, `print`, `TODO borrar` o código muerto. |
| 5 | Convenciones Polaria | El estilo no es consistente con el lenguaje del diff. |
| 6 | Pruebas (`N/A` si el cambio no tiene código propio) | No hay pruebas que cubran el cambio; es un Bug y no trae su test de regresión; no hay salida real de la ejecución; o alguna prueba falla. Mencionar pruebas no basta. Si el cambio no es automatizable, vale una prueba manual documentada con pasos y resultado. |
| 7 | Validación de formularios (`N/A` si el diff no toca un formulario) | Falta algo de lo que exige `PROTOCOLO_DE_VALIDACION_DE_FORMULARIOS_v1.1.md` para las capas que viven en este repo, con la librería que use el repo: el schema completo (`schemas/schema_<formulario>.md` de este repo; si no está, del repo de flujos u otro repo del workspace; o el issue de Linear), los niveles por campo, las pruebas por campo, su ejecución o el checklist de prueba manual en PASS. |
| 8 | Build de despliegue (`N/A` si el repo no se despliega en ninguna plataforma) | El comando de build que usa la plataforma de despliegue, corrido en local, termina con error (si la versión mayor de Node difiere de la de la plataforma, se dice en la evidencia); o deja modificados archivos versionados en git. Que las pruebas del criterio 6 pasen no basta: las pruebas no revisan los tipos y el build sí. |
| 9 | Tamaño y complejidad (`N/A` si el diff no trae código JS/TS propio) | Un archivo nuevo pasa de 300 líneas de código (sin contar blancos ni comentarios); una función nueva pasa de 50 líneas o de complejidad cognitiva 15; un archivo heredado ya excedido crece (sin excepción si pasa de 1.000 líneas); o `eslint-suppressions.json` suma incumplimientos respecto de la rama principal. Un archivo heredado excedido que no crece no es `FAIL`: va como advertencia no bloqueante. Aplica a los repos web y api, no a los de flujos n8n. La configuración de ESLint sale de la plantilla `plantillas/eslint-limites/` del plugin. |
| 10 | Lint y dependencias (`N/A` si no hay configuración de ESLint ni `package-lock.json`) | ESLint (sin `--fix`, con `--max-warnings 0`) falla en alguno de los archivos que toca el diff; lo que falle en archivos que el diff no toca no cuenta. O `npm audit --omit=dev` trae vulnerabilidades altas o críticas que la rama principal no tiene. Las que ya existían salen como advertencia no bloqueante, con una sugerencia de corregirlas si el diff ya toca ese paquete. Lo deciden los scripts `correr-verificaciones.js` y `lint-audit-tickets.js`, no la IA. Cuando se cierren POL-340 y POL-434 se endurece: lint sobre todo el repo y cero vulnerabilidades altas. |
| 11 | Un solo frente (`N/A` si la rama no cita ningún ticket) | La rama cita más de 3 tickets (`POL-N` o `REQ-N`) en su nombre o en sus commits. Un cambio es una funcionalidad o un arreglo a la vez. Lo decide el script, no la IA. |
| 12 | Datos reales de clientes | El diff trae información real de un cliente en el código, las pruebas o los ejemplos. **Pendiente de integrar:** el detector y su regla son de POL-490 y POL-487; hasta entonces sale `N/A`. |

### Criterios 2 y 7: evaluación escrita

- **Criterio 2 (manejo de errores) queda con IA.** Motivo: «explícito» depende de saber si esa llamada puede fallar y qué hace el código cuando falla, y eso no se reduce a una regla verificable sin falsos positivos o sin dejar pasar casos reales. La parte mecánica que sí tiene regla es la promesa que se crea y nadie espera ni captura (`@typescript-eslint/no-floating-promises` de ESLint); queda propuesta, no implementada, a la espera de la aprobación del Responsable Metodología (R4 de POL-494).
- **Criterio 7 (validación de formularios) queda con IA, con un prechequeo de código.** Motivo: que cada capa implemente lo que dice el schema, con el mensaje exacto y el comportamiento de foco, tabulación y modal, exige leer el schema y el código a la vez. La parte mecánica la hace el código: existe `schemas/schema_<formulario>.md`, no quedan textos de plantilla entre corchetes ni datos `PENDIENTE`, y las pruebas pasan (criterio 6).

### Decisiones provisionales (pendientes de aprobación del Responsable Metodología)

Son la propuesta del asistente con la que se implementó POL-494. Cada una se cambia sin tocar la estructura del gate.

| # | Decisión | Valor provisional |
|---|---|---|
| R3 | Umbral de cobertura del diff (criterio 6) | No se mide. Cuando se mida en uno o dos repos reales, empieza como advertencia que no bloquea. |
| R5 | Pérdida de cobertura al pasar a código | Se acepta en el criterio 1 (solo atrapa los nombres de la lista fija) y en el 6 (un test nuevo es una línea `it(` o `test(`, aunque no se compruebe que reproduce el bug). |
| R6 | La capa de IA ¿bloquea o avisa? | Bloquea, solo en los criterios 2 y 7. Con la IA no disponible, el criterio sale `[NO EVALUADO]` y el veredicto no puede ser `APROBADO`. |
| — | Lo que el código ya tenía y las reglas nuevas marcan (criterios 1, 4 y 5) | Se congela en `eslint-suppressions.json` igual que el criterio 9; los criterios 1, 3 y 4 se deciden además sobre las líneas nuevas del diff, que no dependen del baseline. |
| R9 | Meta de reducción del tiempo de la ronda | **Pendiente:** la fija el Responsable Metodología. Línea base: hasta 15 minutos en el uso diario. |

> **Nota temporal — Vercel:** hoy los proyectos web de Polaria se despliegan en Vercel, y esa plataforma será reemplazada por AWS. Todo lo marcado "Vercel — temporal" en este documento (cómo se obtienen el comando de build y la versión de Node, el MCP de Vercel, la revisión del preview antes del merge y la excepción de variables de entorno) se reemplaza por su equivalente en AWS cuando ocurra la migración. El criterio 8 como tal no cambia: el build que corre la plataforma tiene que compilar en local antes del `push`.

## 7. Dependencias

- **Protocolo de Auditoría Técnica v1.2:** la auditoría no corrige; cada corrección de un hallazgo pasa por este gate, y después la auditoría la revalida.
- **Protocolo de Versionamiento (sección 3.1):** el criterio 6 revisa un cambio a la vez; no reemplaza el mínimo de pruebas por versión (Major/Minor/Patch) que ese protocolo exige al consolidar la versión.
- **Validación de "Done" (Metodología de Trabajo v1.2, sección 7):** sigue siendo necesaria; este gate cubre la calidad técnica, Done cubre el comportamiento funcional.

## 8. Rollback

Si un cambio ya mergeado tiene un problema, se revierte y se genera una versión PATCH nueva, como exige el Protocolo de Versionamiento ("una versión desplegada no se modifica").

## 9. Métricas de éxito

| Métrica | Meta |
|---|---|
| PRs mergeados con el reporte completo en el PR o en Linear | 100% |
| PRs mergeados con `RECHAZADO` sin justificación | 0 |
| Bugs que reaparecen después de corregidos | 0 |
| Duración de una ronda completa | Menor o igual a 15 minutos (línea base). Meta de reducción: **Pendiente**, la fija el Responsable Metodología. |
| Criterios decididos por código | 10 de 12 |
