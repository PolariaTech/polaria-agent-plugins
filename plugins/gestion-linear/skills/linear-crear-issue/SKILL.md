---
name: linear-crear-issue
description: "Crea issues en Linear con estructura 5W2H, descripción y justificación detalladas y sin estimación (la coloca quien tome el ticket) para cualquier proyecto de un equipo — trae los IDs (team, labels, estados) del equipo POLARIA como ejemplo/default en su sección \"Configuración rápida\", fáciles de reemplazar para adaptarla a otro equipo o workspace de Linear. Pregunta en qué proyecto trabajar y a quién asignar (en vez de asumir siempre el mismo proyecto activo y su lead) — todo lo demás (estructura 5W2H con sección de Especificación técnica verificable, preview antes de crear) funciona igual. Actívala cuando el usuario diga frases como \"crea un issue\", \"registra un requerimiento\", \"abre un ticket\", \"crea un bug\", \"reporta un problema en Linear\", \"agrega un feature\", o cualquier variación que implique crear un issue en Linear. Actívala también para agregar la Especificación técnica a un issue que ya existe, solo cuando el usuario lo pide explícitamente: \"agrega la sección de specs a POL-X\", \"agrégale la especificación técnica a POL-X\", \"ponle criterios de aceptación a POL-X\"."
compatibility: "Requiere MCP de Linear conectado. Los nombres de herramienta varían por cliente — ver tabla de mapeo abajo."
---

# Skill: Crear Issue en Linear (genérica, adaptable a cualquier equipo)

## ⚙️ Configuración rápida — adaptar antes de usar en otro equipo/workspace

Todos los IDs de este documento son los del equipo **POLARIA** (Polaria Tech) — sirven como ejemplo real y como default si no se indica otro equipo. Para usar esta skill en otro equipo de Linear, resuelve estos mismos valores una vez (`list_teams` → `list_issue_statuses` → `list_issue_labels`) y reemplázalos aquí:

| Parámetro | Valor actual (equipo POLARIA) | Cómo resolverlo en otro equipo |
|---|---|---|
| Team ID | `a1ba209a-21ce-4ec1-88d4-1392b5771391` | `list_teams` |
| State ID "Backlog" | `d8b93b51-7dd9-41f3-92fb-d1234e035de2` | `list_issue_statuses` del team |
| Label "Bug" | `79a7a86a-a45b-4bf1-8b8f-2c99312d264d` | `list_issue_labels` del team |
| Label "Feature" | `20fb54a3-9df5-4125-8181-ad98d4019617` | ídem |
| Label "Improvement" | `14273071-4ba6-42bc-abb6-23f8483c0977` | ídem |
| Label "Question" | `8727bf1d-6aa8-4b62-9fdc-756fbf9205a5` | ídem |
| Label "personalization" | `ea5b1bff-0e2b-4879-9575-9d149eea9b9a` | ídem |
| Prefijo de identificador | `POL-` | Depende del "key" del team en Linear |

Una vez cacheados en la sección "Configuración de Linear" de `<NOMBRE>_DOC.md` (ver `doc-updater`), estos valores no se vuelven a resolver a mano cada sesión.

## Propósito

Crear issues en Linear con estructura 5W2H completa, extrayendo el contexto disponible del proyecto sobre el que se está trabajando. El usuario no describe el problema desde cero — tú tienes el contexto. Solo confirma antes de crear. Los issues se crean sin estimación: la coloca quien empiece a trabajar en el ticket.

A diferencia de la versión original (atada siempre a "Mateo Support"), esta skill **pregunta el proyecto destino** si no es evidente por el contexto de la conversación — nunca lo asume salvo que haya un único proyecto obvio en el repo/sesión actual.

---

## Primer uso en esta sesión

