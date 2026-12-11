# Plan de la etapa 7: Reglas, Skills y pagos

## Objetivo

Configurar reglas de puntuación y categorías, y administrar y comprar Skills con el simulador de pagos, sin entregas duplicadas.

## Requisitos

- [x] F8 - Configurar reglas de puntuación
- [x] F13 - Administrar Skills
- [x] F14 - Comprar Skill
- [x] F15 - Confirmar pago y entregar Skill
- R3 (parte): la pasarela de pagos caída o lenta, y reemplazable.
- R4 (parte): confirmaciones de pago duplicadas.
- R6 (parte): quién cambió las reglas de puntuación.

## Criterio del equipo

De `criteria.md`:

- **Puntaje, reglas y trazabilidad:** cada evento guarda las referencias a lo que usó (tirada, evaluación, versión de reglas, Skills), el resultado, el valor base y los modificadores. Una regla es (categoría, impacto, magnitud) → valor, y puede haber varias con la misma combinación. Las reglas no se borran ni se editan: para cambiar un valor, se apaga la regla y se crea una nueva. El conjunto de reglas elegidas para una batalla es la versión de reglas, y al procesar el evento se aplica la regla de la batalla que coincida con su combinación. No se apaga una regla mientras esté en uso en una batalla. Se corrige con un movimiento compensatorio, sin alterar el original.
- **Skills y pagos:** al crear una Skill se le asigna un efecto de un catálogo y un valor que lo cuantifica, para agregar Skills sin cambiar código. Una sola Skill por evento: se aplica la primera armada que sea aplicable, y las salteadas quedan para eventos futuros. Los eventos viejos no cambian si se modifica la Skill. La compra entra al inventario cuando llega la confirmación del pago, y se consulta a la pasarela por las compras que quedan pendientes mucho tiempo, porque hay plata de por medio.
- **Procesamiento repetido:** clave única del negocio protegida con UNIQUE y transiciones de estado condicionales. Un aviso repetido no hace nada y se responde OK. En las compras se protegen también los pedidos repetidos del usuario, porque un doble clic serían dos cobros.
- **Servicios externos:** cierta cantidad de reintentos con timeouts.
- **Seguridad y observabilidad:** las operaciones quedan en la tabla global `operations`, append-only.

## Decisiones de arquitectura

- [x] Reglas de puntuación y categorías: cada regla es una combinación (categoría, impacto, magnitud) con su valor, vigente hasta que el Administrador la apaga, sin apagar las que usa una batalla en juego; categorías que se borran solo sin reglas vigentes; cómo `battles` le avisa a `rules` qué reglas usa, y cómo queda quién las cambió (F4, F8, F9, F19, R5, R6) → ADR-0010
- [x] Modelo de Skills e inventario: catálogo de efectos con parámetros, condiciones, vigencia, habilitación, consumibles, y la foto de la Skill que conserva el evento, pensado para F16 (F13, F15, F16, F9) → ADR-0011
- [x] Integración con la pasarela de pagos: cómo se inicia la compra, cómo se reciben y se autentican las confirmaciones (reuso o no del verificador JWT que trae la línea Núcleo, si ya está en `develop`), estado o versión contra duplicados y desorden, protección del doble clic, consulta de los pendientes, y qué pasa si la pasarela cae o tarda (F14, F15, R3, R4) → ADR-0012

## Tareas

