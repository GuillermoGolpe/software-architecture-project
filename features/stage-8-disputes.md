# Feature: impugnar y resolver un evento

- **Etapa:** 8
- **Responsable:** Guillermo
- **Requisitos:** F18, R4, R5, R6

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   Un farmeador que participa en una batalla impugna un evento de esa batalla con un motivo, y un moderador confirma o anula la impugnación. Si la anula se guarda una compensación que le devuelve el puntaje y la skill.

2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   El farmeador manda el evento y el motivo, se chequea que participe en la batalla del evento y se guarda la impugnación pendiente con su operación. El moderador ve las pendientes y resuelve una, si la confirma solo cambia el estado, y si la anula se guardan juntas la resolución, la compensación, la devolución de la skill y la operación.

3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Que dos moderadores resuelvan la misma impugnación a la vez, o que se impugne dos veces el mismo evento. Que impugne alguien que no participa en la batalla o un evento que no existe o que ya fue anulado.

4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Tests unitarios con adaptadores en memoria y de integración contra Postgres con dos resoluciones a la vez. En Bruno abordar ambos casos, y en el que se devuelven cosas que realmente se haga.

5. **¿Qué dudas o alternativas consideraron?**

   Si se puede impugnar cualquier evento de la batalla o solo los propios, si hay un plazo para impugnar, por ejemplo mientras la batalla está activa, y cuantas se admiten por evento.

## Revisión del agente

Revisada contra `requirements.md` (F12, F16, F17, F18, F19, R4, R5, R6), `criteria.md` ("un nuevo movimiento que compense el movimiento que se quiere corregir") y ADR-0001, ADR-0002, ADR-0004, ADR-0008, ADR-0011, ADR-0013 y ADR-0014. La compensación ya está (`features/stage-8-compensations.md`), y también la decisión de devolver la skill (D3.B de esa feature). La idea cubre la letra. Faltan dónde viven las impugnaciones, que es la decisión de arquitectura que `plan.md` deja para un ADR, y las tres dudas de la respuesta 5.

### D1. Dónde viven las impugnaciones

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Un módulo nuevo, `disputes` | Tiene sus tablas y sus rutas, y llama a `battles`, `scoring` y `skills` por su `index.ts`, con la transacción del que llama | Un dueño claro para F18 (ADR-0001). `scoring` sigue siendo solo el puntaje | Un módulo más, y lleva ADR |
| B. Dentro de `scoring` | `scoring` guarda la impugnación junto a sus eventos | Tiene los eventos a mano | `scoring` pasa a tener rutas, roles y moderación, que no son el puntaje. El worker y la API comparten el módulo |
| C. Dentro de `evaluation` | Junto a la moderación de tiradas (F17) | Ya tiene la lista del moderador y el chequeo de sus batallas | Mezcla clasificar una tirada con corregir un evento ya puntuado |

**Elegida: A.** La tabla de módulos del ADR-0001 le da F18 a `scoring`, pensando en la compensación, que ya quedó ahí. El resto de F18 son rutas, roles y moderación, que no son el puntaje. El ADR nuevo reemplaza esa fila del ADR-0001, como hizo el ADR-0014 con `rankings`, y lleva también el modelo de D5.

### D2. Quién puede impugnar

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Cualquier participante de la batalla del evento | Se chequea con la participación de `battles` (ADR-0008), que ya usa el registro de tiradas | Cubre los dos casos: el rival que ve una tirada inflada y el dueño al que la IA le restó de más | Un rival puede impugnar por táctica (el moderador la confirma) |
| B. Solo los otros participantes | Igual que A, pero sin el dueño | Nadie impugna a su favor | El dueño no tiene cómo quejarse de una pérdida injusta |
| C. Solo el dueño del evento | | Simple | Nadie puede frenar una tirada inflada de un rival, que es el caso del ADR-0006 |

**Elegida: A.** La letra dice "un participante", sin más.

### D3. Hasta cuándo se puede impugnar

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Sin plazo | Mientras el evento sea válido, aunque la batalla haya terminado | Una tirada del final, que la IA procesa después de cerrar, también se puede impugnar | El resultado de una batalla terminada todavía puede cambiar |
| B. Solo con la batalla activa | Se chequea el estado de la batalla | El resultado queda fijo al terminar | Los eventos del final quedan sin impugnar |

**Elegida: A.** La letra no pone plazo. Como el evento nunca se modifica, un cambio después del cierre queda explicado por su compensación (R5).

### D4. Cuántas impugnaciones por evento

El evento es el Evento de Aura que generó una tirada, no la batalla.

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Una por evento | La primera gana | Simple | Un farmeador impugna con un motivo falso, se la confirman y nadie más puede impugnar ese evento |
| B. Una pendiente a la vez | Después de una confirmación se puede impugnar de nuevo | Nadie bloquea a los demás | El mismo farmeador puede impugnar una y otra vez |

**Elegida: ninguna.** Guillermo descartó A, porque un farmeador podría impugnar con un motivo falso y así impedir que otro impugne ese evento, y propuso una impugnación por participante y evento: cada participante impugna el evento una vez, con su motivo. Nadie bloquea a los demás y nadie repite. Si el moderador anula el evento, se cierran también las otras impugnaciones pendientes de ese evento, porque ya no hay nada que compensar. Si confirma una, las otras siguen, porque cada una tiene su motivo.

