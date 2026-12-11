# Feature: compensaciones en scoring

- **Etapa:** 8
- **Responsable:** Guillermo
- **Requisitos:** F18 y Second Chance (lo que preparan), F9, F11, R4, R5

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   Que se pueda corregir un evento automáticamente, guardando un movimiento que lo compense y devuelva el puntaje.

2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   Scoring tiene una función para compensar un evento, que usan las impugnaciones y second chance dentro de su propia transacción. La compensación se guarda con el resultado del evento cambiado de signo, así que si el evento sumó 500 la compensación resta 500, y el puntaje de la batalla y el global vuelven a como estaban. Se guarda en el mismo orden que los eventos de la batalla. Para second chance hay otra función que marca el evento como inválido.

3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Que se compense dos veces el mismo evento, por un pedido repetido o por una impugnación y un second chance sobre el mismo evento.

4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Tests unitarios con el store en memoria y de integración contra Postgres, con la compensación repetida y una a la vez que un evento de la misma batalla. En la demo se muestra con la impugnación anulada.

5. **¿Qué dudas o alternativas consideraron?**

   Cómo se evita la compensación repetida, si con una restricción en la base o mirando antes de guardar. Si la skill consumida se devuelve al compensar.

## Revisión del agente

Revisada contra `requirements.md` (F9, F11, F12, F16, F18, F19, R4, R5), `criteria.md` ("un nuevo movimiento que compense el movimiento que se quiere corregir, sin alterar el movimiento original") y ADR-0001, ADR-0002, ADR-0013 y ADR-0014. La tabla `compensating_entries`, el orden con `battle_sequences` y el `ScoreChange` de tipo `compensation` ya están en el ADR-0014, así que la idea es implementación sobre ese contrato. Quedan cuatro detalles que no fija, y algunos puntos sueltos.

### D1. Cómo la llaman las impugnaciones y second chance

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Una función del `index.ts` que recibe la transacción del que llama | Como `skills` con `aura-rolls` y `scoring`: el que resuelve la impugnación guarda su decisión y la compensación en la misma transacción | Se guardan juntas o nada (ADR-0002). Es la forma que ya usa el repo | `scoring` corre dentro de una transacción que no abrió |
| B. `scoring` abre su propia transacción | El otro módulo guarda su decisión y después llama a `scoring` | Cada módulo maneja su transacción | Si falla en el medio queda una impugnación anulada sin compensación |
| C. Un aviso por el outbox | El otro módulo publica "evento anulado" y un handler de `scoring` compensa | Desacopla los módulos | Un tipo de aviso y un handler nuevos, y el puntaje se corrige tarde |

**Elegida: A.** Es lo que dice la idea y lo que ya hace el repo entre módulos.

### D2. Cómo se evita la compensación repetida (R4)

Es la duda de la pregunta 5.

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Una sola compensación por evento en la base | `UNIQUE (event_id)` en `compensating_entries` y el `INSERT ... ON CONFLICT DO NOTHING`. Si ya estaba compensado, la función lo dice y no cambia nada | La base lo garantiza aunque haya un error en el código (ADR-0002). Cubre también una impugnación y un second chance sobre el mismo evento | Una migración más |
| B. Mirar antes de guardar | Con la batalla bloqueada, buscar si el evento ya tiene una compensación | Sin migración | La garantía depende de que todo el que compense pase por el bloqueo |

**Elegida: A.** Es como el repo resuelve R4 en las demás tablas. Es un detalle dentro del ADR-0002 y del ADR-0014, así que no hace falta un ADR nuevo, y resuelve la parte de R4 que `plan.md` anotaba en la decisión de impugnaciones.

### D3. Qué pasa con la skill del evento compensado

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. No se devuelve | La compensación resta el resultado completo, con la skill incluida, y la unidad queda consumida | Simple, y la skill se usó (D3.B de `stage-8-apply-skill.md`) | El farmeador pierde la unidad aunque el evento se anule |
| B. Se devuelve | La compensación también le devuelve la unidad a `skills` | El farmeador no pierde nada por un evento anulado | Otra llamada entre módulos y un estado nuevo de la reserva. La letra no lo pide |

**Elegida: B.** La letra no dice nada. Cuando la skill cumplía las condiciones pero no dio beneficio, su efecto quedó en el evento y se gastó (D3.B de `stage-8-apply-skill.md`). Una anulación, en cambio, borra el efecto, así que es como si nunca se hubiera usado. A cambio, un farmeador con una tirada falsa recupera la unidad, pero pierde el puntaje.

