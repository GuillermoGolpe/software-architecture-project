# Feature: Desacople de la recepción y la evaluación de tiradas

- **Etapa:** 4
- **Responsable:** Guillermo
- **Requisitos:** F6, F7, F9, R1, R2, R3 (parte), R4 (parte). Cubre las tareas 1 (ADR-0005), 3 (Redis, BullMQ y PM2) y 6 (proceso del outbox) de `plan.md`. Decisión: ADR-0005.

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   Registrar una tirada sin esperar a la IA. La tirada se acepta cuando queda guardada en Postgres como pendiente y se responde con su id, el resultado se consulta después.

2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   La tirada y su aviso se guardan juntos en Postgres (outbox), otro proceso pasa los avisos a una cola en Redis con BullMQ, que trae los reintentos y el reparto entre workers. Los workers sacan las tiradas de la cola y las mandan a evaluar, en los picos se sigue aceptando igual y si hace falta se suman workers con PM2.

3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Si se cae Redis, los avisos quedan en el outbox y no se pierden tiradas. En un pico la IA es el cuello de botella y la evaluación se atrasa. El aviso de la cola puede llegar repetido si se cae el outbox o un worker a la mitad, y si la tirada ya fue procesada el segundo aviso se ignora.

4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Con tests de integración contra Postgres y Redis reales: una tirada aceptada con Redis caído se encola cuando Redis vuelve, y el mismo aviso mandado dos veces se evalúa una sola vez. El registro se prueba con el límite de 500 ms. En la demo se registra una tirada desde Bruno, se apaga Redis o el worker, se siguen registrando tiradas y al levantarlo se ve que se evalúan todas.

5. **¿Qué dudas o alternativas consideraron?**

   Cómo le llega la tirada evaluada a la etapa 5, que es de Felipe. Dejo una versión preliminar, y si el ya lo hizo y lo hizo distinto entonces despues hacemos un refactor. Cuando una tirada queda evaluada, por la IA o por un moderador, en la misma transacción se guarda otro aviso en el outbox, y la etapa 5 lo consume desde su cola. Así se usa un solo mecanismo para todo lo asíncrono, y si falla el puntaje no se pierde la evaluación ni se vuelve a llamar a la IA.

## Revisión del agente

Qué falta o choca con `requirements.md`, `criteria.md` o los ADRs, y qué cambios sugiere, cada uno con su motivo.

Revisada con el subagente `requirements-analyst` contra `requirements.md`, `criteria.md`, `patterns.md` y los ADRs 0001 a 0004. La idea no choca con nada: Redis con BullMQ, el outbox y PM2 ya están en el criterio. Hay cinco decisiones que el criterio no dice y que entran en ADR-0005.

### D1. Dónde viven el outbox y la cola

La cola no tiene reglas de negocio, así que encaja en `platform/` según la regla 2 de ADR-0001. La tirada es de `aura-rolls`, y la evaluación de `evaluation`.

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Genérico en `platform/` | Una tabla `outbox` con el tipo de aviso y su contenido, y un módulo `platform/queue/` que la escribe dentro de la transacción del módulo y la pasa a BullMQ. Los módulos solo dicen "publicá este aviso" | Una sola forma de publicar para la etapa 4, la 5 y la 6 (regla 5). Ningún módulo importa BullMQ | `platform/` tiene que quedar sin reglas de negocio: solo mueve avisos, no sabe qué son |
| B. Cada módulo con su outbox | `aura-rolls` tiene su tabla de avisos y su propio relay | Cada módulo es dueño de todo lo suyo | El mismo mecanismo repetido en cada módulo que publique (etapa 5 y 6) |
| C. El estado de la tirada como outbox | Sin tabla aparte: el relay busca tiradas `pending` sin encolar | Una tabla menos | Solo sirve para tiradas. La etapa 5 necesitaría otro mecanismo |

**Elegida: A.** Es lo que ya dice ADR-0001, y deja el mismo camino para publicar la tirada evaluada (D4).

### D2. Cuándo se da por cerrado un aviso del outbox

