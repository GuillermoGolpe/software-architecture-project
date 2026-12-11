# Plan de la etapa 6: Consultas

## Objetivo

Consultar batallas, rankings, Aura Moments e historial: detectar los Aura Moments en la transacción de cada cambio de puntaje, y responder la batalla y el ranking por batalla desde `battles`, y el ranking global y el historial desde `farmers` (ADR-0014).

Línea Consultas, en `feature/line-queries`. Avanza en paralelo con la etapa 8 (Guillermo) y la 9 (Federico), contra el contrato de `scoring` publicado en `develop` (`src/modules/scoring/index.ts`).

## Requisitos

- [x] F11 - Detectar Aura Moments
- [x] F12 - Consultar batalla y rankings
- [x] F19 - Consultar historial
- [x] R3 - Servicios externos (todas sus partes están en etapas anteriores)
- [x] R4 - Procesamiento repetido (su última parte, las compensaciones y Second Chance, está en la etapa 8)

## Criterio del equipo

De `criteria.md`:

- **Consultas y rankings:** el ranking por batalla y el global se mantienen actualizados, sin atraso: el puntaje cambia en la misma transacción que el evento, y un trigger actualiza el global. `scoring` define los Aura Moments, sin oyente ni outbox: "llamar a un módulo y si hay un cambio de líder se crea un aura moment". Los rankings pueden vivir en `farmers` ("un farmeador tiene un score, y ranking"). Las etapas se desarrollan en paralelo contra contratos acordados, con adaptadores en memoria. Las lecturas de F19 en `aura-rolls`, `evaluation` y `rules` las agrega quien haga F19.
- **Puntaje, reglas y trazabilidad:** cada evento guarda los ids de la tirada, la evaluación, las reglas y la Skill, el valor base, el resultado y los modificadores, que es lo que F19 explica. Las correcciones son movimientos compensatorios que no alteran el original.
- **Procesamiento repetido:** si el aviso es repetido, no se hace nada.
- **Seguridad y observabilidad:** las métricas se ven en Grafana consultando a Prometheus.

De los ADRs: un aviso repetido no genera un Aura Moment (ADR-0014, punto 4), y el atraso de los rankings es una métrica de R7 que registra esta etapa en `platform/metrics/`; la etapa 9 la suma al dashboard y marca R7 (ADR-0009, ADR-0014, `features/stage-9-metrics.md`).

No hay criterio sobre cómo se define cada Aura Moment (umbrales, si una compensación lo genera, récord por batalla o global): se pregunta al equipo en la feature de F11 y se transcribe en `criteria.md` antes de implementar.

## Decisiones de arquitectura

- [x] Dónde viven los Aura Moments y las consultas, y el contrato de lectura de `scoring` (F11, F12, F19) → ADR-0014
- [x] Si el récord es por batalla o global, y cómo se serializa si es global (riesgo del ADR-0014) → ADR nuevo si cambia los bloqueos; si no, `features/stage-6-aura-moments.md`
- [x] Qué datos suma `AuraMomentContext` para la racha y el récord, y cómo los carga la transacción. No cambia el contrato entre líneas: `AuraMomentContext`, `detectAuraMoments` y el `EventStore` son internos de `scoring` y su `index.ts` no los exporta, así que se hace en esta línea. Toca `lockBattle` (`scoring/application/battle-change.ts`, que llega con la etapa 8) y el `EventStore`, como se acordó con Guillermo en el punto 4 del Acuerdo de `features/stage-6-aura-moments.md` → esa feature, y ADR nuevo si cambia el orden de bloqueos del ADR-0014
- [x] Qué atraso de los rankings se mide y con qué métrica (R7, pendiente del ADR-0009 y del ADR-0014) → `features/stage-6-ranking-lag.md`

## Tareas

Las tareas pendientes de Felipe pasaron a Federico el 2026-11-19, cuando Felipe se tuvo que ir. La detección de F11 la deja hecha Felipe en `feature/stage-6-aura-moments`; a Federico le queda su carga.

