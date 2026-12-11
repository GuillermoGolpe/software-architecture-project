---
name: code-simplification
description: Simplificar el código tocado en la tarea para que se entienda más rápido, sin cambiar su comportamiento. Usar al terminar una tarea, antes de dry-refactoring, o cuando un integrante pide simplificar código que ya funciona.
---

# Simplificar código

Adaptada de [code-simplification](https://github.com/addyosmani/agent-skills/blob/main/skills/code-simplification/SKILL.md) de Addy Osmani (MIT, ver `LICENSE`), alineada con AGENTS.md.

El objetivo es reducir la entropía, no la cantidad de líneas. La prueba de cada cambio es: ¿un integrante lo entendería más rápido que el original?

## Cuándo no usarla

- El código ya está claro.
- Todavía no entendés qué hace.
- El código está fuera del alcance de la tarea. En ese caso anotalo en `TODO.md`.

## Principios

1. **Mismo comportamiento.** Mismas salidas, errores, efectos y orden. Los tests existentes pasan sin modificarlos. Si dudás, no lo cambies.
2. **Convenciones del repo.** Seguí la convención de npm del AGENTS.md, el glosario y la forma en que el repo ya resuelve cada cosa (errores, validación, logs, llamadas externas). Simplificar no es imponer otro estilo.
3. **Claridad antes que ingenio.** Un `if` explícito es mejor que un ternario anidado o una cadena de `reduce`.
4. **Equilibrio.**
   - No inlinees una función que le da nombre a un concepto.
   - No fusiones lógica que responde a reglas distintas.
   - No elimines una abstracción que justifica un requisito de `requirements.md`, aunque hoy tenga un solo uso (regla 4 de AGENTS.md).
5. **Solo lo que tocaste.** No hagas refactors de paso en código no relacionado.

## Pasos

### 1. Entendé antes de tocar

Antes de cambiar nada, respondé qué responsabilidad tiene el código, quién lo llama, a qué llama, qué casos borde y errores maneja, y qué tests lo cubren. Si no podés responderlo, leé más.

### 2. Buscá oportunidades

| Señal | Qué hacer |
|---|---|
| Anidamiento de 3 o más niveles | *Guard clauses* o funciones auxiliares |
| Función de más de ~50 líneas o con varias responsabilidades | Dividila en funciones con nombre |
| Ternarios anidados | `if`, `switch` u objeto de búsqueda |
| Parámetros booleanos (`doThing(true, false)`) | Objeto de opciones o dos funciones |
| La misma condición en varios lugares | Una función predicado con nombre |
| Nombres genéricos (`data`, `result`, `temp`) o abreviados (`usr`, `cfg`) | Nombres del dominio, según el glosario |
| Comentario que repite el código | Borralo. Los que explican el *por qué* se quedan |
| Código muerto, comentado o imports sin usar | Borralo |
| Wrapper que no agrega nada | Llamá directo a la función de abajo |
| Patrón sobrediseñado (una estrategia con una sola implementación, sin requisito que la pida) | Reemplazalo por lo directo |
| Lógica duplicada | Pasá a `dry-refactoring` |

### 3. Un cambio a la vez

1. Hacé un cambio.
2. Corré `npm test`.
3. Si falla, revertí ese cambio y repensalo.

No hagas commits: al final mostrá el resultado y esperá la confirmación de un integrante (AGENTS.md). La simplificación va en un commit separado de la funcionalidad nueva.

### 4. Mirá el resultado completo

Preguntate si se entiende mejor, si es consistente con el resto del repo y si el diff es limpio y revisable. Si no, revertí.

## Ejemplos en TypeScript (convención de npm)

```ts
// Antes: ternario anidado
const label = roll.isRejected ? 'rejected' : roll.isPending ? 'pending' : 'done'

// Después
function getRollStatusLabel (roll: AuraRoll): string {
  if (roll.isRejected) return 'rejected'
  if (roll.isPending) return 'pending'
  return 'done'
}
```

```ts
// Antes: armado manual del array
const activeBattles: Battle[] = []
for (const battle of battles) {
  if (battle.status === 'in-progress') activeBattles.push(battle)
}

// Después
const activeBattles = battles.filter(function isActive (battle) {
  return battle.status === 'in-progress'
})
```

```ts
// Antes: retorno booleano redundante
function isValidDescription (description: string): boolean {
  if (description.length > 0 && description.length < 500) return true
  return false
}

// Después
function isValidDescription (description: string): boolean {
  return description.length > 0 && description.length < 500
}
```

## Señales de alarma

- Tuviste que cambiar un test para que pase: cambiaste el comportamiento.
- El resultado es más largo o más difícil de seguir.
- Quitaste o debilitaste el manejo de errores.
- Renombraste por gusto, no por el glosario.
- Tocaste código fuera de la tarea.

## Verificación

- [ ] `npm run build`, `npm test` y `npm run lint` pasan sin modificar tests.
- [ ] Cada cambio es chico y revisable, y el diff no tiene cambios ajenos.
- [ ] No queda código muerto ni imports sin usar.
- [ ] No se quitó manejo de errores.
- [ ] Sigue las convenciones de AGENTS.md.
