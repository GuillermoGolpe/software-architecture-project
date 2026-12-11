# Feature: Medir el atraso de los rankings

- **Etapa:** 6
- **Responsable:** Federico (traspaso de Felipe)
- **Requisitos:** R7 (el "atraso de rankings", una de las métricas mínimas). La etapa 9 la suma al dashboard y marca R7 (ADR-0009).

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

El agente le mostró a Federico los dos atrasos que el dashboard ya mide: el "Tiempo de evaluación (p95)" (cuánto tardó cada tirada, por ejemplo desde el registro hasta el resultado de la IA) y las "Tiradas pendientes" (cuántas esperan ahora). Para el atraso de rankings, el equivalente del primero es medir cada evento desde que se publica el aviso "tirada evaluada" hasta que el evento está guardado, y el del segundo, cuántas tiradas evaluadas esperan su evento o cuánto lleva esperando la más vieja. Federico respondió todo el cuestionario con una frase: "las dos, y cualquier cosa nos fijamos is alguna no sirve, y la quitamos."

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   las dos, y cualquier cosa nos fijamos is alguna no sirve, y la quitamos.
2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   Ver la respuesta 1.
3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Sin respuesta propia.
4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Sin respuesta propia.
5. **¿Qué dudas o alternativas consideraron?**

   Ver la respuesta 1.

## Revisión del agente

Revisada contra `requirements.md` (R7, R1, R2, R3, R4, R8, F7, F9, F10, F11, F12, F16, F17, F18), `criteria.md` ("Consultas y rankings" y "Seguridad y observabilidad"), ADR-0001, ADR-0005, ADR-0009, ADR-0013, ADR-0014 y ADR-0016, y `features/stage-9-metrics.md`, con el `requirements-analyst`. Las dos métricas cubren lo que pide la letra, que no define "atraso de rankings": lo define el ADR-0014, como lo que va del aviso "tirada evaluada" a su evento, porque la consulta no tiene atraso. Son las dos formas que el ADR-0009 ya usa para las tiradas, así que todo es implementación dentro de ese ADR. Lo que falta definir, y lo que sugiero:

1. **El histograma: cuánto tardó cada tirada evaluada en llegar al ranking.**
   - **Dónde se mide:** en el `scoring-worker`, con el puerto `ScoringMeasures` que ya tiene, y después del commit, como `auramax_aura_events_total` y `auramax_aura_event_seconds` (ADR-0009, punto 3; ADR-0013).
   - **Desde cuándo:** desde el `created_at` del aviso en el outbox. Incluye la espera en el outbox, en la cola y en los reintentos, que es el atraso real que ve un usuario. `sent_at` dejaría afuera la espera en el outbox.
   - **Cómo se obtiene:** hoy el worker no conoce el `created_at`, porque el aviso solo trae `id`, `type` y `payload`. Sugiero que `closeNotice` de `platform/queue/outbox.ts`, que ya cierra el aviso en la transacción del evento, devuelva cuánto esperó, calculado en SQL (`RETURNING` sobre `now() - created_at`). Así no entra la diferencia de relojes entre la base y el proceso. `evaluation`, que también lo usa, ignora el valor.
   - **Avisos repetidos (R4):** solo se mide si se creó el evento. Un aviso repetido no suma una espera falsa.
   - **Nombre:** una métrica aparte, `ranking_lag_seconds`, para no mezclarla con `aura_event_seconds`, que mide solo el procesamiento. Con buckets como los del tiempo de evaluación, que van de 0,1 s a 2 horas, porque en un pico o con el worker caído la espera puede durar minutos.
2. **El estado: cuánto está esperando ahora.**
   - **Qué cuenta:** los avisos "tirada evaluada" abiertos, y cuánto lleva el más viejo. Avisos y no tiradas, porque con Second Chance una tirada puede tener dos (ADR-0016). Una tirada rechazada no publica aviso, así que no cuenta.
   - **Dónde:** la tabla `outbox` es de `platform/` (ADR-0001), así que la consulta va en `platform/queue/` y recibe el tipo de aviso, como `registerQueueStates`. La registra solo el `outbox-relay`, que es el único que expone estados (ADR-0009, punto 4). El índice `outbox_open` ya sirve para contar y para encontrar el más viejo.
   - **Nombres:** `rolls_awaiting_score` (cuántos) y `ranking_lag_oldest_seconds` (el más viejo).
