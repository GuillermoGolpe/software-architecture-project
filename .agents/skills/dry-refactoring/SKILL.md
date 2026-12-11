---
name: dry-refactoring
description: Eliminar código duplicado en los archivos tocados en la tarea, extrayendo funciones, constantes o módulos compartidos sin cambiar el comportamiento. Usar después de code-simplification, al terminar una tarea.
---

# Eliminar duplicación

Adaptada de [dry-refactoring](https://github.com/kucherenko/jscpd/blob/master/skills/dry-refactoring/SKILL.md) de jscpd (MIT, ver `LICENSE`), alineada con AGENTS.md.

## Cómo encontrar duplicados

**Con `jscpd`**, que el equipo aprobó como herramienta (ver "Herramientas" en `AGENTS.md`):

```bash
npm run duplication
```

- Primero tratá las copias **exactas**, que casi siempre son copia y pega real.
- Después, una pasada por vez, tomando lo que encuentre como pistas para leer y no como errores:
  - copias con nombres cambiados: `npm run duplication -- --ignore-identifiers --min-tokens 70`;
  - copias con alguna línea editada: `npm run duplication -- --max-gap-lines 1 --similarity`.

**Además, a mano**: `jscpd` no ve la misma regla de negocio escrita de otra forma. Para cada función, tipo o bloque que escribiste, buscá en el repo si ya existe algo igual (por nombre, por forma y por la regla de negocio que implementa).

## Pasos

1. Identificá las dos ubicaciones de cada duplicado (archivo y líneas).
2. Leé los dos fragmentos y entendé qué hacen. Si no son iguales, anotá exactamente qué cambia entre ellos.
3. **Decidí si vale la pena.** Dejá el par como está, y decilo, si:
   - hacen cosas distintas aunque se parezcan (por ejemplo, reglas de negocio diferentes);
   - es repetición intencional (tipos, configuración, fixtures de tests);
   - la abstracción necesitaría un nombre vago como `processData`;
   - son menos de unas 10 líneas.

   Seguí solo con los pares que permiten borrar código y darle a lo extraído un nombre preciso del glosario.
4. Elegí la estrategia (abajo).
5. Aplicala en las dos ubicaciones y en **todos** los demás usos.
6. Corré `npm test` y volvé a correr `npm run duplication` con las mismas opciones para confirmar que el duplicado desapareció.
7. Repetí empezando por lo de mayor impacto: exactos, después con nombres cambiados, después similares.
8. Reportá aparte los pares que dejaste, con el motivo.

No hagas commits: mostrá el resultado y esperá la confirmación de un integrante (AGENTS.md).

## Estrategias

- **Extraer función:** el duplicado es un bloque de lógica.
- **Extraer módulo:** el duplicado está en varios módulos. Si cruza los límites entre módulos aprobados en un ADR, es una decisión de diseño: proponela con `propose-decision`.
- **Extraer constante o configuración:** el duplicado es un dato. Si lo único que cambia es un literal, falta una constante, no una función.
- **Parametrizar:** es el mismo algoritmo con otros nombres o valores. Lo que cambia pasa a ser un parámetro.
- **Unificar casi-copias:** las copias difieren en una línea (una validación, un log). Extraé lo común y pasá la diferencia como opción, o movela a quien llama. Si la diferencia cambia el significado, dejá dos funciones y extraé solo las partes comunes.

```ts
// Antes: el mismo cálculo en dos servicios
const scoreA = baseValue * multiplier
const scoreB = baseValue * multiplier

// Después: una función con nombre del dominio
function applySkillMultiplier (baseValue: number, multiplier: number): number {
  return baseValue * multiplier
}
```

## Siempre

- Se actualizan todos los usos, no solo los dos detectados.
- Los tests pasan sin modificarlos.
- Lo extraído tiene un nombre claro, del glosario cuando aplique.
- Un duplicado entre tests suele indicar que falta un helper de tests. Que los casos de test se parezcan entre sí es normal.
- Varias copias parecidas en un mismo archivo suelen indicar que falta **una** abstracción, no varias.