1. **Identidad del operador:** `get_user({query: "me"})` — nunca se pregunta con una lista ni se cachea; el MCP ya sabe quién sos por tu propia conexión. Si esta llamada falla, es un problema de autenticación del MCP (hay que reconectar Linear), no de membresía del equipo.
2. **Team + mapa de estados:** revisar si `<NOMBRE>_DOC.md` ya tiene la sección "Configuración de Linear" (Team ID + mapa nombre→ID de estados). Si existe, usarla directamente. Si no existe, resolver una vez — `list_teams` (mostrar lista si hay más de uno) → `list_issue_statuses` de ese team — y guardarlo ahí (crear el DOC primero si no existe, ver `doc-updater` MODO INIT).
3. **Project:** nunca se cachea — se resuelve cada vez que hace falta, no solo al principio de la sesión. `list_projects` filtrado por el Team y por `status.type: started` (activos únicamente, nunca `completed`/`canceled`):
   - Si queda exactamente un proyecto → úsalo directo, confirmando en una línea (p. ej. "Usando el proyecto activo: X — ¿correcto?").
   - Si quedan varios → muestra la lista acotada para que el miembro seleccione cuál corresponde a este issue.
   - Si no queda ninguno → detente y pregunta — no asumas ni inventes un proyecto.

   Este filtro depende de que el equipo cierre formalmente cada proyecto terminado a tiempo (skill "Cerrar Proyecto en Linear", Regla 1 del Protocolo de Ciclo de Vida en Linear) — si esa disciplina se rompe, un proyecto ya terminado pero sin cerrar aparecería como "activo" aquí.
4. **Repo del proyecto:** con el proyecto ya elegido, `get_project` y lee la primera línea de su `description`. Si empieza con `Repo:` seguido de un repo entre backticks (p. ej. ``Repo: `PolariaTech/polaria-wms-api` ``), ese es el repo de todos los issues del proyecto: úsalo en el preview (campo `Repo`) y en las rutas de la Especificación técnica.
   - Si la descripción no tiene esa línea (proyectos que no están ligados a un solo repo, como una épica), pon `Repo: no aplica` en el preview y no preguntes.
   - Si `get_project` falla o no devuelve la descripción, detente y avisa al usuario. Nunca uses `Repo: no aplica` como respaldo de un error.
   - Si el cambio que describe el usuario toca más de un repo (p. ej. un endpoint nuevo y la pantalla que lo usa), no lo metas en un solo issue: propón crear un issue por repo, cada uno en el proyecto de su repo, y vincúlalos con una relación `related` o `blocks` después de crearlos. Espera la decisión del usuario antes de seguir.

## Protocolo de ejecución

### Paso 1 — Configuración previa: asignado

El proyecto destino ya se resolvió en "Primer uso en esta sesión" (punto 3) — no se vuelve a preguntar aquí.

**¿A quién se asigna?** — por defecto, el lead del proyecto destino (resuelto vía `get_project`, nunca hardcodeado). Si el usuario indica explícitamente otra persona, usa esa. Si el proyecto no tiene lead, dilo explícitamente y deja el issue sin asignar — nunca asignes a alguien al azar.

No sigas al Paso 2 sin resolver esto.

---

### Paso 2 — Extraer contexto y construir el issue

Extrae el contexto del tema mencionado por el usuario, según el entorno:

- **En Claude Code (repo local):** busca en la documentación del proyecto (`Grep`/`Read`) — el archivo de documentación técnica, el changelog (clave para estimar por similitud), y el estado operativo del proyecto, si existen. Si el proyecto no tiene ninguna documentación local todavía, dilo y estima con lo que el usuario indique en la conversación, marcando confianza baja.
- **En Claude.ai (proyecto):** usa `project_knowledge_search("tema mencionado por el usuario")`.

Con el contexto recuperado, construye internamente:

- **Título:** Verbo + objeto + contexto. Máx 80 caracteres.
- **Tipo:** Bug / Feature / Improvement — inferido del contexto. Un issue lleva un único label de Tipo, salvo que resolverlo genuinamente requiera trabajo de otro tipo (p. ej. un Bug cuya solución real exige una Feature) — en ese caso, ambos labels, y dilo explícitamente en el preview.
- **Prioridad:** Urgent / High / Medium / Low — inferida del contexto, usando el árbol de decisión de Metodología de Trabajo v1.2 si está disponible.
- **Descripción 5W2H:** ver estructura obligatoria abajo.
- **Especificación técnica:** DEBES abrir `references/especificacion-tecnica.md` y aplicarlo tal cual — decide la versión (completa / mínima / no aplica), llena la plantilla con sus reglas y pasa su validación antes del preview.
- **Descripción y Justificación:** DEBES abrir `references/redaccion-descripcion.md`, redactarlas con sus reglas y pasar su lista de comprobación (sección 3) antes del preview.

No preguntes nada de esto todavía. Construye primero.

---

### Paso 3 — Mostrar preview y pedir confirmación

