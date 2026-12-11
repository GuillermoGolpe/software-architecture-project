# Plan de la etapa 5: Eventos y puntaje

## Objetivo

Generar Eventos de Aura trazables con las reglas de la batalla y aplicar el puntaje una sola vez.

## Requisitos

- [x] F10 - Aplicar puntaje
- F9 (parte): el evento aplica la versión de reglas vigente (las reglas de la batalla, ADR-0010) y conserva la evaluación, la versión de reglas y el resultado. Las Skills y el reprocesamiento quedan para la etapa 8.
- R5 (parte): cada cambio de puntaje identifica la tirada, la evaluación o intervención del Moderador, la versión de reglas y el evento.
- R4 (parte): un evento no suma dos veces aunque llegue o se procese repetido.

## Criterio del equipo

De `criteria.md`:

- **Puntaje, reglas y trazabilidad:** se guardan todas las referencias a los valores y parámetros usados: los ids de la tirada, la evaluación, la versión de las reglas (los ids de las reglas utilizadas) y las Skills, el resultado, el valor base y cualquier modificador. Al procesar el evento se aplica la regla de la batalla que coincida con su combinación. Para corregir, un movimiento nuevo compensa el original sin alterarlo.
- **Procesamiento repetido:** clave única del negocio protegida con UNIQUE y transiciones de estado condicionales. Un aviso repetido no hace nada. El aviso de la cola puede llegar repetido si se cae el outbox o un worker a la mitad: si la tirada ya fue procesada, el segundo aviso se ignora.
- **Consultas y rankings:** se mantienen actualizados el puntaje por batalla y el global. Cada transacción actualiza el puntaje por batalla, y un trigger actualiza el global a partir de ese cambio, así no se desincronizan, tampoco con las correcciones. Sin atraso: el puntaje cambia en la misma transacción que el evento.

## Decisiones de arquitectura

- [x] Eventos de Aura y puntaje: cómo se consume el aviso "tirada evaluada" del outbox (ADR-0005, punto 7), qué guarda el evento (tirada, evaluación o intervención, reglas de la batalla, regla aplicada, valor base, resultado), cómo se garantiza un solo evento válido por tirada, cómo se guarda y se suma el puntaje del Farmeador en la batalla en la misma transacción, y cómo deja lugar a las Skills, al reprocesamiento y a las impugnaciones de la etapa 8 (F9, F10, F16, F18, F19, R4, R5) → ADR-0013

## Tareas

Conectar `battles` con `rules` (`take` y `release`, ADR-0010) lo hace Federico por fuera de esta etapa: está en `TODO.md`. Mientras tanto, solo la batalla de demo en curso tiene reglas, que carga el seeder de `rules`.

- [x] Proponer y registrar el modelo de eventos y puntaje (ADR) — Responsable: Felipe — Feature: `features/stage-5-aura-events.md`
- [x] Generar el Evento de Aura (F9 parte, R4, R5): el worker atiende "tirada evaluada", toma las reglas de la batalla de `rules` (`rulesOf`), calcula el valor base (0 sin regla) y guarda un solo evento por tirada — Responsable: Felipe — Feature: `features/stage-5-aura-events.md`
- [x] Aplicar el puntaje (F10): el puntaje del Farmeador en la batalla cambia en la misma transacción que el evento, y se puede consultar el evento de una tirada y el puntaje de una batalla para la demo — Responsable: Felipe — Feature: `features/stage-5-aura-events.md`
- [x] Datos de la demo y requests de Bruno: una tirada evaluada genera su evento y suma puntaje, un aviso repetido no suma dos veces, y una tirada sin regla vale 0 — Responsable: Felipe — Feature: `features/stage-5-aura-events.md`

## Terminada cuando

- [x] Todos los requisitos de la etapa cumplen la definición de terminado de AGENTS.md.
- [x] La demo de la etapa corre de punta a punta en Bruno.
- [x] Un integrante la revisó y la puede explicar.

## Notas de cierre

**Revisión:** Federico revisó la etapa y la puede explicar.

**Qué cambió respecto al plan original:**

- Conectar `battles` con `rules` salió del plan: lo hizo Federico en la línea, después de la etapa (`features/stage-5-battle-rules.md`, PR #37). Desde entonces, las batallas nuevas toman sus reglas y las liberan al terminar.
- Para usar las métricas (ADR-0009) se trajo `feature/line-core` a la rama de la etapa, y los ADRs de reglas, Skills y pagos se renumeraron a 0010, 0011 y 0012. El de esta etapa es el ADR-0013.
- El consumidor de "tirada evaluada" corre en un proceso propio de PM2 (`scoring-worker`), no dentro del worker de evaluación.
- La revisión del código sacó a `platform/` cómo cierra cada proceso (`createProcessExit`), que ahora usan los workers, el relay y la consulta de compras. Después, Federico sumó el corte del canal de PM2 (PR #38) y movió la cuenta de los eventos de las métricas después del commit (PR #35).
- La tarea volvió a la línea por PR (#34), como quedó acordado al cerrar la etapa 7.

**Qué quedó pendiente** (en `TODO.md`, sección "Etapa 5"):

- los comandos y las variables nuevas en `AGENTS.md`;
- el panel de Grafana de los eventos;
- para la etapa 8, la reserva de la Skill en la transacción del evento, el reprocesamiento y las impugnaciones con `invalidated_at`;
- para la etapa 6, el orden de los eventos entre Farmeadores para el cambio de líder.

**Qué aprendimos:** Algo clave que aprendimos fue a mantener los rankings sincronizados: los dos viven en el mismo módulo, y un trigger actualiza el ranking global con la diferencia de cada batalla, sin que nadie más pueda escribirlo, así se evita que se desfase o quede atrasado. También aprendimos a implementar bloqueos siempre en el mismo orden, con el objetivo de evitar deadlocks. Luego, que usar `ON CONFLICT DO NOTHING` con un `source_id` único hace que un aviso repetido no sume dos veces, aunque llegue al mismo tiempo. Y a probar con Bruno un proceso asíncrono esperando a que el worker termine.
