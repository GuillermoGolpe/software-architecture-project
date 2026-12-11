# Plan de la etapa 4: Tiradas y evaluación con IA

## Objetivo

Aceptar tiradas rápido aunque la IA no responda, evaluarlas con el modelo y mandar las de baja confianza a moderación. Un simulador de IA permite mostrar caídas, demoras y baja confianza (R8).

## Requisitos

- [x] F6 - Registrar tirada
- [x] F7 - Evaluar tirada con IA
- [x] F17 - Moderar tirada
- [x] R1 - Rendimiento
- [x] R9 - Componente de IA
- R3 (parte): la IA caída o lenta, y un proveedor de IA reemplazable.
- R4 (parte): una tirada o una respuesta de la IA repetida no se procesa dos veces.
- R6 (parte): quién registró y quién moderó cada tirada.

## Criterio del equipo

De `criteria.md`:

- **Recepción de tiradas y picos:** una tirada se acepta cuando queda guardada en Postgres como pendiente, y se responde con su id. Antes se valida lo que no depende de la IA. En los picos se sigue aceptando y si hace falta se suman workers con PM2. La cola es Redis con BullMQ, con outbox en Postgres para no perder tiradas si se cae Redis. No se llama a la IA mientras el farmeador espera ni se responde antes de guardar.
- **Evaluación con IA:** rúbrica con las categorías, las magnitudes y tiradas de ejemplo sintéticas, respuesta en un JSON fijo y temperatura 0. Ollama local detrás de un puerto, y el simulador usa el mismo puerto. El mínimo de confianza lo configura el Administrador. Con confianza baja la tirada va a revisión manual, y si no es una acción concreta se rechaza sola. Si dos moderadores agarran la misma tirada, gana el primero. Se descarta RAG y las APIs pagas.
- **Servicios externos:** cada llamada a la IA usa el componente de la etapa 1 (timeout, reintentos y circuit breaker), y si falla BullMQ reintenta la tirada más tarde. Con la IA caída las tiradas esperan en la cola, no van al moderador.
- **Procesamiento repetido:** dos tiradas iguales de un farmeador son dos solicitudes distintas, no duplicados. La respuesta de la IA llega en la misma llamada, pero el aviso de la cola puede repetirse si se cae el outbox o un worker. Si la tirada ya fue procesada, el segundo aviso se ignora.
- **Seguridad:** quién registró cada tirada y quién la moderó queda en `operations`.

## Decisiones de arquitectura

- [x] Desacople de la recepción y la evaluación: cola en Redis con BullMQ, outbox en Postgres, procesos con PM2, y cómo se publica la tirada evaluada para la etapa 5 (F6, F7, F9, R1, R2, R3, R4) → ADR-0005
- [x] Componente de IA: rúbrica y formato de la respuesta, puerto con adaptadores de Ollama y del simulador, mínimo de confianza, moderación y tolerancia a fallos del proveedor (F7, F17, R3, R9) → ADR-0006

## Tareas

- [x] Proponer y registrar el desacople con cola y outbox (ADR-0005) — Responsable: Guillermo — Feature: `features/stage-4-roll-queue.md`
- [x] Proponer y registrar el componente de IA (ADR-0006) — Responsable: Guillermo — Feature: `features/stage-4-ai-evaluation.md`
- [x] Redis en Docker Compose con persistencia, BullMQ y PM2 con los procesos del servidor, el outbox y el worker — Responsable: Guillermo — Feature: `features/stage-4-roll-queue.md`
- [x] Simulador de IA que muestre éxito, rechazo, demora, caída y baja confianza, para los tests y para mostrar las fallas. No reemplaza a Ollama: los dos quedan detrás del mismo puerto (R8) — Responsable: Guillermo — Feature: `features/stage-4-ai-simulator.md`
- [x] Registrar y consultar una tirada: validaciones con adaptadores en memoria de batallas y habilitación, outbox y `operations` en la misma transacción, y un test de los 500 ms (F6, R1, R6) — Responsable: Guillermo — Feature: `features/stage-4-register-roll.md`
- [x] Proceso del outbox que pasa los avisos a Redis, sin perder tiradas si Redis está caído (R2, R3) — Responsable: Guillermo — Feature: `features/stage-4-roll-queue.md`
- [x] Adaptador de Ollama con la rúbrica, los ejemplos sintéticos, el JSON fijo y temperatura 0, y un test de consistencia (R9) — Responsable: Guillermo — Feature: `features/stage-4-ai-evaluation.md`
- [x] Worker de evaluación: llamada a la IA con timeout, reintentos y circuit breaker, validación de la respuesta, guardado solo si la tirada sigue pendiente (con un test del mismo aviso dos veces), baja confianza a revisión y rechazo de lo que no es una acción concreta (F7, R3, R4) — Responsable: Guillermo — Feature: `features/stage-4-ai-evaluation.md`
- [x] Mínimo de confianza configurable por el Administrador (F7) — Responsable: Guillermo — Feature: `features/stage-4-ai-evaluation.md`
- [x] Moderación: lista de tiradas pendientes de revisión, clasificar o rechazar, y registro en `operations` (F17, R6) — Responsable: Guillermo — Feature: `features/stage-4-moderation.md`
- [x] Datos de la demo de la etapa y requests de Bruno ordenados para correrla de punta a punta. La demo usa las dos IAs, cada una para lo suyo: Ollama para evaluar las tiradas y el simulador para mostrar las fallas — Responsable: Guillermo — Feature: `features/stage-4-register-roll.md`