La devolución no va en la compensación, que solo mueve el puntaje: la hace la anulación de F18, en la misma transacción, con una función de `skills`. Second chance decide en su tarea si devuelve la skill.

### D4. Cómo se invalida el evento para second chance

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Una función aparte | `invalidateEvent(eventId, transaction)` completa `invalidated_at` si estaba vacío, lo único que el trigger deja cambiar (ADR-0013). Second chance llama a las dos | Cada función hace una cosa. La anulación de una impugnación no invalida el evento (ADR-0014) | Second chance hace dos llamadas |
| B. Un parámetro en la compensación | `compensate(eventId, disputeId, invalidate)` | Una sola llamada | Un parámetro booleano, que el repo evita |

**Elegida: A.**

### D5. Validaciones

| Caso | Qué pasa |
|---|---|
| Compensación correcta | Se guarda con el monto inverso al resultado, el número siguiente de la batalla y el puntaje antes y después, y el puntaje de la batalla y el global vuelven atrás |
| El evento ya fue compensado, por un pedido repetido o por otra corrección | No se guarda nada y la función devuelve que ya estaba compensado. El que llama decide el error (por ejemplo `409` en F18) |
| El evento no existe | La función devuelve que no existe |
| Una compensación y un evento de la misma batalla a la vez | El bloqueo de `battle_sequences` los ordena y cada uno toma su número (ADR-0014) |
| Un evento en 0 | Se guarda una compensación en 0, para que quede la corrección en la historia |
| Invalidar un evento ya invalidado | No cambia nada y devuelve que no lo invalidó |
| La transacción del que llama falla | No queda ni la compensación ni el cambio de puntaje |

### Otros puntos

- **El orden de bloqueos:** igual que al generar un evento, `battle_sequences`, después el puntaje del farmeador en la batalla y por último el global por el trigger (ADR-0014, punto 3). El evento se lee antes, sin bloquearlo, porque nunca cambia.
- **Aura Moments:** se llama a `detectAuraMoments` con un `ScoreChange` de tipo `compensation`. Hoy no detecta ninguno; si una compensación puede generar uno lo decide la etapa 6 (ADR-0014).
- **R6:** `scoring` no escribe en `operations`. Quién anuló la impugnación lo registra el módulo de impugnaciones, en la misma transacción.
- **Sin endpoint ni Bruno:** se muestra con la impugnación anulada en la tarea de F18. Hasta entonces se prueba con tests.
- **El puntaje se recalcula desde la fila bloqueada,** no desde el evento: entre el evento y la compensación pudo haber otros cambios.

## Acuerdo

Guillermo eligió D1.A, D2.A, D3.B y D4.A, y aprobó D5. Son detalles de implementación dentro de ADR-0001, ADR-0002, ADR-0013 y ADR-0014, así que no hay ADR nuevo. Se implementa:

- **Compensar (D1.A):** `scoring` expone en su `index.ts` una función que recibe el evento, la impugnación o `null`, y la transacción del que llama. Lee el evento, bloquea `battle_sequences` y el puntaje del farmeador en la batalla, guarda la compensación con el resultado cambiado de signo y el número siguiente, mueve el puntaje de la batalla (el global por el trigger) y llama a `detectAuraMoments` con un `ScoreChange` de tipo `compensation`. Devuelve si compensó, si el evento ya estaba compensado o si no existe.
- **R4 (D2.A):** una migración agrega `UNIQUE (event_id)` a `compensating_entries`, y la compensación se guarda con `ON CONFLICT DO NOTHING`.
- **Invalidar (D4.A):** otra función completa `invalidated_at` si estaba vacío y devuelve si lo cambió. La usa second chance.
- **La skill (D3.B):** la devuelve la anulación de F18, en su tarea, con una función de `skills`. Esta tarea no la toca.
- **Pruebas:** tests unitarios del caso de uso con el store en memoria; tests de integración contra Postgres de la compensación (el puntaje de la batalla y el global vuelven atrás, la compensación repetida no guarda nada, una compensación y un evento de la misma batalla a la vez toman números distintos, y si la transacción falla no queda nada) y de la invalidación. Sin Bruno hasta F18.
