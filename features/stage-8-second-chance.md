# Feature: Second Chance

- **Etapa:** 8
- **Responsable:** Guillermo
- **Requisitos:** F16, F9, R4, R5

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   El farmeador que tiene una second chance la usa sobre una de sus tiradas que ya generó evento, para que se vuelva a procesar. El evento anterior deja de valer, el puntaje vuelve a como estaba y la tirada genera un evento nuevo.

2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   El farmeador manda la tirada, donde se hacen los chequeos pertinentes, en una transacción se descuenta la unidad, se invalida el evento, se guarda su compensación sin impugnación, que también devuelve la skill que tenía la tirada, y se guardan la operación y un aviso nuevo para la misma tirada. El worker la vuelve a procesar y genera el evento nuevo.

3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Que llegue dos veces el pedido para la misma tirada y se gasten dos unidades o se reprocese dos veces. Que la tirada no sea suya, no tenga evento o que el evento ya esté invalidado o anulado. Que la ia esté caída al reprocesar y la tirada quede esperando.

4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Tests unitarios y de integración. En Bruno comprar una second chance, usarla en una tirada, y ver el evento invalidado con su compensación.

5. **¿Qué dudas o alternativas consideraron?**

   Si reprocesar vuelve a llamar a la ia o solo rehace el evento con la misma evaluación y las reglas vigentes. Si se puede usar en cualquier tirada o solo mientras la batalla está activa, y cuántas veces por tirada. Qué pasa con las impugnaciones pendientes del evento que se invalida.

## Revisión del agente

Revisada contra `requirements.md` (F3, F7, F9, F10, F16, F17, F18, F19, R3, R4, R5, R6, R7, R9), `criteria.md` y ADR-0002, ADR-0005, ADR-0006, ADR-0008, ADR-0010, ADR-0011, ADR-0013, ADR-0014 y ADR-0015. Ya están hechas la compensación con `dispute_id` en `null` y la invalidación (`features/stage-8-compensations.md`, D4.A). También está fijado que la compensación devuelve la Skill de la tirada (ADR-0015), y que Second Chance no usa la tabla de reservas: armarla al registrar responde `409` (`features/stage-8-skill-reservation.md`, D4.A). La idea cubre la letra. Faltan las cuatro dudas de la respuesta 5, dónde vive Second Chance y qué pasa con la Skill que tenía la tirada.

### D1. Qué reprocesa

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Vuelve a llamar a la IA | La tirada vuelve de evaluada a pendiente con un `UPDATE` condicional (el cambio de estado propio que pide el ADR-0005), y se publica otra vez el aviso de tirada registrada. La evaluación nueva trae un `source_id` nuevo y genera su evento | Es un "nuevo procesamiento" de verdad. Los ADRs ya lo dejaron preparado: varias evaluaciones por tirada (ADR-0006, punto 9) y un evento nuevo por evaluación nueva sin cambiar la tabla (ADR-0013) | Con temperatura 0 la IA tiende a repetir la clasificación (R9). La tirada puede terminar en moderación o rechazada, y queda sin evento. El límite de respuestas inválidas se cuenta por tirada (ADR-0006, punto 7) y hay que contarlo desde el reproceso |
| B. Rehace el evento con la misma evaluación | Se publica de nuevo el aviso de tirada evaluada con la evaluación que ya tenía | No vuelve a la cola de la IA ni a moderación | Choca con `UNIQUE (source_id)` (ADR-0013): el worker lo toma como repetido y no genera nada. Además, las reglas de la batalla no cambian (ADR-0010), así que el evento nuevo sale igual al anterior, solo que sin la Skill |
| C. Va directo a moderación | La tirada pasa de evaluada a en revisión y la clasifica un moderador | Un humano puede dar otro resultado | Carga a los moderadores con tiradas que la IA ya clasificó con confianza. La letra no lo sugiere |

**Recomendada: A.** B no cambia nada, porque la evaluación y las reglas son las mismas. A es lo que dejaron preparado el ADR-0005, el ADR-0006 y el ADR-0013. Como costo, la IA puede repetir el resultado; eso queda escrito como supuesto en el ADR.

### D2. Dónde vive Second Chance

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. En `aura-rolls` | `POST /rolls/:rollId/second-chance` (Farmeador). `aura-rolls` es dueño de la tirada, de su estado y de su aviso. Recibe de `src/index.ts` las funciones de `skills` (descontar la unidad) y de `scoring` (invalidar y compensar), como `disputes` (ADR-0015) | El cambio de estado y el aviso ya son de `aura-rolls`. Reprocesar es algo que se le hace a una tirada | `aura-rolls` suma dos puertos |
| B. En `skills` | `skills` descuenta la unidad y le pide a `aura-rolls` que vuelva a pendiente | Second Chance es una Skill | `skills` pasa a orquestar tiradas y eventos, que no son suyos |
| C. Un módulo nuevo | Como `disputes` | Un dueño propio | Un módulo para un endpoint, sin tablas que no sean de otro |

**Recomendada: A.** Junto con D1 y D4 va en un ADR nuevo, el ADR-0016, como prevé `plan.md`.

