# Feature: Métricas con Prometheus y Grafana

- **Etapa:** 9, en parte (línea Observabilidad, `feature/line-observability`)
- **Responsable:** Federico
- **Requisitos:** R7 (parte), R1, R3, R8. Decisión de arquitectura: ADR-0009 (aceptado). Cubre las tareas 2 a 4 de `plan.md`: la interfaz `platform/metrics`, Prometheus y Grafana, los hechos en memoria y los estados desde Postgres.

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   Resuelve el problema de observabilidad, que queremos observar varias métricas del sistema, al menos a nivel de aplicación.  Queremos ver varias gráficas, como compras, tiradas, análisis de ia que funcionaron, y los que tuvieron que pasar a moderador. Esto en general con el resto del sistema también. Tambien queremos correr simulaciones de carga con k6.
2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   Las métricas se registran en Prometheus, y se consumen de grafana para graficarlas. Tenemos una API expuesta de /metricas para que Prometheus la consuma.
3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Prometheus se puede caer, se pueden enviar métricas repetidas por re intentos o fallas externas.
4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Se puede probar verificando el contenido de Prometheus y la API expuesta de forma automatizada con bruno. También probamos los gráficos de grafana manualmente porque estos están hechos para analizar de forma humana.
5. **¿Qué dudas o alternativas consideraron?**

   Tengo dudas de si analizar métricas de infraestructura, como vemos los tiempos de respuesta, en especial con cosas que usan las colas de bullmq.

## Revisión del agente

Qué falta o choca con `requirements.md`, `criteria.md` o los ADRs, y qué cambios sugiere, cada uno con su motivo.

Revisado contra `assignment.md`, `requirements.md`, `criteria.md` ("Seguridad y observabilidad") y el ADR-0009. Los requisitos que tocan la pieza salen del `requirements-analyst` que se corrió para la propuesta del ADR-0009 (R7, R1, R2, R3, R8, F6, F7, F17, y más adelante F9, F10, F14, F15, F11 y F12).

1. **Un `/metrics` por proceso, no uno solo de la API.** La idea habla de "una API expuesta de /metricas". Pero las tiradas se registran en la API y se evalúan en el `evaluation-worker`, y los estados los expone el `outbox-relay` (ADR-0009, puntos 4 y 5). Si solo la API expone métricas, no se ven las evaluaciones ni los tiempos de la IA. Cada proceso expone el suyo en su propio puerto. La ruta se llama `/metrics`, que es la convención de Prometheus, y el código va en inglés (AGENTS.md).
2. **Métricas repetidas por reintentos: se cuentan donde el cambio queda confirmado.** Prometheus consulta los contadores (pull): leerlos dos veces no los duplica. El riesgo real es contar dos veces el mismo hecho, y se evita contando después del commit y solo cuando el cambio ocurrió:
   - una tirada **registrada** se cuenta con el `201`, no con el `200` del pedido repetido con la misma `Idempotency-Key` (R4);
   - una tirada **evaluada, a revisión o rechazada** se cuenta solo si el `UPDATE` condicional la sacó de pendiente (la segunda barrera del ADR-0005). Un aviso repetido no la vuelve a contar;
   - las **llamadas a servicios externos** se cuentan una vez por llamada, con su resultado (`success`, `failure` o `circuit-open`), y los intentos aparte, como ya los registra el log del ADR-0003.
3. **Prometheus caído no afecta al sistema.** Como Prometheus es el que consulta, si se cae los procesos siguen igual y solo se pierde la medición de ese rato. Vale la pena decirlo en la demo de R3.
4. **Las compras se suman en la etapa 7.** La idea las nombra, pero los pagos son de la línea de Felipe. La interfaz queda lista para que las registre ahí (`TODO.md` ya tiene el aviso).
5. **Pruebas.** Además de Bruno, el ADR-0009 pide un adaptador en memoria para que cada métrica tenga su test unitario sin Prometheus (R8):
   - tests unitarios de cada métrica con el adaptador en memoria, incluidos los casos repetidos del punto 2;
   - un test de integración de los estados contados en Postgres;
   - en Bruno, un request a cada `/metrics` con asserts sobre los nombres de las métricas. Si se quiere probar "el contenido de Prometheus", un request a su API de consulta (`/api/v1/query`) después de generar tiradas, que sirve también para la demo.
