# Plan de la etapa 8: Uso de Skills e impugnaciones

## Objetivo

Aplicar Skills a los eventos, e impugnar eventos y corregirlos con movimientos compensatorios. Sale de `stages.md` (línea Skills e impugnaciones, `feature/line-skills-disputes`), contra el contrato de `scoring` del ADR-0014.

## Requisitos

- [x] F16 - Usar Skill
- [x] F9 - Generar Evento de Aura (última parte: los modificadores y las Skills del evento)
- [x] F18 - Impugnar y resolver un evento
- [x] R5 - Trazabilidad (última parte: las Skills aplicadas a cada cambio de puntaje, y las correcciones sin borrar historia)
- [x] R6 - Seguridad (última parte: quién impugnó y quién resolvió)
- R4 (parte): una compensación, una resolución de impugnación o una Second Chance repetidas no mueven el puntaje ni la Skill dos veces.

## Criterio del equipo

- **Skills y pagos (F13 a F16):** una sola Skill por tirada, que se consume solo si está vigente, fue adquirida, está armada y cumple sus condiciones. Un multiplicador no se aplica a una pérdida y un escudo no se aplica a una ganancia. El evento guarda la Skill como estaba al procesar el resultado.
- **Puntaje, reglas y trazabilidad (F9, F18, R5):** se guardan las referencias a todo lo usado, también las Skills, el valor base y los modificadores. Para corregir, "un nuevo movimiento que compense el movimiento que se quiere corregir, sin alterar el movimiento original".
- **Procesamiento repetido (R4):** una clave única del negocio protegida con `UNIQUE` y transiciones de estado condicionales; un aviso repetido no hace nada.
- **Seguridad y observabilidad (R6):** acceso por rol y las operaciones relevantes en la tabla `operations`, append-only.
- **Consultas y rankings:** los contratos entre etapas se acuerdan antes y cada línea avanza con adaptadores en memoria (ADR-0014).

Las áreas tienen criterio. Lo que no dicen (qué reprocesa Second Chance, quién y cuándo puede impugnar) se pregunta en el cuestionario de la skill `feature` de cada tarea.

## Decisiones de arquitectura

- [x] Cómo se arma una Skill al registrar la tirada y cómo `aura-rolls` reserva en `skills` (tabla de reservas del ADR-0011) → sin ADR: implementación dentro de ADR-0001, ADR-0005 y ADR-0011 (`features/stage-8-skill-reservation.md`)
- [x] Second Chance: qué reprocesa (vuelve a llamar a la IA o rehace el evento), cuándo se puede pedir y cómo se publica el aviso nuevo para la misma tirada (ADR-0005, ADR-0006) → ADR-0016
- [x] Impugnaciones: modelo y estados, quién impugna y quién resuelve, y la restricción que impide guardar dos veces la misma compensación (R4) → ADR-0015 (la restricción de R4 quedó en `features/stage-8-compensations.md`, D2.A)

## Tareas

- [x] F16, armar y reservar la Skill al registrar la tirada: la tabla de reservas por tirada (`UNIQUE (roll_id)`, reservada, consumida o liberada) y el descuento del inventario — Responsable: Guillermo — Feature: `features/stage-8-skill-reservation.md`
- [x] F9, aplicar la Skill en el worker (`generate-event.ts`, avisando antes a Felipe): consumir o liberar la reserva, calcular `result` con el efecto y guardar la foto en `appliedSkill`, en el orden de bloqueos del ADR-0014. Liberar la reserva también cuando la IA o el Moderador rechazan la tirada. Revisar qué pasa con Anti-Cringe y las condiciones de Skill si se borra su categoría (`TODO.md`, etapa 7) — Responsable: Guillermo — Feature: `features/stage-8-apply-skill.md`
- [x] Compensaciones en `scoring`: los puertos del `EventStore` para guardar una compensación e invalidar un evento, con el bloqueo de `battle_sequences` y `detectAuraMoments` con un `ScoreChange` de tipo `compensation` — Responsable: Guillermo — Feature: `features/stage-8-compensations.md`
- [x] F18, impugnar y resolver un evento: la tabla y el modelo, impugnar con motivo, confirmar o anular, y la anulación con su compensación (`dispute_id`) — Responsable: Guillermo — Feature: `features/stage-8-disputes.md`
- [x] Second Chance (F16 y F9), en una transacción: invalidar el evento, guardar su compensación con `dispute_id` en `null` y reprocesar la tirada — Responsable: Guillermo — Feature: `features/stage-8-second-chance.md`
- [x] Ordenar la colección de Bruno (`seq`) para correr la demo de la etapa de punta a punta. Cada endpoint nuevo lleva su request en el mismo commit que lo crea — Responsable: Guillermo (el arreglo del tramo del simulador y el orden de los folders los hizo Federico) — Feature: no aplica

## Terminada cuando

- [x] Todos los requisitos de la etapa cumplen la definición de terminado de AGENTS.md.
- [x] La demo de la etapa corre de punta a punta en Bruno.
- [x] Un integrante la revisó y la puede explicar.

## Notas de cierre

**Revisión:** Federico revisó la etapa y la puede explicar, con el informe de una revisión de solo lectura de todo lo que la línea suma sobre `develop` (requisitos, flujos, orden de bloqueos, tests de cada táctica y preguntas de defensa).

**Qué cambió respecto al plan original:**

- La línea la cerró Federico, con el acuerdo de Guillermo y Felipe. También hizo la tarea de Bruno: el tramo del simulador ya no depende del de Ollama, porque `moderation` y `scoring` compran su Double Aura, y los `seq` de los folders siguen el orden de los scripts.
- La parte de R4 de la etapa (una compensación, una resolución o una Second Chance repetidas no mueven el puntaje ni la Skill dos veces) se sumó a `stages.md` y a este plan, que no la tenían.
- Se trajo `develop` con el contrato de lectura de la etapa 6 (PRs #44, #46 y #50). `changesOfFarmer` ahora recibe un límite y devuelve del más nuevo al más viejo, y se adaptaron los tests.
- La revisión encontró que `disputes.event_id` tenía una clave foránea a `aura_events`, de otro módulo, contra lo que la etapa decidió para `second_chances` (ADR-0016, punto 3). Una migración nueva la saca: `disputes` ya verifica que el evento exista.
- La revisión también dejó en una sola forma el evento inexistente al compensar: Second Chance lanza un `Error`, como `disputes`, en lugar de responder 409.

**Qué quedó pendiente** (en `TODO.md`, sección "Etapa 8"):

- `AGENTS.md`: los campos `disputeId` y `decision` de los logs, `npm run bruno:simulator` en "Comandos" y la descripción de `api-test:simulator`;
- el registro de uso de IA de Guillermo de las tareas 1 a 4;
- para la etapa 9, el panel de tiradas pendientes con las tiradas reprocesadas;
- para la etapa 6 (F19), el `disputeId`, el motivo y quién resolvió cada impugnación, y la Second Chance de cada evento invalidado;
- el tipo `Resolution` de `disputes` no contempla `VOIDED`, que hoy ninguna lectura devuelve.

**Qué aprendimos:** Lo mas importante que aprendimos fue el uso de compensaciones para corregir puntajes invalidados. Tanto por impugnaciones, o como el uso de "second chance".