### D3. Hasta cuándo se puede usar

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Solo con la batalla activa | Igual que al registrar la tirada: la batalla activa y el farmeador participando y habilitado (ADR-0008, F3) | La letra dice "durante una batalla, un Farmeador podrá activar una Skill". El resultado de una batalla terminada no cambia por una Skill | Una tirada procesada justo después del cierre no se puede reprocesar |
| B. Sin plazo | Mientras el evento sea válido, como las impugnaciones (ADR-0015) | Lo mismo que F18 | Una Skill comprada cambia el resultado de una batalla terminada |

**Recomendada: A.** A diferencia de una impugnación, que corrige un error y la resuelve un moderador, Second Chance es una Skill del juego, y la letra la limita a la batalla.

### D4. Cuántas veces por tirada

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Una por tirada | Una tabla de historia de `aura-rolls`, `second_chances` (la tirada, el evento invalidado, el farmeador y la foto de la Skill), con `UNIQUE (roll_id)` y append-only | Un doble clic no gasta dos unidades (el criterio protege los pedidos repetidos cuando se paga, como en las compras). Deja qué Second Chance invalidó cada evento, que la compensación no guarda (F16, R5) | Una tabla más |
| B. Una por evento | Cada evento nuevo se puede volver a reprocesar. La protege el `UNIQUE (event_id)` de las compensaciones | Sin tabla nueva | Con unidades suficientes, el farmeador repite hasta que le guste el resultado. No queda qué Skill produjo cada compensación |

**Recomendada: A.** El segundo pedido responde `409 SECOND_CHANCE_ALREADY_USED`.

### D5. Las impugnaciones pendientes del evento invalidado

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Quedan sin resolver | La lista del moderador no muestra las de eventos invalidados, y resolver una responde `409 EVENT_INVALIDATED` | Sin cambios en el modelo del ADR-0015. Cubre también una impugnación que llega a la vez que Second Chance | Quedan filas pendientes para siempre, aunque nadie las ve |
| B. Second Chance no se puede usar con impugnaciones pendientes | Responde `409` | El moderador resuelve antes | Un rival bloquea la Second Chance de otro impugnando, lo que el ADR-0015 quiso evitar |
| C. Se cierran solas | Second Chance guarda su resolución | La lista queda limpia | `dispute_resolutions` pide un moderador. Cambia el modelo del ADR-0015 |

**Recomendada: A.** Guillermo eligió C: con A la impugnación tampoco le llega a ningún moderador, y queda pendiente para siempre. Para C, la forma más chica de cambiar el modelo del ADR-0015:

- **Una decisión nueva, sin efecto (`VOIDED`).** `dispute_resolutions` admite `moderator_id` vacío solo con esa decisión, con un `CHECK`. Las otras dos decisiones siguen pidiendo moderador. Quién la cerró y por qué sale del evento invalidado y de su fila en `second_chances` (R6).
- **`disputes` expone una función** que cierra como sin efecto las pendientes de un evento. `src/index.ts` se la pasa a `aura-rolls`, como las demás.
- **Bloquea primero las impugnaciones del evento**, como impugnar y resolver (ADR-0015, punto 6). Así, una impugnación que llega a la vez que Second Chance espera, y después ve que el evento ya está invalidado (`409 EVENT_INVALIDATED`). Una resolución a la vez también espera, y después encuentra la impugnación ya cerrada (`409`, como una ya resuelta).

### D6. La Skill que tenía la tirada

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. El evento nuevo sale sin Skill | La compensación la devuelve (ADR-0015) y la unidad queda disponible para otra tirada | Es lo que ya hace el código. El farmeador no pierde la unidad | El evento nuevo no tiene la Skill que el farmeador armó |
| B. Se vuelve a reservar para el reproceso | La reserva vuelve a reservada | El evento nuevo se calcula como el original | Un estado de vuelta más en la reserva, y otra excepción al ADR-0015 |

**Recomendada: A.**

### Otros puntos

- **Validaciones:** la Second Chance tiene que estar habilitada, vigente y con una unidad disponible (ADR-0011, puntos 4 a 6). Si el Administrador la definió no consumible, no se descuenta, como las demás, y D4 la limita igual a una por tirada.
- **La tirada:** tiene que ser del farmeador y tener un evento válido. Una tirada pendiente, en revisión o rechazada responde `409`.
- **Orden de bloqueos:** primero la tirada (el `UPDATE` condicional), después el inventario de la Second Chance, y después la compensación con el orden del ADR-0014. El worker nunca bloquea el inventario de una Second Chance, porque no se puede armar, así que no hay espera en círculo.
- **Una tirada moderada** vuelve a la IA, y puede volver a moderación.
- **Logs y operaciones:** la operación en la misma transacción (ADR-0004). El log, después del commit, con `rollId`, `eventId` y `battleId`.
- **Métricas (R7):** la tirada vuelve a contar como pendiente mientras se reprocesa.
- **Bruno:** la unidad de Second Chance sale de `purchases`, que está en el tramo de Ollama. Va con el pendiente de Bruno de `TODO.md`.

## Acuerdo

