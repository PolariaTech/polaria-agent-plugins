# Redacción de la Descripción y la Justificación de Negocio

Estas dos secciones son lo que perdura del análisis: quien toma el ticket (una persona o un agente de IA) solo tiene lo que está escrito en el issue. Si dicen una frase genérica, quien implementa tiene que preguntar o investigar de nuevo lo que ya se había averiguado, y puede resolver algo distinto.

Caso que lo motivó: entre el 30/11 y el 01/12/2026 hubo que reescribir la Descripción y la Justificación de 12 issues (POL-462 a POL-473), por ejemplo la justificación «La especificación tiene poco espacio y cuesta leerla al revisar el pedido», que no decía cuánto espacio, qué casos ni qué consecuencia tiene.

Los issues se crean **sin estimación**: ni la sección `## ⏱️ Estimación` ni el campo `estimate`. La estimación la coloca quien empiece a trabajar en el ticket.

## 1. Descripción (`## 📋 Descripción (What)`)

Cuatro partes, en este orden, cada una con su rótulo en negrita al inicio del párrafo:

1. **Qué pasa hoy:** la situación actual con casos reales: identificadores (`POL-X`, `REQ-NNN`, ids), rutas de archivo, textos exactos entre comillas y cifras. En un Feature o un Improvement, cómo se hace hoy.
2. **Por qué pasa:** la causa. Escribe «Causa verificada:» y di dónde se comprobó (archivo y línea, consulta, prueba) o escribe «Hipótesis, sin verificar:». Si no se conoce, escribe *Pendiente: [qué falta y quién lo averigua]*.
3. **Qué debe pasar:** el resultado esperado, descrito de modo que se pueda observar.
4. **Dónde aplica:** el repo, módulo, pantalla o workflow, y qué queda fuera.

## 2. Justificación de Negocio (`## 💡 Justificación de Negocio (Why)`)

- Una viñeta por consecuencia concreta: quién se ve afectado, qué pasa en la operación (tiempo perdido, retrabajo, error, riesgo) y cuándo.
- Si hay datos: la cifra con su periodo y su fuente, y una frase que diga **lo que no demuestra** (por ejemplo, que no prueba que sea todo lo que ocurre).
- Si no hay datos: *Pendiente: [qué dato falta y quién lo tiene]*. No lo reemplaces con un adjetivo.
- Prohibido sin un número o un caso al lado: «mejora la calidad», «ahorra tiempo», «es más eficiente», «afecta la operación».

## 3. Lista de comprobación (antes del preview)

Revisa el borrador y corrige lo que falle. NUNCA muestres el preview con alguno de estos fallos:

- [ ] La Descripción tiene las cuatro partes con sus rótulos.
- [ ] «Qué pasa hoy» trae al menos un caso concreto (identificador, ruta o texto exacto) o dice *Pendiente*.
- [ ] «Por qué pasa» dice si la causa está verificada o es una hipótesis.
- [ ] «Qué debe pasar» se puede observar (no dice «funcione bien» ni «quede limpio») o dice *Pendiente: qué falta definir*.
- [ ] La Justificación trae al menos una consecuencia concreta para la operación o dice *Pendiente: qué dato falta*.
- [ ] Toda cifra lleva su periodo y lo que no demuestra.
- [ ] Todo lo que no se conoce está como *Pendiente: …*, también aparece en «Información faltante» y no hay texto de relleno.
- [ ] Ninguna referencia que solo se entienda dentro de la conversación («punto 22», «lo de antes», «como dijimos», «la opción B»).
- [ ] Ningún párrafo repetido entre la Descripción, la Justificación y la Especificación técnica: si algo ya está en una, la otra lo cita en una frase.
- [ ] El issue no lleva sección de estimación ni campo `estimate`.

## 4. Ejemplo (datos ficticios)

Mal:

> **Descripción:** El botón de exportar falla a veces.
> **Justificación:** Esto afecta la operación y cuesta usarlo.

Bien:

> **Qué pasa hoy:** El botón «Exportar» del listado de pedidos (`src/pedidos/ExportarBoton.tsx`) descarga un CSV vacío cuando el filtro de fechas abarca más de 31 días. Caso: el filtro del 01/10 al 15/11 muestra 212 filas en la tabla y el CSV trae 0.
>
> **Por qué pasa:** Hipótesis, sin verificar: la consulta de exportación recorta el rango a 31 días y devuelve vacío en vez de un error. *Pendiente: confirmarlo en `src/pedidos/exportar.ts`.*
>
> **Qué debe pasar:** El CSV trae las mismas filas que muestra la tabla, o la pantalla avisa que el rango es demasiado largo.
>
> **Dónde aplica:** Solo el listado de pedidos. No cambia la exportación de clientes.

> * Quien cierra el mes exporta rangos de 30 a 45 días: con el defecto entrega un archivo vacío sin darse cuenta y rehace el cierre a mano.
> * En la semana del 02/11 al 08/11 se reportaron 3 exportaciones vacías (fuente: tickets de soporte). No demuestra cuántas ocurrieron sin que nadie las reportara.

Con un pedido de una sola línea y sin datos («agrega un botón de exportar»): «Qué pasa hoy» describe lo que se sabe y dice *Pendiente: [qué falta]*; no inventa casos ni cifras. El preview se muestra igual, con cada *Pendiente* también en «Información faltante»: en este caso la lista de comprobación se cumple con *Pendiente*, nunca con texto inventado.
