# Plan de la etapa 9: Carga, observabilidad y validación

## Objetivo

Demostrar los picos de carga sobre el flujo completo, completar las métricas de R7 en el dashboard y poder simular todas las fallas para la demo. Sale de `stages.md` (línea Carga y validación).

La primera parte de la etapa ya se hizo (`plans/stage-9-observability.md`): la interfaz de métricas, Prometheus y Grafana, las tiradas, el tiempo de evaluación, las pendientes, los errores externos y k6 sobre el registro. Este plan es lo que falta.

## Requisitos

- [x] R2 - Actividad extraordinaria: picos de hasta 50 veces la carga normal sin perder tiradas aceptadas, sobre el flujo completo.
- [x] R7 - Observabilidad: faltan eventos procesados en el dashboard, pagos pendientes y atraso de rankings.
- [x] R8 - Validación: simular fallas y demoras de cada servicio externo, respuestas duplicadas, baja confianza de la IA y picos de carga.

## Criterio del equipo

- "Recepción de tiradas y picos de carga (F6, R1, R2)": en los picos se sigue aceptando, las tiradas esperan en la cola, y si hace falta se suman workers con PM2. La IA es el cuello de botella, pero no se pierden tiradas.
- "Seguridad y observabilidad (R6, R7)": las métricas se ven en Grafana consultando a Prometheus, como gráficas en el tiempo, separadas por tipo. k6 para simular y probar distintos tipos de carga.
- "Servicios externos (R3)": lo que no depende del servicio caído sigue funcionando.

## Decisiones de arquitectura

- [x] Cómo se mide el atraso de rankings. El ADR-0014 dice que el ranking cambia en la transacción del evento, así que el atraso es el que va del aviso "tirada evaluada" a su evento; queda decidir qué métrica lo muestra (pendiente del ADR-0009 y del ADR-0014). Se parte de lo ya aprobado: si es un hecho medido en el worker de scoring, como `aura_event_seconds`, entra en el punto 3 del ADR-0009; si es un estado contado en Postgres, en el punto 4 (`outbox-relay`) → con `propose-decision`, ADR solo si cambia el ADR-0009. Resuelto: `auramax_ranking_lag_seconds` en el `scoring-worker` y `auramax_outbox_open` y `auramax_outbox_oldest_open_seconds` por tipo en el relay, con sus paneles (`features/stage-9-metrics.md`, "Unificación con la etapa 6").

## Tareas