Guillermo eligió D1.A, D2.A, D3.A, D4.A, D5.C y D6.A. D1, D2, D4 y D5 van en el ADR-0016, que reemplaza en parte el punto 5 del ADR-0015 (la decisión sin efecto, sin moderador). Se implementa:

- **Usar Second Chance (D2.A, D3.A):** `POST /rolls/:rollId/second-chance` (Farmeador), con la Skill que usa. La tirada tiene que ser suya y estar evaluada, con un evento válido, y la batalla tiene que estar activa con el farmeador participando, como al registrar una tirada (ADR-0008). La Skill tiene que tener el efecto Second Chance, estar habilitada y vigente, y el farmeador tiene que tener una unidad disponible (ADR-0011).
- **En una transacción, en este orden:**
  1. La batalla activa, con `FOR SHARE`, como al registrar una tirada (ADR-0008).
  2. La tirada pasa de evaluada a pendiente con un `UPDATE` condicional (ADR-0005). Si ya no estaba evaluada, responde `409`. Se guarda la fila en `second_chances` (D4.A).
  3. `skills` descuenta la unidad, si la Skill es consumible.
  4. `scoring` invalida el evento. Si ya estaba invalidado, se revierte todo con `409`.
  5. `disputes` bloquea las impugnaciones del evento. Si una ya lo anuló, se revierte todo con `409 EVENT_ALREADY_ANNULLED`; si no, cierra las pendientes como sin efecto (D5.C).
  6. `scoring` guarda la compensación con `dispute_id` en `null`, que devuelve la Skill que tenía la tirada (ADR-0015, D6.A).
  7. Se guardan la operación y el aviso de tirada registrada para la misma tirada.
- **Reprocesar (D1.A):** el worker de evaluación toma el aviso como el de una tirada nueva: llama a la IA y la tirada queda evaluada, en revisión o rechazada. La evaluación nueva genera su evento con su `source_id`, sin cambiar `aura_events` (ADR-0013). Las respuestas inválidas se cuentan desde el último cierre de la tirada (la última evaluación de la IA o la última decisión de un moderador), no desde el registro (ADR-0006, punto 7).
- **Una por tirada (D4.A):** `second_chances` (la tirada, el evento invalidado, el farmeador y la foto de la Skill) es de `aura-rolls`, con `UNIQUE (roll_id)` y append-only (ADR-0002). El segundo pedido responde `409 SECOND_CHANCE_ALREADY_USED`.
- **Impugnaciones pendientes (D5.C):** una migración agrega a `dispute_resolutions` la decisión `VOIDED` y deja `moderator_id` vacío solo con ella. La función de `disputes` bloquea primero las impugnaciones del evento, como impugnar y resolver.
- **Puertos:** `aura-rolls` ya recibe de `src/index.ts` las funciones de `battles` y `skills`, y ahora también recibe las de `disputes` y `scoring`, sin importar esos módulos (ADR-0015, punto 1).

Encontrado en la revisión del ADR-0016 con `adr-reviewer`, antes de implementar. Guillermo aprobó los cambios:

- **El efecto Second Chance no se edita:** el efecto de una Skill se podía cambiar, y una Skill con unidades reservadas que pasaba a Second Chance armaba una espera en círculo con el worker de eventos. Ahora `skills` no deja que una Skill pase a tener el efecto Second Chance ni que lo pierda. Se descartó descontar la unidad dentro de la compensación, porque la compensación pasaba a saber de dos Skills.
- **Un evento anulado no se reprocesa:** la anulación no completa `invalidated_at`, así que el evento parecía válido, y el farmeador recuperaba con Second Chance los puntos que le anuló un moderador. "Válido" quiere decir sin invalidar y sin compensar, y se vuelve a chequear con las impugnaciones bloqueadas.
- **La fila del evento es el punto de encuentro:** bloquear las impugnaciones del evento no frena una impugnación nueva si todavía no hay ninguna. Second Chance invalida el evento antes de tocar sus impugnaciones, e impugnar bloquea el evento con `FOR SHARE` y vuelve a mirar si está invalidado. Cambia `dispute()` de `disputes`.
- **La cuenta de respuestas inválidas:** contaba todas las de la tirada, así que una tirada que llegó a moderación por respuestas inválidas volvía con el límite cumplido. Cambia la consulta de `evaluation`.
- **Operaciones:** alcanza con la operación de Second Chance, que nombra la tirada, y con su fila en `second_chances`, que nombra el evento; las impugnaciones cerradas no dejan una cada una.
- **Métricas (R7):** el panel de Grafana de pendientes y el tiempo hasta el resultado de la IA cuentan mal una tirada reprocesada. Queda anotado como riesgo en el ADR, para la etapa 9.
- **Logs:** después del commit, con `rollId`, `eventId` y `battleId`.
- **Pruebas:** tests unitarios del caso de uso con adaptadores en memoria. Tests de integración contra Postgres: dos pedidos a la vez sobre la misma tirada, una Second Chance que cierra una impugnación pendiente y otra que devuelve la Skill armada. En Bruno, comprar una Second Chance, usarla, y ver el evento invalidado con su compensación, el inventario con una unidad menos y el pedido repetido con `409`.
