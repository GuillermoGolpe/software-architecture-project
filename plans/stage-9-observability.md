# Plan de la etapa 9 (en parte): Métricas y base de las pruebas de carga

Se adelanta una parte de la etapa 9 en la línea Observabilidad (`feature/line-observability`, que sale de `feature/line-core`): R7 con las métricas que ya se pueden medir, y la base de R2 con k6. El resto de la etapa 9 (la demo de todas las fallas de R8 y las métricas que dependen de las etapas 5, 6 y 7) queda para la convergencia.

## Objetivo

Ver en Grafana, sobre Prometheus, las métricas de R7 que ya se pueden medir, con cada tipo por separado y su historia, y poder generar distintos tipos de carga con k6 para verlas moverse.

## Requisitos

- R7 (parte): tiradas por minuto, tiempo de evaluación, tiradas pendientes y errores por servicio externo. Faltan los eventos procesados (etapa 5), los pagos pendientes (etapa 7) y el atraso de rankings (etapa 6), que se suman a la misma interfaz. La casilla de R7 se marca en la etapa 9, cuando estén todas.
- R2 (parte): los escenarios de carga con k6. La demo del pico de 50 veces se cierra en la etapa 9.

## Criterio del equipo

De `criteria.md`, "Seguridad y observabilidad (R6, R7)":

- Las métricas se ven en Grafana, consultando a Prometheus, sin login y solo para monitoreo, con gráficas en el tiempo.
- Las tiradas por minuto, el tiempo de evaluación y las tiradas pendientes van separados por tipo (por ejemplo "tirada registrada" y "tirada aceptada"), para graficar cada tipo y la diferencia entre ellos.
- Las cargas se simulan y se prueban con k6.

De "Atributos de calidad": el registro de cada tirada siempre tarda menos de 500 ms, así que medir no puede sumarle tiempo.

## Decisiones de arquitectura

- [x] Cómo se exponen las métricas: Prometheus y Grafana, interfaz en `platform/metrics/`, hechos en memoria de cada proceso y estados contados en Postgres desde el `outbox-relay`, un puerto de `/metrics` por instancia y k6 por remote write (R7, R1, R2, R3, R8) → ADR-0009

Decisiones que quedan para Federico al implementar (detalles dentro del ADR-0009, salvo que alguna resulte de diseño):

- cómo se corre k6 (imagen en Docker Compose o binario local), dónde van los escenarios y qué tipos de carga se simulan;
- los nombres de las métricas, los puertos de `/metrics` de cada proceso y cómo se configuran en `.env`;
- el armado del dashboard de Grafana.

## Tareas

- [x] Proponer y registrar cómo se exponen las métricas (ADR-0009) — Responsable: Federico — Sin feature: se hizo con `propose-decision` a partir del criterio de Federico.
- [x] Interfaz de métricas en `src/platform/metrics/`, con un adaptador de `prom-client` y otro en memoria para los tests, y la regla de `dependency-cruiser` que deja `prom-client` solo ahí (R7, R8) — Responsable: Federico — Feature: `features/stage-9-metrics.md`
- [x] Prometheus y Grafana en Docker Compose, con versiones fijas, el receptor de remote write habilitado, y la fuente de datos y el dashboard versionados en el repo (R7) — Responsable: Federico — Feature: `features/stage-9-metrics.md`
- [x] Hechos en memoria: tiradas por tipo (registrada, evaluada, a revisión, moderada o rechazada), tiempo de evaluación por tipo (llamada a la IA, total hasta el resultado de la IA, espera del Moderador) y llamadas externas por servicio y resultado desde el componente del ADR-0003, con un `/metrics` por instancia y un request de Bruno a `/metrics` con sus asserts (R7, R1, R3) — Responsable: Federico — Feature: `features/stage-9-metrics.md`
- [x] Estados desde Postgres en el `outbox-relay`: tiradas pendientes separadas entre las que esperan a la IA y las que esperan al Moderador, con la consulta aportada por `aura-rolls` (R7) — Responsable: Federico — Feature: `features/stage-9-metrics.md`
- [x] k6: escenarios con distintos tipos de carga sobre el registro de tiradas, que mandan sus métricas a Prometheus, y un script de `npm` para correrlos (R2, R8) — Responsable: Federico — Feature: `features/stage-9-load-tests.md`

## Terminada cuando

- [x] Todos los requisitos de la etapa cumplen la definición de terminado de AGENTS.md.
- [x] La demo de la etapa corre de punta a punta: con k6 generando carga, Grafana muestra cada métrica separada por tipo.
- [x] Un integrante la revisó y la puede explicar.

## Notas de cierre

### Qué cambió respecto al plan

- La línea la empezó a planificar Federico para Guillermo, y Federico la siguió él mismo. Para registrarlo se permitió corregir un ADR aceptado en lo que no cambia la decisión (`AGENTS.md`, regla 3), y se corrigió quién implementa el ADR-0009.
- Se sumaron métricas que el plan no tenía: el tiempo de respuesta de la API por ruta (para ver los 500 ms de R1), las métricas de cada proceso (CPU, memoria y event loop) y la cola de BullMQ por cola y estado. La cola amplía los estados del ADR-0009 a Redis sin cambiar su principio; lo decidió Federico en el Acuerdo de `features/stage-9-metrics.md`.
- Para medir la espera en revisión como dice el ADR-0009, `aura_rolls` sumó la columna `in_review_since`. Como es del módulo de Guillermo, se adelantó a `develop` en el PR #32.
- Prometheus y Grafana corren con `network_mode: host`, así los `/metrics` escuchan solo en `127.0.0.1`; y usan los puertos 9095 y 3005 porque en la máquina de Federico el 9090 y el 3000 ya estaban ocupados.
- Las métricas de las tiradas quedaron en dos contadores, `rolls_registered_total` (API) y `rolls_resolved_total` (worker y Moderador), y no en uno solo, porque cada proceso tiene su propio registro.
- k6 corre con la imagen de Docker Compose (perfil `load`), con los scripts en `load/`, fuera del lint y de Jest como `demo/`. El pico se probó con el simulador de IA y la carga normal corta (`demo.js`) con Ollama.

### Qué quedó pendiente

Está en `TODO.md`:

- avisarle a Guillermo que la línea la siguió Federico y que `aura_rolls` tiene la columna nueva;
- avisarle a Felipe que las etapas 5, 6 y 7 registran sus métricas (eventos procesados, atraso de rankings y pagos pendientes) en `platform/metrics/`;
- decidir cómo la IA da abasto con 200 tiradas por minuto: con Ollama en CPU evalúa unas 9 por minuto (GPU, más workers o un modelo más chico, ADR-0006). Está en el ítem de Ollama en CPU;
- `network_mode: host` en Docker Desktop (Mac y Windows);
- la slide de R2, R7 y R8 en `feature/demo`;
- mergear la línea Observabilidad a `develop`.

### Qué aprendimos

Aprendimos poco, porque ya trabajamos con estas herramientas antes. De igual forma, corriendo con el Ollama en mi computadora, vimos que no da a basto con una carga normal, entonces tenemos que arreglarlo en un futuro.
