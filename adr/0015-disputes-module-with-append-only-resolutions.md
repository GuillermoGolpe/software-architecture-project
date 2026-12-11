# ADR-0015 - Módulo `disputes` con impugnaciones y resoluciones append-only

## Equipo

- Guillermo Golpe

## Fuerzas

- **"Permite a un participante impugnar un evento indicando el motivo"** y **"el Moderador puede confirmar o anular la impugnación"** (F18). La anulación "no elimina ni modifica el evento original; genera un movimiento compensatorio que deja constancia de la corrección".
- **"Deberá poder determinarse qué usuario registró, moderó, impugnó o modificó cada elemento"** (R6).
- **Dos moderadores pueden resolver la misma impugnación a la vez**, y un pedido repetido no puede duplicar puntajes ni cambios de estado (R4). El ADR-0002 nombra el caso: "dos moderadores sobre la misma tirada o la misma impugnación".
- **La historia no se borra por correcciones** (R5). Cada corrección del puntaje es una compensación de `scoring`, con la impugnación que la originó (ADR-0014). La anulación no invalida el evento: eso solo lo hace Second Chance.
- **El ADR-0001 le dio F18 a `scoring`**, pensando en la compensación, que ya quedó ahí (`features/stage-8-compensations.md`). El resto de F18 son rutas, roles, la lista del moderador y el chequeo de sus batallas, que no son el puntaje.
- **Las impugnaciones cruzan módulos:** el evento y la compensación son de `scoring`, los participantes de `battles` (ADR-0008) y la reserva de la Skill de `skills` (ADR-0011). El equipo decidió que la anulación devuelve la Skill usada (D3.B de `features/stage-8-compensations.md`). Esa feature dejaba la devolución fuera de la compensación, en la anulación; este ADR la pasa a la compensación por el orden de bloqueos (ver la Justificación).
- **La letra es ambigua con "anular":** leída al pie de la letra, anular la impugnación sería rechazarla, y entonces no habría nada que compensar. La viñeta siguiente dice que "la anulación" genera el movimiento compensatorio.
- **Criterio del equipo:** "realizar un nuevo movimiento que compense el movimiento que se quiere corregir, sin alterar el movimiento original"; las operaciones en la tabla global `operations`; con dos moderadores sobre lo mismo, "gana el primero".

**Requisitos relacionados:** F18, R4, R5, R6. También F16 (la Skill que se devuelve y Second Chance), F9 y F10 (el evento y el puntaje que se compensan), F19 (el historial, que muestra la compensación con su impugnación) y F17 (el mismo chequeo de las batallas del moderador). Indirectos: F12 (el puntaje que se consulta cambia con cada compensación) y F11 (una compensación puede generar Aura Moments, punto 4 del ADR-0014).

## Decisión

Nosotros haremos:

1. **Un módulo nuevo, `disputes`, dueño de F18.** Este ADR reemplaza en parte al ADR-0001: en su tabla de módulos, F18 pasa de `scoring` a `disputes`. `scoring` sigue siendo dueño de la compensación, que `disputes` llama dentro de la transacción de la resolución, que abre `disputes` (regla 6 del ADR-0001). `disputes` no importa otros módulos: declara sus puertos (leer el evento, compensarlo y las batallas de un usuario) y `src/index.ts` le pasa las funciones públicas de `scoring` y `battles`, como el punto 7 del ADR-0014. De la misma forma, la compensación recibe de `skills` la función que devuelve la Skill de la tirada, y la llama después de bloquear la batalla y antes de mover el puntaje y el global.
2. **Anular es anular el evento.** Confirmar le da la razón al evento y no mueve el puntaje. Anular guarda la compensación del evento con la impugnación y devuelve la Skill: la reserva de la tirada pasa de consumida a un estado nuevo, devuelta, y la unidad vuelve a las disponibles. Esto completa el modelo de reservas del ADR-0011 (reservada, consumida o liberada), y en el historial distingue una Skill consumida que se devolvió de una liberada (R5). Si la tirada no tenía Skill, o su reserva quedó liberada (no se aplicó o no es consumible, y la unidad ya volvió), no se devuelve nada. Es el supuesto que tomamos ante la ambigüedad de la letra.
3. **Puede impugnar cualquier participante de la batalla del evento**, incluido su dueño, esté como esté la batalla: no hay plazo mientras el evento sea válido. Un evento invalidado por Second Chance o ya anulado no admite más impugnaciones.
4. **Una impugnación por participante y evento**, con `UNIQUE (event_id, farmer_id)`. Así un farmeador no bloquea a los demás impugnando con un motivo falso, y tampoco impugna el mismo evento una y otra vez. Al anular el evento, las otras impugnaciones pendientes de ese evento se cierran como anuladas en la misma transacción.
5. **Dos tablas de historia:** `disputes` (el evento, la batalla, quién impugna y el motivo) y `dispute_resolutions` (la impugnación, el moderador y si se confirmó o se anuló), con `UNIQUE (dispute_id)`. Las dos son append-only, con los triggers del ADR-0002. Una impugnación pendiente es una sin resolución.
6. **Las acciones sobre un evento van de a una.** Impugnar y resolver bloquean primero las impugnaciones del evento, y después la compensación sigue el orden de bloqueos del ADR-0014 (la secuencia y el puntaje de la batalla, la reserva y el inventario de la Skill, el global). Así, este ADR completa ese orden con un paso previo, como el ADR-0014 completó el del ADR-0013. Si dos moderadores resuelven la misma impugnación, el segundo choca con `UNIQUE (dispute_id)` y recibe `409`. Si el evento ya estaba compensado, no se compensa ni se devuelve nada de nuevo.
7. **Un moderador no resuelve impugnaciones de batallas en las que participa**, como con las tiradas (F17).
8. **Impugnar y resolver dejan su operación** en `operations`, en la misma transacción que su fila (ADR-0004).