```
📋 ISSUE A REGISTRAR

Título:     [título]
Tipo:       [Bug / Feature / Improvement (+ segundo tipo si aplica la excepción)]
Prioridad:  [Urgent / High / Medium / Low]
Proyecto:   [proyecto confirmado en el Paso 1]
Repo:       [repo leído de la descripción del proyecto, o "no aplica"]
Estado:     Backlog
Asignado a: [persona confirmada en el Paso 1]
Especificación: [completa / mínima / no aplica (Question)] — [motivo en una línea]

─────────────────────────────────────
DESCRIPCIÓN (Markdown — así queda en el campo description de Linear)

> **Stakeholder:** [nombre] (reporta) · **Prioridad:** [label]

## 📋 Descripción (What)

**Qué pasa hoy:** [situación actual con casos reales: identificadores, rutas y textos exactos]

**Por qué pasa:** [causa; di si está verificada o es una hipótesis]

**Qué debe pasar:** [resultado esperado, observable]

**Dónde aplica:** [repo, módulo o pantalla, y qué queda fuera]

## 💡 Justificación de Negocio (Why)

- [consecuencia concreta para la operación: quién, qué pasa y cuándo]
- [si hay datos: cifra con su periodo, su fuente y lo que no demuestra; si no, *Pendiente: qué dato falta*]

## 🎯 Caso de Uso

- **Actor Principal:** [quién]
- **Ubicación:** [módulo o contexto]
- **Frecuencia:** [cuándo ocurre / desde cuándo]

## 🔧 Flujo Principal (How)

1. [paso]
2. [paso]
...

## ⚠️ Flujos Alternativos / Reglas de Negocio

[Consideraciones técnicas relevantes]

## 🚧 Restricciones

[Limitaciones de tiempo, dependencias, o "Ninguna"]

## 📐 Especificación técnica

[Plantilla completa o mínima de references/especificacion-tecnica.md, ya validada — se omite solo en Question]

[Información faltante: solo si aplica — incluye cada _Pendiente_ de la Descripción, de la Justificación y de la Especificación técnica]
─────────────────────────────────────

¿Confirmas? (sí / ajusta X cosa)
```

**Nunca crear el issue sin confirmación explícita.** El bloque bajo "DESCRIPCIÓN" es literal — se envía tal cual al parámetro `description`, con markdown real, no texto plano con etiquetas.

---

### Paso 4 — Crear el issue en Linear

Con confirmación recibida, crea el issue con los parámetros correctos, incluyendo `assignee` según lo resuelto en el Paso 1 (omitir si no hay lead — nunca usar "me" como comodín).

El issue se crea **sin estimación**: ni la sección `## ⏱️ Estimación` en la descripción ni el campo nativo `estimate`. La estimación la coloca quien empiece a trabajar en el ticket.

**Mapeo de labels de tipo:** UUIDs en la tabla de "Configuración rápida" al inicio de este documento (`personalization` es una categoría ortogonal al Tipo — marca trabajo planeado fuera de los proyectos principales, se combina libremente con cualquier label de Tipo, nunca cuenta como segundo Tipo; `Question` queda fuera de alcance del flujo estándar hasta que se defina).

**Mapeo de prioridades:** Urgent=1, High=2, Medium=3, Low=4 (estándar de Linear, no varía por equipo).

**ID de equipo y State ID de "Backlog":** ver tabla de "Configuración rápida" al inicio de este documento.

Después de crear, confirmar con:
```
✅ Issue creado: [IDENTIFIER] — [título]
🔗 [url del issue]
👤 Asignado a: [nombre] (o "Sin asignar — el proyecto no tiene lead")
```

---

## Agregar la Especificación técnica a un issue existente

**Cuándo:** SOLO cuando el usuario lo pide explícitamente sobre un issue concreto ("agrega la sección de specs a POL-X", "agrégale la especificación técnica a POL-X", "ponle criterios de aceptación a POL-X"). Los issues creados antes de esta versión NUNCA se migran por iniciativa propia, ni en lote.

1. `get_issue` sobre POL-X: descripción completa y comentarios.
2. Si la descripción ya tiene `## 📐 Especificación técnica`, dilo y pregunta si quiere reemplazarla — no la dupliques.
3. Construye la sección aplicando `references/especificacion-tecnica.md` tal cual (versión, plantilla, reglas y validación), con el contexto del issue, sus comentarios, la conversación y la documentación del repo.
4. Muestra un preview SOLO de la sección (más la línea `Especificación: [completa / mínima] — [motivo]` y la "Información faltante" si hay `_Pendiente_`) y pide confirmación.
5. Con confirmación: `save_issue` con la descripción original **intacta** más la sección insertada al final de la descripción (si el issue antiguo trae una sección `## ⏱️ Estimación`, insértala justo antes del `---` que la precede y no la toques). NUNCA reescribas ni reformatees el resto de la descripción.
6. `save_comment` en el issue: `Se agregó la sección 📐 Especificación técnica ([completa / mínima]).`
7. Confirma: `✅ Especificación agregada a POL-X — [N] criterios de aceptación`.

