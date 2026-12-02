<!-- polaria-reclamo v1 -->
## 🔒 Reclamo de trabajo en paralelo

**Estado:** ACTIVO
**Issue:** POL-494
**Rama:** dani/pol-494-pasar-el-veredicto-del-gate-a-codigo
**Responsable:** Daniel De Jesus Galvis Zambrano
**Confianza:** 75%

### Zonas que voy a tocar
- `plugins/gate-calidad-tecnica/hooks/correr-verificaciones.js`
- `plugins/gate-calidad-tecnica/hooks/registrar-veredicto.js`
- `plugins/gate-calidad-tecnica/hooks/avisar-criterios-al-escribir.js`
- `plugins/gate-calidad-tecnica/hooks/ronda-previa.js`
- `plugins/gate-calidad-tecnica/agents/revisor-tecnico-pre-merge.md`
- `plugins/gate-calidad-tecnica/plantillas/eslint-limites/eslint.config.limites.mjs`
- `plugins/gate-calidad-tecnica/plantillas/eslint-limites/LEEME.md`
- `plugins/gate-calidad-tecnica/skills/gate-calidad-tecnica-pre-merge-polaria/SKILL.md`
- `plugins/gate-calidad-tecnica/skills/gate-calidad-tecnica-pre-merge-polaria/references/GATE_DE_CALIDAD_TECNICA_PRE_MERGE_v1.4.md`
- `plugins/gate-calidad-tecnica/skills/escribir-codigo-conforme-al-gate/SKILL.md`
- `plugins/gate-calidad-tecnica/tests/avisar-criterios-al-escribir.test.js`
- `plugins/gate-calidad-tecnica/tests/verificaciones-paralelas.test.js`
- `plugins/gate-calidad-tecnica/tests/revision-acotada.test.js`
- `plugins/gate-calidad-tecnica/.claude-plugin/plugin.json`
- `plugins/gate-calidad-tecnica/.cursor-plugin/plugin.json`

### Compartidos (cambio mínimo y aviso)
- `.claude-plugin/marketplace.json`
- `.cursor-plugin/marketplace.json`
- `README.md`

### Por qué
Orquestador determinista del veredicto del gate (criterios de código) y revisor reducido a los criterios 2 y 7; archivos nuevos (emitir-veredicto.js, patrones-criterios.js, veredicto-determinista.test.js) no se reclaman