- [x] Detectar los Aura Moments (F11): los seis tipos y sus umbrales en `detectAuraMoments`, si una compensación puede generarlos y el alcance del récord, con tests unitarios de la función pura. Para la racha y el récord: sumar sus datos a `AuraMomentContext`, agregar al `EventStore` (en memoria y en Postgres) la lectura que los trae dentro de la transacción, y cargarlos en `lockBattle` (`scoring/application/battle-change.ts`) cuando la etapa 8 esté en `develop`, como se acordó con Guillermo (Acuerdo de la feature, punto 4) — Responsable: Felipe (la detección) y Federico (la carga) — Feature: `features/stage-6-aura-moments.md`
- [x] Consultar la batalla y su ranking (F12): el puerto en `battles/application/` con los tipos de `ScoringReads`, su adaptador en memoria, `scoring.reads` conectado en `src/index.ts`, el endpoint y su request en Bruno — Responsable: Felipe — Feature: `features/stage-6-battle-query.md`
- [x] Consultar el ranking global en `farmers`, con el mismo armado que F12 — Responsable: Federico — Feature: `features/stage-6-global-ranking.md`
- [x] Las lecturas de F19 en `aura-rolls` (tiradas de un Farmeador), `evaluation` (evaluación o decisión por id) y `rules` (reglas por id), revisadas por el dueño de cada módulo — Responsable: Federico — Feature: `features/stage-6-farmer-history.md`
- [x] Consultar el historial (F19) en `farmers`: explicar el puntaje actual con las tiradas, evaluaciones, eventos, compensaciones, reglas y Skills — Responsable: Federico — Feature: `features/stage-6-farmer-history.md`
- [x] La métrica del atraso de los rankings (R7), registrada en `platform/metrics/`. Se suma al dashboard en la etapa 9, que marca R7 — Responsable: Federico — Feature: `features/stage-6-ranking-lag.md`
- [x] Revisar que R3 y R4 tengan todas sus partes hechas y con su test, y proponer las casillas. R3 ya está marcada; queda R4. La de R4 espera a la etapa 8: falta que una compensación no se guarde dos veces y el reprocesamiento de Second Chance (`TODO.md`) — Responsable: Federico
- [x] Datos de la demo y requests de Bruno: una batalla con varios Farmeadores que genera cada Aura Moment, su consulta, el ranking global y el historial de un Farmeador — Responsable: Federico

## Terminada cuando

- [x] Todos los requisitos de la etapa cumplen la definición de terminado de AGENTS.md.
- [x] La demo de la etapa corre de punta a punta en Bruno.
- [x] Un integrante la revisó y la puede explicar.

## Notas de cierre

**Revisión:** Federico revisó la etapa y la puede explicar. La terminó él, con el acuerdo de Guillermo y Felipe, a partir del traspaso de Felipe.

**Qué cambió respecto al plan original:**

- Felipe se tuvo que ir con F12 hecha y la detección de F11 sin conectar, y Federico tomó el resto de la línea el 2026-11-19.
- La regla de las posiciones con empate (1, 1, 3) pasó de `battles` a `scoring`, que es dueño de los puntajes, para que el ranking por batalla y el global numeren igual sin repetirla (PR #46 a `develop`).
- El ranking global quedó en su propia feature (`features/stage-6-global-ranking.md`), separado de F19, y F19 en `features/stage-6-farmer-history.md`.
- F19 cambió el contrato de `scoring`: `changesOfFarmer` recibe un límite y devuelve del más nuevo al más viejo, como los últimos cambios de F12 (PR #50 a `develop`). Las lecturas de `aura-rolls`, `evaluation` y `rules` se hicieron en lote por id.
- F11 se conectó cuando la etapa 8 llegó a `develop`, en `lockBattle` y no en `generate-event.ts`, así los eventos y las compensaciones detectan igual. La tabla de antes se lee antes de crear la fila del Farmeador, y las reglas se leen una sola vez.
- El atraso de los rankings (R7) se mide de dos formas, como las tiradas: lo que espera ahora (estados) y cuánto tardó cada tirada (histograma).
- R3 sumó a Bruno la autenticación caída y las demoras de la CNA, la autenticación y los pagos.
- La demo de F11 es una batalla propia en Bruno que dispara los seis Aura Moments.

**Qué quedó pendiente** (en `TODO.md`, sección "Etapa 6"):

- F19: el `disputeId` de cada compensación, el motivo y quién resolvió la impugnación, la Second Chance de cada evento invalidado, y las Skills armadas y liberadas, que no tienen foto en el evento;
- F19: el puntaje global sale de leer toda la tabla de puntajes globales, por si la carga muestra que pesa;
- para la etapa 9, los paneles del atraso de los rankings.

**Qué aprendimos:** Lo más importante fue detectar los aura moments immedeatamente, y hacer que estos tengan buena deteccion a pesar de las compensaciones.