6. **k6 va en su propia feature** (`features/stage-9-load-tests.md`, tarea 5 del plan). Esta feature deja Prometheus listo para recibir sus métricas.
7. **Sobre la duda de las métricas de infraestructura.** Tres opciones, de menor a mayor costo, para que elijas:
   - **Métricas del proceso** (CPU, memoria, event loop, recolector de basura): `prom-client` las da con una llamada (`collectDefaultMetrics`), sin código propio. Ayudan a ver si un pico (R2) satura un proceso.
   - **Tiempo de respuesta de la API**, como histograma por ruta y status. El middleware de logs ya mide `durationMs` de cada pedido, así que es sumar una línea ahí. Deja ver en Grafana los 500 ms de R1 bajo carga, que es lo que la letra pide demostrar.
   - **La cola de BullMQ**: cuántos jobs esperan, cuántos se procesan y cuántos fallaron. Sale de BullMQ (Redis), no de Postgres, así que agrega una fuente de estados que el ADR-0009 no nombra. Pero el tiempo en la cola ya se ve sin esto: es la diferencia entre el tiempo total y el de la llamada a la IA, los dos histogramas del ADR. Y las tiradas pendientes en Postgres ya muestran el atraso.

   Recomiendo las dos primeras, porque cuestan poco y ayudan a demostrar R1 y R2. La tercera la dejaría afuera, salvo que quieras ver la cola en sí: en ese caso hay que corregir el ADR-0009 para nombrarla.

## Acuerdo

Lo que se implementa, después de revisar la idea entre los dos. Si incluye una decisión de arquitectura, va el ADR.

Federico estuvo de acuerdo con la revisión. La arquitectura es la del ADR-0009. Se implementa:

1. **Interfaz `src/platform/metrics/`**, único lugar que importa `prom-client` (lo verifica `dependency-cruiser`), con dos adaptadores: `prom-client` y en memoria para los tests. Permite contadores e histogramas con etiquetas, y métricas de estado que se calculan al consultar.
2. **Un `/metrics` por proceso**, en su propio puerto: la API (una por instancia de PM2), el `evaluation-worker` y el `outbox-relay`. Prometheus los consulta; si Prometheus se cae, el sistema sigue igual.
3. **Hechos, contados donde el cambio queda confirmado** (no se duplican por reintentos):
   - tiradas por tipo: registrada (con el `201`, no con el `200` del pedido repetido), evaluada, a revisión, rechazada por la IA, y clasificada o rechazada por el Moderador;
   - tiempo de evaluación por tipo: la llamada a la IA, el total desde el registro hasta el resultado de la IA, y la espera en revisión hasta la decisión del Moderador. Para medirla, `aura_rolls` guarda `in_review_since` (decisión de Federico, la opción 1 frente a medir desde el registro);
   - llamadas a servicios externos por servicio y resultado (una por llamada), con su duración, desde el componente del ADR-0003;
   - tiempo de respuesta de la API por ruta y status (desde el middleware de logs), para ver los 500 ms de R1 bajo carga;
   - las métricas del proceso que da `prom-client` (CPU, memoria, event loop).
4. **Estados, calculados al consultar y solo en el `outbox-relay`:**
   - tiradas pendientes, separadas entre las que esperan a la IA y las que esperan al Moderador, con la consulta que aporta `aura-rolls`;
   - **la cola de BullMQ**, por cola (una por tipo de aviso) y por estado (en espera, activos, demorados, fallados), desde `platform/queue/`. Decisión de Federico: amplía los estados del ADR-0009 a Redis sin cambiar su principio (se calculan al consultar, en un solo proceso), así que se registra acá y no en un ADR nuevo.
5. **Prometheus y Grafana en Docker Compose**, con versiones fijas, el receptor de remote write para k6, y la fuente de datos y el dashboard versionados en el repo.
6. **Pruebas:** tests unitarios de cada métrica con el adaptador en memoria (incluidos los casos repetidos), un test de integración de los estados, y requests de Bruno a cada `/metrics` y a la API de consulta de Prometheus.
7. Las compras, los eventos procesados y el atraso de rankings los suman las etapas 7, 5 y 6 en la misma interfaz. k6 va en `features/stage-9-load-tests.md`.