## Terminada cuando

- [x] Todos los requisitos de la etapa cumplen la definición de terminado de AGENTS.md.
- [x] La demo de la etapa corre de punta a punta en Bruno.
- [x] Un integrante la revisó y la puede explicar.

## Notas de cierre

### Qué cambió respecto al plan

- Federico revisa la etapa completa en el PR de la línea IA a `develop`.
- Las 11 tareas usaron cinco features: las tareas 1, 3 y 6 comparten `features/stage-4-roll-queue.md`; las 2, 7, 8 y 9, `features/stage-4-ai-evaluation.md`; y la 11 usó la de registrar tirada, `features/stage-4-register-roll.md`.
- Las batallas y la habilitación son adaptadores en memoria detrás de un puerto de `aura-rolls`, porque las etapas 2 y 3 son de otra línea. Se conectan en la convergencia.
- Se sumaron piezas que el plan no tenía:
  - el código de control y de servidor que comparten los simuladores de autenticación y de IA, extraído a una pieza común;
  - el worker verifica al arrancar que Ollama tenga el modelo, y lo registra como `error` si no lo tiene;
  - las respuestas inválidas de la IA se guardan en su propia tabla append-only, y el moderador las ve junto a la última evaluación;
  - `protectHistory`, en `src/platform/database/migration.ts`, para que cada tabla de historia agregue su trigger igual;
  - un moderador no puede moderar tiradas de batallas en las que juega (D3 de `features/stage-4-moderation.md`), con `battlesOf` en el puerto de batallas;
  - el rechazo del moderador lleva un motivo obligatorio;
  - el worker se cambia entre Ollama y el simulador con PM2 (`npm run pm2:ai-ollama` y `npm run pm2:ai-simulator`);
  - `npm run api-test` corre la colección en dos tramos: el primero con Ollama y el segundo con el simulador, para las fallas de la IA y la moderación. Al terminar, el worker vuelve a Ollama aunque falle;
  - un helper de Bruno, `bruno/lib/wait-for-rolls.js`, para esperar a que el worker evalúe las tiradas.
- R1 se cubre en el registro: el test manda 200 tiradas y cada una tarda menos de 500 ms. Las 200 evaluaciones por minuto con Ollama en CPU no se alcanzan, y se miden en la etapa 9.

### Qué quedó pendiente

Está en `TODO.md`:

- en la convergencia, reemplazar las batallas en memoria por un adaptador de `battles` que también responda `battlesOf`, y habilitar al farmeador de demo por la CNA;
- en la etapa 9, medir R1 con Ollama (GPU, más workers y `OLLAMA_NUM_PARALLEL`) y los reenvíos del relay del outbox;
- revisar el chequeo del modelo de Ollama si se borra con el worker andando;
- decidir qué hacer con un aviso de `roll-registered` sin `rollId`;
- antes del video, partir de una base limpia, porque cada corrida deja en revisión una tirada que nadie modera;
- unificar los tiempos de las llamadas externas, o dejar escrito por qué son distintos.

### Qué aprendimos

Aprendimos a usar un outbox en Postgres para no perder tiradas, guardar la tirada y el aviso en la misma transacción, y que un proceso aparte lo pase a Redis. También a usar BullMQ, que trae resueltos los reintentos con backoff, y a evitar que un aviso repetido se procese dos veces con un UPDATE condicional, que es también lo que hace que gane el primer moderador. Aprendimos a correr un modelo local con Ollama y a que evalúe de forma consistente con una rúbrica, ejemplos sintéticos, temperatura 0 y un JSON fijo que se valida, y que una IA puede responder cualquier cosa, así que su respuesta se trata como un dato externo. Que con PM2 se puede cambiar la configuración de un proceso sin tocar el .env, y que Bruno también sirve para probar procesos asíncronos, esperando a que el worker termine.