### D5. Cómo se guarda la resolución

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Dos tablas de historia | `disputes` (evento, batalla, quién impugna, motivo) y `dispute_resolutions` (impugnación, moderador, confirmada o anulada) con `UNIQUE (dispute_id)`, las dos append-only | Como `moderation_decisions`: si dos moderadores resuelven a la vez, gana uno, y lo garantiza la base (R4, ADR-0002). Quién impugnó y quién resolvió queda en filas que no cambian (R6) | Una tabla más, y la lista de pendientes las une |
| B. Una tabla con estado | `status` pasa de pendiente a confirmada o anulada con un `UPDATE` condicional, y el trigger solo deja cambiar esas columnas una vez | Una sola tabla | Otra excepción al trigger de historia, como `invalidated_at` |

**Elegida: A.**

### D6. Cómo vuelve la skill

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Un estado nuevo, devuelta | La reserva pasa de consumida a devuelta, y la unidad vuelve a disponible | El historial distingue una skill que nunca se usó de una que se usó y se devolvió (R5, F19) | Un estado más |
| B. Reusar liberada | De consumida a liberada | Sin migración del estado | Liberada quiere decir que no se aplicó, y acá sí se aplicó |

**Elegida: A.** Si el evento no tenía skill, no hace nada.

### Cómo leemos "anular"

La letra dice que el moderador puede "confirmar o anular la impugnación", y después que "la anulación" genera un movimiento compensatorio. Leído al pie de la letra, anular la impugnación sería rechazarla, y entonces no habría nada que compensar. La idea sigue la otra lectura: confirmar es darle la razón al evento, y anular es anular el evento con su compensación. Va escrito como supuesto en el ADR.

### Otros puntos

- **Second chance:** un evento invalidado ya no se impugna. Si el evento tiene impugnaciones pendientes, second chance decide en su tarea qué hace con ellas.
- **Moderador:** no resuelve impugnaciones de batallas en las que participa, igual que con las tiradas (D3.C de `stage-4-moderation.md`).
- **F19:** el historial ya muestra la compensación con su impugnación. Mostrar también el motivo y quién resolvió va con las lecturas de la etapa 6 (`TODO.md`).

## Acuerdo

Guillermo eligió D1.A, D2.A, D3.A, D5.A y D6.A. En D4 no eligió ninguna opción y propuso una impugnación por participante y evento. D1 y D5 van en el ADR-0015, que reemplaza la fila de F18 en la tabla de módulos del ADR-0001. Se implementa:

- **Módulo `disputes` (D1.A):** sus tablas, sus rutas y su `index.ts`. Lee el evento y lo compensa con `scoring`, pide las batallas de un usuario a `battles` y devuelve la skill con `skills`, siempre por su `index.ts`.
- **Impugnar (D2.A, D3.A, D4):** `POST /disputes` (Farmeador) con el evento y el motivo, de 1 a 2000 caracteres. El evento tiene que existir y no estar invalidado ni anulado, y el farmeador tiene que participar en su batalla, esté como esté la batalla. `UNIQUE (event_id, farmer_id)`. Se guardan la impugnación y su operación.
- **Pendientes:** `GET /disputes` (Moderador), de la más vieja a la más nueva, como mucho 100 y sin las de las batallas en las que participa.
- **Resolver (D5.A):** `POST /disputes/:id/resolution` (Moderador) con confirmar o anular, en una transacción. Se bloquean primero las impugnaciones del evento, así dos resoluciones del mismo evento van de a una. La resolución se guarda en `dispute_resolutions` con `UNIQUE (dispute_id)`, y una ya resuelta responde `409`. Al anular se guarda la compensación con la impugnación, que también devuelve la skill, y se cierran como anuladas las otras pendientes del evento. Si el evento ya estaba compensado, no se compensa ni se devuelve nada de nuevo. Cada resolución guarda su operación.
- **Skill (D6.A):** `skills` expone una función que pasa la reserva de la tirada de consumida a devuelta y suma una unidad disponible. Una migración agrega el estado. Si la tirada no tenía skill, no hace nada.

Encontrado en la revisión del código, después de implementar. Guillermo aprobó los dos cambios:

- **La skill vuelve dentro de la compensación:** devolverla después de compensar bloqueaba el global antes que el inventario, al revés del orden del ADR-0014. Una anulación y un evento del worker del mismo farmeador y la misma skill en otra batalla podían esperarse en círculo. Ahora `createEventCorrections` recibe la función de `skills`, y la compensación devuelve la skill antes de mover el puntaje, como el worker la aplica antes de moverlo. Second chance también la recibe de vuelta al compensar.
- **Un evento anulado no admite más acciones:** impugnarlo responde `409 EVENT_ALREADY_ANNULLED`. Impugnar también bloquea las impugnaciones del evento, así una que llega a la vez que la anulación espera y después ve que el evento ya se anuló.
- **Historia:** las dos tablas son append-only (ADR-0002).
- **Logs:** después del commit, con `eventId`, `battleId` y `disputeId`, que se suma a la lista de campos de `AGENTS.md`.
- **Pruebas:** tests unitarios de los casos de uso con adaptadores en memoria. Tests de integración contra Postgres: dos resoluciones a la vez, una anulación que mueve los dos puntajes y devuelve la skill, y otra que cierra las pendientes. En Bruno, impugnar el evento épico con Double Aura y anularlo, ver que el puntaje y la skill vuelven, y confirmar otra impugnación.