---

## Estructura 5W2H — guía de redacción

Markdown real, headers `##` con emoji fijo y blockquote de metadatos al inicio. No cambies los emojis ni el orden entre issues.

### `> Stakeholder` (Who)
Por defecto, el operador identificado en "Primer uso" (o ya conocido de esta sesión) — quien está reportando el issue. Solo usa otro nombre si el usuario indica explícitamente que reporta en nombre de un tercero. Nunca "Equipo Polaria" genérico si hay una persona concreta.

### `## 📋 Descripción (What)` — cuatro partes obligatorias: qué pasa hoy, por qué pasa, qué debe pasar y dónde aplica. Reglas y ejemplo en `references/redaccion-descripcion.md`.
### `## 💡 Justificación de Negocio (Why)` — consecuencias concretas para la operación y, si hay datos, cifra con su periodo y lo que no demuestra. Reglas en `references/redaccion-descripcion.md`.
### `## 🎯 Caso de Uso` (Where/When) — Actor Principal / Ubicación / Frecuencia, en negrita.
### `## 🔧 Flujo Principal (How)` — lista numerada, nunca checklist.
### `## ⚠️ Flujos Alternativos / Reglas de Negocio` — casos borde, excepciones conocidas.
### `## 🚧 Restricciones` — dependencias bloqueantes, limitaciones, fechas.
### `## 📐 Especificación técnica` — requisitos, criterios de aceptación verificables y fuera de alcance; plantilla y reglas en `references/especificacion-tecnica.md`.

---

## Mapeo de la acción según el cliente

| Acción | Cliente MCP (Claude Code / Cursor / Claude.ai) | Ask Linear (agente nativo) |
|---|---|---|
| Ver proyecto/lead | `get_project` | "Muéstrame el proyecto X y su responsable" |
| Buscar contexto (Claude.ai) | `project_knowledge_search` | — |
| Crear el issue | `save_issue` | "Crea un issue en [proyecto] con estos datos: ..." |
| Leer un issue existente | `get_issue` | "Muéstrame POL-X" |
| Editar la descripción / comentar | `save_issue` / `save_comment` | "Actualiza la descripción de POL-X con: ..." |

---

## Reglas estrictas

- **Nunca preguntar** qué es el problema o cómo reproducirlo — eso está en el contexto disponible.
- **Siempre preguntar (o inferir y confirmar en una línea) el proyecto destino** — nunca asumir en silencio.
- **El repo sale del proyecto, nunca de una etiqueta ni de una pregunta:** se lee de la línea `Repo:` de la descripción del proyecto. Un issue que toca dos repos se divide en un issue por repo.
- **Nunca preguntar quién debe quedar asignado** salvo que el proyecto no tenga lead — por defecto, el lead resuelto vía `get_project`.
- **Nunca crear** sin mostrar el preview y recibir confirmación.
- **Un único label de Tipo, salvo la excepción documentada** (Bug que requiere Feature/Improvement genuinos) — dilo explícitamente cuando aplique.
- **NUNCA estimar al crear:** el issue se crea sin la sección `## ⏱️ Estimación` y sin el campo nativo `estimate`. La estimación la coloca quien empiece a trabajar en el ticket.
- **NUNCA mostrar el preview sin haber pasado la lista de comprobación** de `references/redaccion-descripcion.md` (sección 3) sobre la Descripción y la Justificación.
- **SIEMPRE incluir la Especificación técnica** (completa o mínima) salvo en `Question`, y NUNCA mostrar el preview sin haber pasado su validación (`references/especificacion-tecnica.md`, sección 4).
- **NUNCA inventar un valor** de la Especificación técnica — lo que no se sabe va como `_Pendiente_` y en "Información faltante".
- **NUNCA agregar la Especificación técnica a un issue existente** sin que el usuario lo pida explícitamente para ese issue.
- Si el MCP de Linear no está conectado, avisar antes de intentar crear.