3. **Lo que no tiene atraso.** Las compensaciones de una impugnación (F18) y la de Second Chance (F16) no pasan por el outbox: se guardan en la transacción del pedido, así que no se miden. Los Aura Moments se guardan con el evento (F11), así que tampoco suman atraso.
4. **Choca con la etapa 8 en `generate-event.ts`.** La medición va en el `scoring-worker`, en `generate-event.ts`, que la etapa 8 también cambia. Sugiero implementarla cuando la etapa 8 esté en `develop`, como la carga de F11, para no resolver el mismo conflicto dos veces. La parte de `platform/queue/` (`closeNotice` y la consulta del estado) no choca y se puede hacer ahora.
5. **El panel de Grafana.** El plan lo deja para la etapa 9, que es la otra línea de Federico. `test/unit/lint/metrics-dashboard.test.ts` solo exige que lo que use el dashboard exista en el código, así que esta feature puede ir sin panel. Para mostrar la métrica en la demo, conviene sumarlo en la etapa 9 junto con los paneles de eventos procesados y pagos pendientes (`TODO.md`).
6. **Pruebas (R8).**
   - Unitarios: las medidas con el adaptador de métricas en memoria, y `generate-event` mide la espera solo si creó el evento.
   - Integración contra Postgres: `closeNotice` devuelve la espera, y nada si el aviso ya estaba cerrado; la consulta del estado cuenta los avisos abiertos de un tipo y la antigüedad del más viejo.
7. **La demo.**
   - Con `pm2 stop scoring-worker` y unas tiradas evaluadas, el estado crece; con `pm2 start`, baja, y el histograma muestra cuánto esperaron. Es la misma demo que "el worker caído" de la etapa 4.
   - Con la IA caída, el atraso de rankings no crece, porque la tirada todavía no fue evaluada: lo que crece son las tiradas que esperan a la IA. Muestra que `scoring` no depende de la IA (R3).
   - En el pico de k6 (R2), muestra si el `scoring-worker` da abasto.
8. **"Si alguna no sirve, la quitamos".** Se decide después de verlas en Grafana con el pico de k6, en la etapa 9.
9. **`TODO.md`.** El ítem de R7 de la etapa 6 dice "con la etapa 9" y "los rankings se leen al consultar", y está desactualizado: los rankings se mantienen actualizados (ADR-0014). Se corrige en el commit de esta feature.

## Acuerdo

Lo que se implementa, después de revisar la idea entre los dos. Si incluye una decisión de arquitectura, va el ADR.

La idea de Federico con los ajustes de la revisión. No hay ADR nuevo: las dos métricas siguen las dos formas del ADR-0009 (lo que pasa se mide en el proceso, y los estados se cuentan en Postgres cuando Prometheus consulta), y el atraso es el que define el ADR-0014.

1. **`ranking_lag_seconds`, histograma.** Cuánto tardó cada tirada evaluada en llegar al ranking: desde el `created_at` del aviso "tirada evaluada" en el outbox hasta que el `scoring-worker` guarda su evento. Lo mide el `scoring-worker` con `ScoringMeasures`, después del commit y solo si creó el evento (R4). Buckets de 0,1 s a 2 horas, como el tiempo de evaluación.
2. **`closeNotice` devuelve la espera.** La función de `platform/queue/outbox.ts` devuelve los segundos desde el `created_at` del aviso, calculados en SQL, o nada si el aviso ya estaba cerrado. `evaluation` ignora el valor.
3. **`rolls_awaiting_score` y `ranking_lag_oldest_seconds`, estados.** Cuántos avisos "tirada evaluada" están abiertos y cuántos segundos lleva el más viejo (0 si no hay ninguno). La consulta va en `platform/queue/` y recibe el tipo de aviso. La registra solo el `outbox-relay`, con `ROLL_EVALUATED_NOTICE`, como `registerQueueStates`.
4. **El orden de trabajo.** Ahora, en esta rama: `closeNotice` con su espera y los dos estados, con sus tests. Cuando la etapa 8 esté en `develop`: el histograma en `generate-event.ts` y `ScoringMeasures`, con sus tests.
5. **El panel de Grafana** lo suma la etapa 9 (línea de Federico), junto con los de eventos procesados y pagos pendientes. Después de verlas con el pico de k6 se decide si alguna no sirve y se quita.
6. **Pruebas.** Integración contra Postgres: `closeNotice` devuelve la espera, y nada si ya estaba cerrado; los estados cuentan los avisos abiertos de un tipo y la antigüedad del más viejo, sin contar los cerrados ni los de otro tipo. Los dos estados se prueban con `registerRankingLagStates` contra Postgres: el `outbox-relay` no tiene tests propios, como pasa con las tiradas pendientes, y Federico confirmó que alcanza. Con el histograma: `generate-event` mide la espera solo si creó el evento.
7. **`TODO.md`.** Se corrige el ítem de R7 de la etapa 6, que estaba desactualizado.

**Cambio posterior (etapa 9):** al juntar esta línea con la de la etapa 9, los estados del punto 3 repetían lo que `platform/queue/` ya contaba del outbox. Con el ok de Federico quedó una sola forma: `auramax_outbox_open` y `auramax_outbox_oldest_open_seconds`, por tipo de aviso, y el histograma del punto 1 sin cambios (`features/stage-9-metrics.md`, "Unificación con la etapa 6").