## Justificación

Un módulo propio le da a F18 un dueño claro, que es lo que pide el ADR-0001. Dejarlo en `scoring` le sumaba rutas, roles y moderación a un módulo que hoy es solo el puntaje y que ya concentra F9, F10 y F11. La compensación queda en `scoring` porque mueve su puntaje, con sus bloqueos y su secuencia (ADR-0014), y `disputes` la llama dentro de la misma transacción: la resolución, la compensación, la Skill y la operación se guardan juntas o no se guarda nada (ADR-0002).

Las dos tablas de historia siguen la forma de `moderation_decisions`: la garantía de "gana el primero" la da la base con una restricción única, sin columnas de estado que el trigger de historia tenga que dejar cambiar (ADR-0002). Quién impugnó y quién resolvió quedan en filas que no cambian (R6).

Una impugnación por participante y evento evita que alguien use la impugnación para bloquear a otros: con una sola por evento, un motivo falso confirmado dejaba el evento sin revisar. Una anulación cierra las otras pendientes porque ya no hay nada que compensar. Una confirmación no, porque cada impugnación tiene su motivo.

Bloquear primero las impugnaciones del evento evita que dos anulaciones de impugnaciones distintas del mismo evento se esperen en círculo: cada una tendría su resolución y esperaría la de la otra para cerrarla. También hace que una impugnación que llega a la vez que la anulación vea que el evento ya se anuló. Como el worker de eventos nunca toca esas filas, el orden del ADR-0014 se mantiene.

La Skill vuelve dentro de la compensación, antes de mover el puntaje, por el mismo orden. Si se devolvía después de compensar, la anulación tomaba el global antes que el inventario, al revés que el worker. Entonces una anulación y un evento del worker del mismo farmeador y la misma Skill, en otra batalla, podían esperarse en círculo.

Sin plazo, una tirada del final de la batalla, que la IA procesa después del cierre, también se puede impugnar. Como el evento nunca cambia, una corrección después del cierre queda explicada por su compensación (R5).

### Impacto en los atributos de calidad (ISO/IEC 25010:2023)

| Característica | Efecto | Justificación |
|---|---|---|
| Adecuación funcional | + | Cubre las tres viñetas de F18 y deja quién impugnó y quién resolvió (R6). |
| Eficiencia de desempeño | = | Impugnar y resolver son pedidos poco frecuentes. La anulación toma el bloqueo de la batalla como un evento más (ADR-0014). Como costo menor, mientras dura, los eventos del worker de esa batalla esperan su fila de `battle_sequences`; es una transacción corta y no afecta la recepción de tiradas (R2). |
| Compatibilidad | = | Sin servicios externos nuevos. |
| Capacidad de interacción | + | Cada participante impugna "indicando el motivo" (F18) y nadie lo bloquea. Los errores tienen su código (impugnación repetida, ya resuelta). |
| Fiabilidad | + | La resolución, la compensación, la Skill y la operación se guardan juntas o nada (ADR-0002). Una resolución repetida no mueve el puntaje dos veces (R4). |
| Seguridad | + | Solo un participante impugna y solo un moderador ajeno a la batalla resuelve. Las dos tablas no se modifican ni se borran, y cada paso queda en `operations` (R6). |
| Mantenibilidad | + | `scoring` sigue siendo solo el puntaje, y `disputes` se prueba con adaptadores en memoria de sus puertos. Como costo, un módulo más con tres puertos hacia otros módulos. |
| Flexibilidad | = | No cambia cómo se adapta o se escala el sistema: `disputes` depende de los otros módulos por puertos, que se pueden reemplazar como los demás. |
| Protección (safety) | = | No aplica. |