### Nombres de las métricas

Los usa el dashboard (`monitoring/grafana/dashboards/auramax.json`), y un test (`test/unit/lint/metrics-dashboard.test.ts`) verifica que existan en el código:

| Métrica | Etiquetas | Proceso |
|---|---|---|
| `auramax_rolls_registered_total` | | API |
| `auramax_rolls_resolved_total` | `type`: `evaluated`, `in_review`, `rejected_by_ai`, `classified`, `rejected_by_moderator` | worker (IA) y API (Moderador) |
| `auramax_evaluation_seconds` | `type`: `ai_call`, `registration_to_ai_result`, `review_to_moderation` | worker y API |
| `auramax_external_calls_total` / `auramax_external_call_seconds` | `service`, `outcome` / `service` | todos |
| `auramax_http_request_seconds` | `method`, `route`, `status` | API |
| `auramax_rolls_pending` | `waiting`: `ai`, `moderator` | relay |
| `auramax_queue_jobs` | `queue`, `state` | relay |
| `auramax_purchases_pending` | | relay |
| `auramax_outbox_oldest_open_seconds` | `type`: `roll-registered`, `roll-evaluated` | relay |
| `auramax_outbox_open` | `type`: `roll-registered`, `roll-evaluated` | relay |
| `auramax_aura_events_total` | `outcome`: `created`, `repeated`; `rule`: `matched`, `none` | scoring-worker |
| `auramax_aura_event_seconds` | | scoring-worker |
| `auramax_ranking_lag_seconds` | | scoring-worker |
| `auramax_process_*`, `auramax_nodejs_*` | | todos (prom-client) |

### Segunda parte (etapa 9)

Las métricas de R7 que faltaban siguen esta misma idea y este acuerdo (punto 7), sin cuestionario nuevo: Federico pidió inferirlas de acá. Cada una se ve separada por tipo.

- **Eventos procesados:** la métrica ya la registraba el `scoring-worker` (etapa 5, ADR-0013). Se sumaron dos paneles:
  - eventos por minuto, por resultado (`created` o `repeated`) y regla (`matched` o `none`);
  - el tiempo de procesar cada aviso hasta su evento (p95).

  Bruno suma el `/metrics` del `scoring-worker` (`bruno/metrics/scoring-metrics.bru`), y el request de Prometheus espera los cuatro procesos.
- **Sin paneles de restas por minuto:** el panel "registradas menos resueltas por la IA" mostraba la diferencia por minuto, con `rate`, que tolera los reinicios, y Federico quería ver cuánto se acumula. El acumulado, restando los totales de dos procesos, sí se rompe: cada contador vuelve a cero cuando su proceso se reinicia, y la demo reinicia el worker al pasar del simulador a Ollama. Por eso se borró, y no se sumó "evaluadas menos eventos creados". Esas diferencias ya se ven acumuladas y contadas en un solo lugar: registradas menos resueltas por la IA son las que esperan a la IA, en "Tiradas pendientes" (Postgres), y evaluadas menos eventos son los avisos en espera de la cola `roll-evaluated`, en "Cola de BullMQ".

  Así se sigue cumpliendo lo que pide el criterio ("graficar la diferencia entre ambas") y el punto 3 del ADR-0009: las etiquetas por tipo no cambian, y la diferencia que interesa se grafica como total y no por minuto.
