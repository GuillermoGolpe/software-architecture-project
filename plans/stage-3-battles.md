# Plan de la etapa 3: Batallas

## Objetivo

Crear batallas con Farmeadores habilitados y controlar su ciclo de vida.

## Requisitos

- [x] F4 - Crear batalla
- [x] F5 - Ciclo de vida de la batalla

## Criterio del equipo

De `criteria.md`:

- **Qué es el sistema:** una batalla de aura tiene tiradas, competidores (2 o más), puntajes, modalidad y reglas particulares. El Organizador crea y organiza batallas.
- **Qué tiene que salir bien:** crear batallas e incluir participantes.
- **Prioridades:** adecuación funcional, después fiabilidad y después eficiencia de desempeño. Hay picos de uso en batallas especiales, y no se puede sacrificar la disponibilidad.
- **Procesamiento repetido:** solo se aguantan los duplicados que vienen de reintentos de servicios externos, no los del usuario.
- `criteria.md` no tiene un área propia para las batallas, así que no hay preguntas de criterio pendientes.

## Decisiones de arquitectura

- [x] Modelo de la batalla y su ciclo de vida: estados y quién o qué los cambia (el Organizador o el paso del tiempo), cómo se referencian las reglas de la etapa 7 (línea Reglas y Skills), cómo se garantiza que todos los participantes estén habilitados aunque llegue una suspensión al mismo tiempo (ADR-0002, ADR-0007), y qué expone el módulo para que F6 sepa si una batalla está activa (F4, F5) → ADR-0008

## Tareas

Como en la etapa 2, toda la etapa usa una sola feature, `features/stage-3-battles.md`: un cuestionario, una revisión y un Acuerdo.

- [x] Proponer y registrar el modelo de la batalla y su ciclo de vida (ADR) — Responsable: Federico — Feature: `features/stage-3-battles.md`
- [x] Crear batallas (F4): el Organizador crea una batalla con modalidad, participantes, fecha de inicio, duración y reglas, solo con Farmeadores habilitados; `farmers` expone la consulta de habilitación por su `index.ts` — Responsable: Federico — Feature: `features/stage-3-battles.md`
- [x] Ciclo de vida (F5): los estados Creada, En curso, Finalizada y Cancelada, con sus transiciones, y la consulta de "batalla activa" que va a usar F6 (etapa 4, línea IA) — Responsable: Federico — Feature: `features/stage-3-battles.md`
- [x] Datos de la demo de la etapa y requests de Bruno en orden para correrla de punta a punta — Responsable: Federico — Feature: `features/stage-3-battles.md`

## Terminada cuando

- [x] Todos los requisitos de la etapa cumplen la definición de terminado de AGENTS.md.
- [x] La demo de la etapa corre de punta a punta en Bruno.
- [x] Un integrante la revisó y la puede explicar.

## Notas de cierre

### Qué cambió respecto al plan

- Por pedido de Federico, las tareas 2 a 4 se hicieron directo en `feature/line-core`, sin ramas de tarea ni PRs, y sin pedirle confirmación en cada commit.
- Las tareas 2 y 3 fueron un solo commit, porque crear la batalla y su ciclo de vida comparten el módulo y la colección de Bruno.
- La revisión del ADR-0008 sumó el bloqueo compartido de la batalla en la consulta para F6, que resuelve la carrera entre el cierre y una tirada (ADR-0002).
- Se sumaron piezas que el plan no tenía:
  - `isUuid` en `src/platform/uuid.ts`, para `users`, `farmers` y `battles`;
  - los endpoints `POST /battles`, `GET /battles/{id}` y `POST /battles/{id}/start`, `/finish` y `/cancel`;
  - ids provisorios del catálogo de reglas (`base-scoring`, `cringe-penalty` y `epic-bonus`) en el adaptador en memoria, hasta la etapa 7.
- No hay seeder nuevo: la colección de Bruno crea al Organizador (con el Administrador de demo) y a los Farmeadores (con el simulador de la CNA), porque el simulador guarda las solicitudes en memoria.

### Qué quedó pendiente

Está en `TODO.md`:

- acordar con Felipe el identificador de las reglas que guarda `battles`;
- avisarle a Guillermo que F6 tiene que usar `checkActivity` dentro de la transacción que guarda la tirada;
- mergear la línea Núcleo a `develop`.

### Qué aprendimos

Lo que aprendimos más que nada es el manejo de concurrencia, evitando race-conditions usando candados "FOR SHARE", los cuales son por  row de tabla nativo de Postgres .
