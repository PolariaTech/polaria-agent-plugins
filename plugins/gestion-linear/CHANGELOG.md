# Changelog — gestion-linear

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/); versiones según [SemVer](https://semver.org/lang/es/). Las versiones anteriores a 1.2.0 están descritas en los commits del repo (`git log -- plugins/gestion-linear`).

## [1.5.0] — 2026-12-10

### Cambiado
- `linear-crear-issue`: la Descripción y la Justificación de Negocio se redactan con estructura obligatoria (qué pasa hoy con casos reales, por qué pasa y si la causa está verificada, qué debe pasar y dónde aplica; consecuencias concretas y cifras con su periodo) y pasan una lista de comprobación antes del preview. Lo que no se conoce se marca *Pendiente*, sin texto de relleno.
- `references/especificacion-tecnica.md`: se quitaron tres referencias a la estimación.

### Eliminado
- `linear-crear-issue`: la sección `## ⏱️ Estimación`, el motor de estimación, la tabla talla → puntos y el campo nativo `estimate` al crear. La estimación la coloca quien empiece a trabajar en el ticket. Los issues ya creados no se reescriben.

### Agregado
- `linear-crear-issue/references/redaccion-descripcion.md`: reglas de redacción de la Descripción y la Justificación, lista de comprobación y ejemplo bueno y malo.

## [1.4.0] — 2026-11-09

### Cambiado
- **Los estados de Linear usan los nombres del Sheet de requerimientos, en español.** `Todo` → `Proximo Sprint`, `In Progress` → `En Progreso`, `Done` → `Completado`, `Canceled` → `Rechazado`, `Blocked` → `Bloqueado` y `Duplicate` no se renombra. `Triage` conserva su nombre porque Linear no permite renombrarlo. Los renombres se hacen en Settings → Teams → Workflow; las skills usan los nombres nuevos. `linear-transicionar-estado`, `linear-cerrar-proyecto` y `doc-updater` se actualizaron.
- `linear-transicionar-estado`: agrega la tabla de equivalencia Sheet ↔ Linear y el aviso cuando falta un estado en el equipo. MODO CANCELADO pasa a MODO RECHAZADO. MODO CIERRE solo aplica con el PR mergeado a main.

### Cambiado (integración con trabajo-en-paralelo)
- `linear-transicionar-estado`: si el plugin `trabajo-en-paralelo` está instalado, el MODO INICIO aplica solo los pasos 1 a 5 y omite los pasos 6 y 7, porque `iniciar-ticket-polaria` investiga y planea.

### Agregado
- `linear-transicionar-estado`: estado `En paso a producción` (el mismo nombre del Sheet) y MODO PASO A PRODUCCIÓN, que lo aplica al abrir el PR. Antes Linear dejaba el issue en In Progress hasta el cierre. El estado debe crearse en el equipo antes de usar el plugin.
- `linear-cerrar-proyecto`: la precondición también cuenta `En paso a producción` como trabajo abierto.

## [1.3.0] — 2026-10-30

### Agregado
- `linear-crear-issue`: lee el repo del issue de la primera línea de la descripción del proyecto (``Repo: `PolariaTech/...` ``), lo muestra en el preview (campo `Repo`) y lo usa en las rutas de la Especificación técnica. Si el cambio toca más de un repo, propone un issue por repo, cada uno en el proyecto de su repo, vinculados con `related` o `blocks`.
- `linear-transicionar-estado`: MODO INICIO indica el nombre de rama que genera Linear (`gitBranchName`) y el repo del PR.

### Sin cambios
- `doc-updater`, `linear-crear-proyecto`, `linear-cerrar-proyecto` y los hooks no cambian. Los proyectos sin línea `Repo:` siguen funcionando igual (`Repo: no aplica`).

## [1.2.2] — 2026-10-28

### Cambiado
- Hook `verificar-pr-refs.js`: ya no exige solo `Refs POL-X`. Acepta tres caminos: `Refs POL-X` (issue de Linear), `Refs REQ-NNN` (requerimiento del Sheet; solo valida el formato, no que la fila exista) y `Sin ticket: <motivo>` para trabajo sin requerimiento creado (el motivo es obligatorio, mínimo 8 caracteres). Sigue bloqueando un PR sin ninguno de los tres y sigue bloqueando `Closes`, `Fixes`, `Resolves` o `Implements` con un `POL-X`. El mensaje de bloqueo explica los tres caminos.
- `linear-transicionar-estado`: la sección "Vincular el PR con el issue" describe los tres caminos.

## [1.2.1] — 2026-10-26

### Agregado
- Hook `verificar-pr-refs.js` (Claude Code y Cursor): bloquea `gh pr create` si la descripción del PR no vincula el issue con `Refs POL-X` (o `Part of`, `Contributes to`, `Related to`), o si usa `Closes`, `Fixes`, `Resolves` o `Implements`. Sin el vínculo, Linear solo engancha el PR por el nombre de la rama y, con varios issues en una rama, solo el primero.
- `linear-transicionar-estado`: sección "Vincular el PR con el issue" (una línea `Refs` por issue, verificar los `attachments` con `get_issue` después de abrir el PR y qué esperar del estado).

## [1.2.0] — 2026-10-15

### Agregado
- `linear-crear-issue`: sección `## 📐 Especificación técnica` en cada issue nuevo (salvo `Question`), entre `## 🚧 Restricciones` y la estimación. Plantilla, reglas de llenado y validación en `skills/linear-crear-issue/references/especificacion-tecnica.md`.
  - Versión completa (Fuente de verdad, bloque "Para quien implemente", Requisitos, Componentes afectados, Contratos e interfaces, Criterios de aceptación, Fuera de alcance) cuando el issue tiene un valor con unidad o límite, toca un contrato, afecta más de un componente o es un Bug; si no, versión mínima (Criterios de aceptación y Fuera de alcance). El preview dice qué versión se eligió y por qué.
  - Criterios de aceptación en una sola tabla (Criterio | Cómo se verifica | Resultado esperado | Dónde corre), en Gherkin si describen una acción y como afirmación medible si describen un estado o una medida.
  - Bloque fijo "Para quien implemente (persona o agente)" para que un agente sin este plugin respete `_Pendiente_`, "Fuera de alcance" y la definición de terminado.
  - Valores desconocidos como `_Pendiente_` y en "Información faltante", nunca inventados; validación antes del preview.
- `linear-crear-issue`: modo para agregar la Especificación técnica a un issue existente, solo a pedido explícito ("agrega la sección de specs a POL-X").
- `linear-transicionar-estado`: en issues con Especificación técnica, MODO INICIO no pasa a In Progress con un `_Pendiente_` sin decisión del usuario; MODO PRUEBAS ejecuta y reporta cada criterio (✅ / ❌ + evidencia); MODO CIERRE no mueve a Done con un criterio ❌ o sin evidencia salvo exclusión explícita escrita en el comentario; regla de cambio de alcance (editar la sección + comentario con valor anterior, nuevo y motivo).

### Cambiado
- `linear-crear-issue`: la estimación cuenta criterios y componentes afectados como complejidad, y cada `_Pendiente_` baja la confianza un nivel.

### Sin cambios
- Los issues creados antes de esta versión no se migran; los modos de `linear-transicionar-estado` funcionan igual que en 1.1.1 sobre issues sin la sección. `doc-updater`, `linear-crear-proyecto` y `linear-cerrar-proyecto` no cambian.