- **Pagos pendientes:** las compras en `PENDING`, que esperan la confirmación de la pasarela (F14, F15). Es un estado, como las tiradas pendientes: la consulta la aporta `skills` (`registerPurchaseStates`), el `outbox-relay` la registra y se cuenta en Postgres cuando Prometheus consulta. Va en un solo número, sin separar por tipo: lo que sigue a un pago pendiente ya se ve en otros paneles (los errores de `payments` en "Errores por servicio externo"). Lo prueba un test de integración con schema propio, y Bruno lo busca en el `/metrics` del relay.
- **Atraso de rankings:** con el ADR-0014 los rankings cambian en la transacción que crea el evento y cierra el aviso "tirada evaluada", así que el atraso es lo que espera ese aviso. Federico eligió, con `propose-decision`, medirlo como un estado (ADR-0009, punto 4) y no como un hecho en el `scoring-worker`: la edad del aviso abierto más viejo de cada tipo, contada en el outbox cuando Prometheus consulta. Un histograma en el worker no muestra nada si el worker está caído, que es justo cuando el atraso crece (R2, R3); el estado lo ve, a cambio de la resolución del scrape (15 s), y el criterio espera un atraso de cero. Vive en `platform/queue/`, junto a la cola de BullMQ, porque el outbox es de `platform/`, y no toca ningún módulo. El panel "Atraso de rankings y de la IA" muestra los dos tipos: `roll-evaluated` es el atraso de rankings y `roll-registered` el de la IA. Lo prueba un test de integración con schema propio, y Bruno lo busca en el `/metrics` del relay. Las compensaciones de F18 que no pasen por el outbox no tienen atraso (etapa 8).
- **Diseño del dashboard:** Federico eligió un solo dashboard con filas, y no separarlo en varios, para mostrarlo entero en el video. Arriba, "Ahora" muestra en grande las tiradas que esperan a la IA y al Moderador, los pagos pendientes, el atraso de rankings y el atraso de la IA (el tipo `roll-registered` de la misma métrica, que Federico pidió sumar; también va con el de rankings en el panel "Atraso de rankings y de la IA"), en verde, amarillo o rojo según un umbral: tiradas que esperan a la IA, amarillo desde 50 y rojo desde 500; al Moderador, 10 y 50; pagos pendientes, 1 y 10; atraso de rankings, 5 s y 30 s; atraso de la IA, 60 s y 600 s. Los propuso el agente para la demo: los de rankings, a partir del criterio de que el atraso esperado es cero; los de la IA, más altos, porque cada evaluación tarda segundos y con Ollama en CPU la IA se atrasa en un pico normal. Siguen las filas "R7", "Servicios externos (R3)" y "Carga y procesos (R1, R2)", plegada. Cada serie de valores fijos (los tipos, los servicios y las colas) se muestra en español con un color fijo por tipo; las rutas de la API y los procesos se muestran como vienen, sin cambiar las métricas, y dos marcas sobre todas las gráficas muestran cuándo k6 genera carga y cuándo fallan los servicios externos. El test del dashboard también lee los paneles de la fila plegada y las marcas.

### Unificación con la etapa 6

La etapa 6 sumó tres métricas para el atraso de los rankings (`features/stage-6-ranking-lag.md`). Al juntar las líneas, dos repetían lo que `platform/queue/` ya contaba del outbox, así que quedó una sola forma (regla 5 de `AGENTS.md`), con el ok de Federico:

- `auramax_ranking_lag_oldest_seconds` era `auramax_outbox_oldest_open_seconds{type="roll-evaluated"}`: se sacó.
- `auramax_rolls_awaiting_score` pasó a `platform/queue/` como `auramax_outbox_open`, la cantidad de avisos abiertos de cada tipo. `registerOutboxStates` registra los dos estados, que usan la misma consulta, una vez cada uno por scrape. Cuenta avisos y no tiradas: Second Chance le da a una tirada un segundo aviso (ADR-0016).
- `auramax_ranking_lag_seconds`, el histograma de cuánto tardó cada tirada en llegar al ranking, queda en el `scoring-worker`.

En el dashboard, el panel "Tiradas pendientes" suma las tiradas evaluadas que esperan su evento, y "Atraso de rankings y de la IA" suma el p95 del histograma.

### Second Chance y el tiempo hasta el resultado de la IA

El ADR-0016 dejó un riesgo para esta etapa: `registration_to_ai_result` se medía desde `registered_at` de la tirada, así que una tirada que Second Chance manda de nuevo a la IA sumaba todo el tiempo entre el registro y el pedido, y el p95 del panel saltaba. Federico eligió medirlo desde el aviso, entre tres opciones: desde el aviso, no medir las reevaluaciones, o explicarlo en el panel. `closeNotice` de `platform/queue/outbox.ts` ya devolvía cuánto esperó cada aviso, calculado por Postgres, y `scoring` lo usa para el atraso de los rankings. Ahora `evaluation` lo usa igual. El aviso de una tirada nueva se publica en la transacción del registro, así que para ella el valor no cambia; en una Second Chance, cuenta desde que se pidió.