El riesgo: el relay pasa el aviso a Redis, lo marca como enviado, y Redis se cae antes de guardarlo en disco. La tirada queda pendiente para siempre, y eso es perder una tirada aceptada (R2).

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Se cierra al pasarlo a Redis | El relay lo borra o lo marca apenas BullMQ confirma | Lo más simple | Depende de que Redis no pierda nada. Con persistencia AOF cada segundo se puede perder hasta un segundo de avisos |
| B. Se cierra cuando la tirada queda evaluada | El relay lo marca como enviado, pero el aviso se cierra en la misma transacción que guarda la evaluación. Si sigue abierto después de un tiempo, el relay lo vuelve a mandar | No se pierde nada aunque Redis se caiga y pierda datos | Un aviso abierto se reenvía mientras la IA esté caída mucho tiempo. Lo frena D3 |
| C. Sin relay: Postgres despierta al relay | `LISTEN/NOTIFY` de Postgres en vez de consultar cada tanto | Menos latencia | Si el relay está caído, el aviso se pierde y hace falta consultar igual. Suma un mecanismo |

**Elegida: B.** Es la única que no pierde tiradas aunque Redis pierda datos. El relay consulta con `FOR UPDATE SKIP LOCKED`, así pueden correr dos sin mandar el mismo aviso a la vez.

### D3. Qué frena un aviso repetido

El criterio ya dice que se guarda la evaluación solo si la tirada sigue pendiente. Falta decidir si BullMQ también frena.

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Solo el UPDATE condicional | El worker guarda con `UPDATE ... WHERE status = 'pending'`. Si no actualiza nada, ignora el aviso | Una sola barrera, en Postgres (ADR-0002) | Con D2.B y la IA caída, se llenaría la cola de copias del mismo aviso, y cada una llamaría a la IA |
| B. El id del job es el id del aviso, más el UPDATE condicional | BullMQ no agrega un job con un id que ya tiene. El UPDATE sigue siendo la garantía | No se llama dos veces a la IA por el mismo aviso mientras el job exista. La garantía sigue en Postgres | Dos lugares que hacen algo parecido. Hay que explicar que BullMQ ahorra trabajo y Postgres garantiza |
| C. El id del job es el id de la tirada, más el UPDATE condicional | Igual que B, pero con la tirada como id | Igual que B | Solo sirve para avisos de tiradas, y el outbox es genérico |

**Elegida: B.** Sin el id del job, D2.B satura la IA justo cuando está caída. Es el id del aviso y no el de la tirada porque el outbox es genérico, y no todos los avisos son de una tirada.

### D4. Cómo se publica la tirada evaluada para la etapa 5

Lo usa la etapa 5 de Felipe (F9, F10), así que hay que avisarle antes de aceptar el ADR. Una tirada queda evaluada por la IA (F7) o por un moderador (F17), y en las dos se tiene que generar un solo evento (F9, R4).

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Otro aviso por el mismo outbox | Al guardar la evaluación, en la misma transacción se escribe el aviso "tirada evaluada". La etapa 5 lo consume desde su cola de BullMQ | El mismo mecanismo que D1 y D2. Si la etapa 5 falla, la evaluación no se pierde ni se repite. La moderación publica igual | La etapa 5 tiene que ser idempotente con el aviso repetido (ya lo pide R4 en su etapa) |
| B. La etapa 5 busca las tiradas evaluadas | Un proceso de `scoring` consulta cada tanto las tiradas evaluadas sin evento | Nada nuevo en la etapa 4 | `scoring` lee una tabla de `aura-rolls`, y eso rompe la propiedad de tablas de ADR-0001 |
| C. Llamada directa en la misma transacción | El worker llama a la interfaz pública de `scoring` antes de confirmar | El evento queda en el mismo commit que la evaluación | Si falla el puntaje, falla la evaluación y se vuelve a llamar a la IA. Acopla la etapa 4 a la 5 |

**Elegida: A** (punto 5 de la idea). Es una sola forma de comunicar los módulos de manera asíncrona, como pide ADR-0001, y si falla el puntaje no se pierde la evaluación. Quién consume el aviso lo decide Felipe en la etapa 5.