## Estado

Aceptada. Reemplaza en parte al ADR-0001 (F18 en `scoring`), y la reemplaza en parte el ADR-0016 (una resolución de Second Chance no tiene moderador).

## Consecuencias

- Se adoptó por: F18 tiene un dueño claro, y `scoring` no suma rutas ni moderación. Alivia en parte el riesgo que el ADR-0014 aceptó, de que `scoring` concentre F9, F10, F11, F16 y F18.
- Se adoptó por: dos moderadores sobre la misma impugnación, o una resolución repetida, no mueven el puntaje dos veces (R4), y la garantía está en la base.
- Se adoptó por: nadie puede bloquear la impugnación de un evento con un motivo falso.
- Se adoptó a pesar de: un módulo más, con tres puertos hacia `scoring` y `battles`.
- Se adoptó a pesar de: el resultado de una batalla terminada todavía puede cambiar por una anulación.
- Se adoptó a pesar de: un rival puede impugnar por táctica. El moderador la confirma, y como es una por participante, no puede repetirla.
- Riesgo: la lectura de "anular" es un supuesto. Si la cátedra la interpreta al revés, cambia qué decisión compensa, no el modelo.
- Consecuencia para Second Chance (F16): como la Skill vuelve dentro de la compensación, Second Chance la devuelve siempre al compensar el evento que invalida. Ya no lo decide en su tarea, como preveía `features/stage-8-compensations.md`.
- Contempla a futuro: Second Chance decide en su tarea qué hace con las impugnaciones pendientes de un evento que invalida. El historial (F19) puede sumar el motivo y quién resolvió con una lectura de `disputes`, con las lecturas de la etapa 6.
- La tabla de módulos del ADR-0001 sigue nombrando F18 en `scoring`: su estado y `adr/README.md` dicen que este ADR lo reemplaza en parte.

### Opción rechazada: impugnaciones dentro de `scoring`

`scoring` tiene los eventos a mano, pero sumaba rutas, roles, la lista del moderador y el chequeo de sus batallas a un módulo que es solo el puntaje y que comparten la API y el worker.

### Opción rechazada: impugnaciones dentro de `evaluation`

Ya tiene la lista del moderador y el chequeo de sus batallas, pero mezcla clasificar una tirada antes de puntuarla con corregir un evento ya puntuado.

### Opción rechazada: una sola impugnación por evento

Era la más simple, pero un farmeador podía impugnar con un motivo falso y, si se confirmaba, nadie más podía impugnar ese evento.

### Opción rechazada: una impugnación pendiente por evento

Nadie bloqueaba a los demás, pero el mismo farmeador podía impugnar el mismo evento una y otra vez después de cada confirmación.

### Opción rechazada: una tabla con columna de estado

Una sola tabla, pero sumaba otra excepción al trigger de historia, como `invalidated_at`, en lugar de dejar que la base elija al primer moderador con una restricción única.

### Opción rechazada: solo con la batalla activa

El resultado quedaba fijo al terminar, pero los eventos del final, que la IA procesa después del cierre, quedaban sin poder impugnarse.

## Material de referencia

- `features/stage-8-disputes.md` y `features/stage-8-compensations.md`.
- ADR-0001, ADR-0002, ADR-0004, ADR-0008, ADR-0011, ADR-0013 y ADR-0014.
- `criteria.md`: corregir con un movimiento compensatorio y "gana el primero" con dos moderadores.
- Bass, Clements y Kazman, *Software Architecture in Practice*: tácticas de modificabilidad (aumentar la cohesión, reducir el acoplamiento).
- [Documentación de PostgreSQL: bloqueo explícito de filas](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS).
- Plantilla basada en [ADR-template de Paulo Merson](https://github.com/pmerson/ADR-template/blob/master/ADR-template_es-ES.md).