- [x] Eventos procesados en el dashboard: el panel de `aura_events_total` por resultado y regla, y el tiempo de `aura_event_seconds` (R7) — Responsable: Federico — Feature: `features/stage-9-metrics.md`
- [x] Pagos pendientes: la consulta la aporta `skills` y el `outbox-relay` la expone como estado, igual que las tiradas pendientes, con su panel (R7) — Responsable: Federico — Feature: `features/stage-9-metrics.md`
- [x] Atraso de rankings: decidir la métrica, implementarla y su panel, coordinando con Felipe (etapa 6), que revisa que mida lo que muestran F12 y el ranking global (R7) — Responsable: Federico — Feature: `features/stage-9-metrics.md` Resuelto: `auramax_ranking_lag_seconds` en el `scoring-worker` y `auramax_outbox_open` y `auramax_outbox_oldest_open_seconds` por tipo en el relay, con sus paneles (`features/stage-9-metrics.md`, "Unificación con la etapa 6").
- [x] Simulación de fallas para la demo: revisar que cada simulador (IA, CNA, autenticación y pagos) cubra éxito, rechazo, demora, caída y duplicado (baja confianza en la IA), y completar en Bruno las carpetas que falten para mostrar el efecto en el backend, como `bruno/ai-failures/` (R8, R3) — Responsable: Federico — Feature: `features/stage-9-failure-simulation.md`
- [x] Datos de la demo: el Farmeador habilitado por la CNA y las batallas de `battles` en los seeders, con las reglas tomadas por `take`, para que la colección y k6 corran sin pasos a mano (R8) — Responsable: Federico — Sin feature: los seeders de las otras líneas ya lo hacían, escribiendo directo en las tablas. Federico decidió cerrarlo con la excepción de los seeders de `TODO.md`, sin pasar por la CNA ni por `take`.
- [x] Picos con k6 sobre el flujo completo: que `spike.js` compruebe que cada tirada aceptada termina en su evento, y correrlo con el simulador de IA y con Ollama. Si para el pico se suman workers de evaluación con PM2, sus puertos de métricas van a `monitoring/prometheus/prometheus.yml`. Espera a que las líneas de las etapas 8 y 6 estén en `develop` (R2, R8) — Responsable: Federico — Feature: `features/stage-9-load-tests.md` Hecho: ninguna tirada aceptada perdida, con el simulador y con Ollama, y el flujo completo hasta el evento con el simulador (PRs #58 y #59).

## Terminada cuando

- [x] Todos los requisitos de la etapa cumplen la definición de terminado de AGENTS.md.
- [x] La demo de la etapa corre de punta a punta: con k6 generando un pico, Grafana muestra todas las métricas de R7, y Bruno muestra cada falla simulada.
- [x] Un integrante la revisó y la puede explicar.
- [x] Las líneas de las etapas 8 y 6 están en `develop` y el pico corrió sobre el flujo completo (`stages.md`).

## Notas de cierre

**Revisión:** Federico revisó cada PR de la etapa a `feature/line-load-validation` (#57 a #65) y la puede explicar. Antes del cierre, Bruno completo pasó sobre una base recién sembrada (242 de 242 y 116 de 116 requests), con `npm test` (792 unitarios y 188 de integración) y el lint.

**Qué cambió respecto al plan original:**

- El pico con Ollama tenía un p99 alto en el registro. La causa era el circuit breaker de la IA abierto, que hacía girar la cola: el worker tomaba los jobs, fallaban al instante y gastaban intentos. Ahora, con el breaker abierto, el worker pausa la cola sin gastar intentos (#59). Eso también resolvió cuánto tarda en reanudarse una tirada cuando vuelve la IA: unos 30 s, en lugar de los 15 minutos del reenvío del outbox.
- Se sumaron tareas que el plan no tenía: el atraso de la IA en el dashboard, las consultas a la batalla durante el pico (#58), la unificación de las métricas del atraso con la etapa 6 (#57), la de las carpetas de Bruno de R3, las descripciones de los paneles (#60) y la espera de la IA medida desde el aviso (#62).
- La validación de todas las entradas pasó a Zod (#63). Es una decisión de herramientas, sin ADR, anotada en "Herramientas" de `AGENTS.md` (`features/stage-9-zod.md`).
- La línea cerró también pendientes de otras etapas: la limpieza de `TODO.md` (#61) y sus detalles chicos (#64) y la segunda parte de F19, la explicación de las correcciones de cada cambio del historial (#65, `features/stage-6-farmer-history.md`).

**Qué quedó pendiente** (en `TODO.md`):

- la slide de R2, R7 y R8 en `feature/demo`, y `network_mode: host` en Docker Desktop para quien grabe la demo;
- las preguntas 3 y 4 de "Idea del equipo" en `features/stage-9-zod.md`;
- para la etapa 10, los huecos de la demo: ningún request de Bruno muestra que un evento viejo queda igual al cambiar o apagar una regla (F8), ni que modificar una Skill no cambia una aplicación ya hecha (F13);
- el test unitario sensible a la carga.

**Qué aprendimos:** Aprendimos poco, porque ya trabajamos con estas herramientas antes. De igual forma, corriendo con el Ollama en mi computadora, vimos que no da a basto con una carga normal. Tuvimos que analizar la sobrecarga de la cola de BullMQ por los 15 minutos de espera, y la falta de espera con el circuit breaker abierto.