### D5. Qué procesos corre PM2

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Un proceso por rol | `api`, `outbox-relay` y `evaluation-worker`, cada uno con su punto de entrada | Si se cae el worker, se sigue aceptando tiradas. Se suman workers sin sumar servidores (criterio) | Tres procesos, cada uno con su pool de conexiones a Postgres (riesgo que deja ADR-0002) |
| B. El relay dentro de la API | `api` con el relay adentro, y `evaluation-worker` | Un proceso menos | Si se suman instancias de la API, se suman relays. Una caída del relay tira la API |
| C. El relay dentro del worker | `api` y `evaluation-worker` con el relay | Un proceso menos | Sumar workers suma relays, y el relay depende del worker |

**Elegida: A.** Si se cae un proceso, los otros siguen, y se suman workers sin sumar relays. El tamaño del pool de cada proceso va en `.env` para no agotar las conexiones de Postgres.

### Otros puntos

- **Redis con persistencia AOF** en Docker Compose. Con D2.B no es la garantía, pero evita reenviar todo después de cada reinicio.
- **Lo que no es de esta feature:** los reintentos de la IA, el backoff de BullMQ y los timeouts van en ADR-0006, porque son la tolerancia a fallos del proveedor. Qué pasa al agotar los intentos quedó en ADR-0005.
- **Métricas (R7):** el largo del outbox y de la cola, y la duración de cada evaluación, se tienen que poder medir. Las tiradas pendientes se cuentan por el estado de la tirada.
- **`stages.md` no está alineado:** la etapa 4 todavía dice que el simulador muestra "respuestas duplicadas". Hay que cambiarlo igual que `plan.md` y `AGENTS.md`.
- **Dudas para la etapa 5 (Felipe):**
  - si una tirada aceptada con la batalla activa se evalúa después de que la batalla terminó, ¿suma igual? Ya estaba abierta en `stage-0-architecture-style.md`;
  - si una tirada espera mucho en la cola y cambia la versión de reglas, ¿cuál aplica? La letra dice "eventos procesados bajo su vigencia" (F8), así que parece la vigente al procesar. El aviso "tirada evaluada" lleva la tirada, la evaluación y si la hizo la IA o un moderador (R5), y la etapa 5 fija la versión al consumirlo.

## Acuerdo

Lo que se implementa, después de revisar la idea entre los dos. Si incluye una decisión de arquitectura, va el ADR.

Guillermo eligió D1.A, D2.B, D3.B y D5.A, y D4.A en su punto 5. Se registra en ADR-0005.

- **Outbox genérico en `platform/`:** una tabla `outbox` y `platform/queue/`. Los módulos publican un aviso dentro de su transacción, sin importar BullMQ.
- **Relay:** un proceso consulta los avisos sin enviar con `FOR UPDATE SKIP LOCKED` y los pasa a BullMQ. El id del job es el id del aviso.
- **Cierre del aviso:** lo cierra quien lo consume, en la misma transacción en la que guarda su resultado. Si un aviso sigue abierto después de un tiempo configurable, el relay lo vuelve a mandar. Un job que agota sus intentos se borra de Redis, así el reenvío lo vuelve a encolar.
- **Aviso repetido:** BullMQ no acepta dos jobs con el mismo id. El estado de la tirada es de `aura-rolls`, y el worker lo marca como evaluada por su interfaz pública solo si sigue pendiente; si no cambia nada, cierra el aviso igual.
- **Tirada evaluada:** al guardar la evaluación, de la IA o de un moderador, se publica el aviso "tirada evaluada" por el mismo outbox. Quién lo consume lo decide la etapa 5.
- **Procesos con PM2:** `api`, `outbox-relay` y `evaluation-worker`, con el tamaño del pool de conexiones de cada uno en `.env`.
- **Redis** en Docker Compose con persistencia AOF.
- **Se implementa en esta etapa:** la tabla `outbox`, `platform/queue/`, el relay, Redis y PM2 (tareas 3 y 6). El worker se arma en la tarea 8, con ADR-0006.
