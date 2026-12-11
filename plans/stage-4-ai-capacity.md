# Plan de la etapa 4 (continuación): Capacidad de la IA

Continúa la etapa 4 de la línea IA en `feature/line-ai-capacity`, que sale de `feature/line-core` para medir con k6 y Grafana (ADR-0009).

## Objetivo

Que la evaluación con IA dé abasto con la carga normal de R1. Hoy, con Ollama en CPU y un solo worker, se evalúan unas 9 tiradas por minuto (6,6 s cada una) contra las 200 que entran, y la cola crece sin parar: en dos corridas de 2 minutos quedaron unas 690 esperando. El registro ya cumple R1 y R2.

R1 se refiere a las tiradas que el sistema recibe: la cola es la táctica para que queden procesadas sin depender del tiempo de la IA (`features/stage-4-ai-capacity.md`). Así que R1 se cumple con el registro, y la evaluación sube su ritmo con lo medido: CPU por defecto, la placa de video si se activa, y 4 a la vez.

## Requisitos

- [x] R1 - Rendimiento: 200 tiradas por minuto bajo carga normal, en el registro; la evaluación con Ollama sube su ritmo.
- R9 (se mantiene): la IA sigue evaluando de forma consistente.
- R3 y R4 (parte): los pendientes del módulo de evaluación.

## Criterio del equipo

De `criteria.md`:

- En los picos se sigue aceptando igual, las tiradas esperan en la cola y si hace falta se suman workers con PM2.
- La IA es Ollama local detrás de un puerto. Si no se consiguen buenos resultados con este modelo, se analiza modificarlo, pero luego de probarlo bien.
- Toda tecnología nueva se consulta antes con el equipo.

## Decisiones de arquitectura

- [x] Cómo sube el ritmo de la evaluación: CPU por defecto, la placa de video si se activa en `.env`, y 4 evaluaciones a la vez en el worker y en Ollama, elegido a partir de mediciones con k6 → sin ADR: es el ajuste que ADR-0006 ya prevé en su riesgo de R1

## Tareas

- [x] Medir con k6 y Grafana cada opción de capacidad, y proponer la decisión con esas mediciones (R1, R9) — Responsable: Guillermo — Feature: `features/stage-4-ai-capacity.md`
- [x] Implementar la opción elegida y comprobar con k6 que la cola de la IA no crece con la carga normal, y con el test de consistencia que se mantiene R9 (R1, R9) — Responsable: Guillermo — Feature: `features/stage-4-ai-capacity.md`
- [x] Cerrar el aviso `roll-registered` sin `rollId`, o con uno que no es un UUID, en lugar de reintentarlo para siempre (R4) — Responsable: Guillermo — Feature: `features/stage-4-invalid-notice.md`
- [x] Que el worker detecte que falta el modelo de Ollama también con el worker andando, no solo al arrancar (R3) — Responsable: Guillermo — Feature: `features/stage-4-model-check.md`
- [x] Tiempos de las llamadas a auth, fijos en `http-auth-service.ts` a diferencia de los de la IA: quedan fijos, con el motivo escrito junto a ellos y a los de la CNA (R3) — Responsable: Guillermo — Feature: `features/stage-4-external-timeouts.md`

## Terminada cuando

- [x] Todos los requisitos de la etapa cumplen la definición de terminado de AGENTS.md.
- [x] Con k6 generando la carga normal, el registro sigue bajo 500 ms sin perder tiradas, y con la placa de video Grafana muestra que la cola de la IA no crece.
- [x] Un integrante la revisó y la puede explicar.

## Notas de cierre

**Qué cambió respecto al plan.** El objetivo era que la evaluación diera abasto con 200 tiradas por minuto. Al medir, en CPU no se llegó con ninguna opción, con 4 a la vez el techo fue unas 39 por minuto, con 8 cada llamada pasó el timeout, y el modelo más chico no pasó el test de consistencia. Se aclaró que R1 se cumple con el registro, porque la cola es la táctica para no depender del tiempo de la IA. Se dejó Ollama en CPU por defecto con la placa de video opcional y 4 evaluaciones a la vez, sin ADR porque es el ajuste que ADR-0006 ya preveía. Además se cerraron tres pendientes chicos del módulo de evaluación  y se revisó la observabilidad que hizo Federico.

**Qué quedó pendiente** (en `TODO.md`):
- "tirada evaluada" con varios consumidores en la etapa 5 necesita una cola por consumidor;
- si se suman workers con PM2, sus puertos de métricas van en `prometheus.yml`;

**Qué aprendimos.** Medir antes de decidir porque sumar workers parecía la solución, pero el límite estaba en Ollama y en la CPU. Aclarar cómo se lee un requisito antes de invertir en resolverlo.