- [x] Proponer y registrar el modelo de reglas de puntuación y categorías (ADR) — Responsable: Felipe — Feature: `features/stage-7-scoring-rules.md`
- [x] Configurar reglas de puntuación (F8, R6): el Administrador crea y apaga reglas, y crea y borra categorías; `rules` registra qué reglas usa cada batalla por su interfaz pública; cada operación queda en `operations`. Las llamadas desde `battles` las hace Federico en la línea Núcleo — Responsable: Felipe — Feature: `features/stage-7-scoring-rules.md`
- [x] Proponer y registrar el modelo de Skills y la integración con la pasarela (ADRs) — Responsable: Felipe — Feature: `features/stage-7-skills-payments.md`
- [x] Administrar Skills (F13): crear, modificar, habilitar y deshabilitar Skills con precio, vigencia, condiciones y efecto del catálogo — Responsable: Felipe — Feature: `features/stage-7-skills-payments.md`
- [x] Simulador de pagos que muestre pago aprobado, pendiente, rechazado, demora, caída, confirmación duplicada y confirmaciones desordenadas — Responsable: Felipe — Feature: `features/stage-7-skills-payments.md`
- [x] Comprar Skill y confirmar el pago (F14, F15, R3, R4): iniciar la compra con reintentos, timeout y circuit breaker; recibir la confirmación y entregar la Skill al inventario en la misma transacción, sin entregas duplicadas; consultar las compras pendientes viejas. Usa al Farmeador de la etapa 2 por un adaptador en memoria hasta que esté en `develop` — Responsable: Felipe — Feature: `features/stage-7-skills-payments.md`
- [x] Datos de la demo de la etapa y requests de Bruno en orden para correrla de punta a punta — Responsable: Felipe — Feature: `features/stage-7-skills-payments.md`

## Terminada cuando

- [x] Todos los requisitos de la etapa cumplen la definición de terminado de AGENTS.md.
- [x] La demo de la etapa corre de punta a punta en Bruno.
- [x] Un integrante la revisó y la puede explicar.

## Notas de cierre

Etapa cerrada por decisión de Felipe con dos casillas abiertas, que se marcaron al cerrar la etapa 5: Federico revisó la etapa y la puede explicar, y con eso se marcaron F8, F13, F14 y F15. Las decisiones y las tareas las marcó el agente a pedido de Felipe, que aceptó los ADRs y pidió implementar.

**Qué cambió respecto al plan original:**

- Las reglas dejaron de ser versiones de una tabla completa: cada regla es una combinación con su valor, que el Administrador apaga, y la "versión de reglas" es el conjunto de reglas de la batalla (ADR-0010, después de discutirlo con Federico).
- Los ADRs se renumeraron a 0009, 0010 y 0011, porque la línea Núcleo usó el 0007 y el 0008. Después pasaron a 0010, 0011 y 0012, porque la línea Observabilidad usó el 0009 (métricas).
- La compra quedó dentro del módulo `skills`, como dice el ADR-0001, y no en un módulo aparte.
- Para usar el verificador JWT de `platform/` y el código común de los simuladores, `feature/stage-7-skills-payments` mergeó `develop` y `feature/line-core`.
- Se sumó un proceso de PM2, `purchases-checker`, para la consulta de las compras pendientes (ADR-0012).
- Lo que se repetía entre la CNA y los pagos, y entre módulos, pasó a `platform/` (verificador de avisos, ruta del webhook, lectura del cuerpo y helper de SQL).
- Las ramas de las tareas (`feature/stage-7-scoring-rules` y `feature/stage-7-skills-payments`) se integraron a `feature/line-rules-skills` con un fast-forward local, sin PR, a pedido de Felipe. Por eso no hay PR ni commit de merge de la etapa en GitHub. Desde la etapa 5, cada tarea vuelve a la línea por PR.

**Qué quedó pendiente** (en `TODO.md`, sección "Etapa 7"):

- los PRs de las ramas de la etapa y la coordinación con la línea Núcleo (resuelto al cerrar la etapa 5);
- los comandos nuevos en `AGENTS.md`;
- la tabla de reservas por tirada y la foto de la Skill (etapa 8), y el uso de `rulesOf` (etapa 5, ya resuelto).

**Qué aprendimos:** Aprendimos a gestionar pagos enfocándonos en que no se entreguen dos veces. Para eso utilizamos técnicas o herramientas como: guardar la compra antes de llamar, una `Idempotency-Key` ante el riesgo de doble clic y, a la vez, un webhook que trae el estado completo con una versión, para combatir avisos repetidos o desordenados con un UPDATE condicional. También aprendimos a mantener la historia append-only con triggers, dejando cambiar una sola columna de estado.
