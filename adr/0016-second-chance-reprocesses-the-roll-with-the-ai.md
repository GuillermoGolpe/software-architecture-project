# ADR-0016 - Second Chance en `aura-rolls`: reprocesa la tirada con la IA, una vez por tirada, y deja sin efecto las impugnaciones pendientes

## Equipo

- Guillermo Golpe

## Fuerzas

- **"Second Chance: permite solicitar un nuevo procesamiento de una tirada"** (F16). La letra no dice si el nuevo procesamiento vuelve a llamar a la IA o solo rehace el evento. El ADR-0005 lo dejó para la etapa 8: solo permite publicar un aviso nuevo para la misma tirada, y si se vuelve a llamar a la IA, hace falta "su propio cambio de estado".
- **"Una misma tirada no genera más de un evento válido, salvo regla explícita que habilite un nuevo procesamiento"** (F9). Second Chance es esa regla. El evento anterior se invalida (`invalidated_at`, ADR-0013) y su puntaje se compensa (ADR-0014, punto 2).
- **El evento se deduplica por su evaluación de origen**, con `UNIQUE (source_id)` (ADR-0013). Rehacerlo con la misma evaluación no genera nada. Además, las reglas de una batalla no cambian (ADR-0010), así que con la misma evaluación el resultado sería el mismo.
- **"Durante una batalla, un Farmeador podrá activar una Skill disponible"** (F16). La unidad se paga, y el criterio del equipo protege los pedidos repetidos del usuario cuando hay un pago de por medio, "porque un doble clic serían dos cobros" (R4).
- **Trazabilidad:** cada cambio de puntaje identifica las Skills y el evento, y la historia no se borra (R5). La compensación no guarda qué Skill la produjo. Se registra quién hizo cada operación (R6).
- **Un evento con impugnaciones pendientes puede invalidarse.** El ADR-0015 ya no admite impugnaciones nuevas sobre un evento invalidado, y dejó para esta tarea qué pasa con las pendientes. Su modelo exige un moderador en cada resolución.
- **Un evento anulado por una impugnación sigue sin `invalidated_at`:** la anulación solo lo compensa (ADR-0015). Un evento puede haberse anulado aunque no esté invalidado.
- **La compensación devuelve la Skill que tenía la tirada** (ADR-0015). Second Chance no usa la tabla de reservas, y armarla al registrar la tirada responde `409` (`features/stage-8-skill-reservation.md`, D4.A). El efecto de una Skill hoy se puede editar (ADR-0011).
- **Criterio del equipo:** una sola Skill por tirada, consumida solo si está vigente, fue adquirida y cumple sus condiciones; corregir con "un nuevo movimiento que compense el movimiento que se quiere corregir"; las operaciones en `operations`.

**Requisitos relacionados:** F16, F9, R4, R5, R6. También F7 y F17 (la tirada vuelve a la IA y puede volver a moderación), F10 (el evento nuevo suma una vez), F13 (la edición de las Skills), F18 (las impugnaciones pendientes y los eventos anulados), R3 (con la IA caída, la tirada espera en la cola), R7 (la tirada vuelve a contar como pendiente) y R9 (la consistencia de la IA). Indirectos: F11 (la compensación y el evento nuevo pueden generar Aura Moments), F12 y F19 (el historial muestra el evento invalidado, su compensación y el evento nuevo).

## Decisión

Nosotros haremos:

1. **Second Chance vive en `aura-rolls`**, que es dueño de la tirada, de su estado y de su aviso. El Farmeador la usa con `POST /rolls/:rollId/second-chance`, con la Skill que usa, sobre una tirada suya cuyo evento es válido: no invalidado ni compensado. La batalla tiene que estar activa y él tiene que participar, igual que al registrar una tirada (ADR-0008). La Skill tiene que tener el efecto Second Chance, estar habilitada y vigente, y el farmeador tiene que tener una unidad disponible (ADR-0011, puntos 4 a 6). `aura-rolls` no importa otros módulos: ya recibe de `src/index.ts` las funciones de `battles` y `skills`, y ahora también recibe las de `disputes` y `scoring`, como `disputes` en el punto 1 del ADR-0015.
2. **Reprocesar es volver a llamar a la IA.** La tirada pasa de evaluada a pendiente con un `UPDATE` condicional, y se publica otra vez el aviso de tirada registrada (ADR-0005). El worker de evaluación la procesa como a una tirada nueva, así que puede terminar evaluada, en revisión o rechazada. Una evaluación nueva genera su evento con su propio `source_id`, sin cambiar `aura_events` (ADR-0013). `evaluation` cuenta las respuestas inválidas de la IA (ADR-0006, punto 7) solo desde el último cierre de la tirada: la última evaluación de la IA o la última decisión de un moderador. Así una tirada reprocesada empieza con la cuenta en cero.
3. **Una Second Chance por tirada.** `second_chances` es una tabla de historia de `aura-rolls`. Guarda la tirada, el evento invalidado, el farmeador y la foto de la Skill, con `UNIQUE (roll_id)` y los triggers append-only del ADR-0002. El evento no lleva clave foránea, porque es de otro módulo, como `aura_events.roll_id`. Si la tirada ya tiene su Second Chance, el pedido responde `409 SECOND_CHANCE_ALREADY_USED`.
4. **El efecto Second Chance no se edita.** `skills` no deja que una Skill pase a tener el efecto Second Chance ni que lo pierda. Así una Second Chance nunca tiene reservas, y ni el worker de eventos ni una compensación bloquean su inventario.
5. **Todo en una transacción, en este orden:**
   1. la batalla activa, con `FOR SHARE` (ADR-0008);
   2. la tirada, con el `UPDATE` condicional, y la fila de `second_chances`;
   3. el descuento de la unidad en `skills`, si la Skill es consumible;
   4. la invalidación del evento en `scoring`. Si ya estaba invalidado, se revierte todo con `409`;
   5. las impugnaciones del evento: si una ya anuló el evento, se revierte todo con `409 EVENT_ALREADY_ANNULLED`; si no, se cierran las pendientes;
   6. la compensación de `scoring` con `dispute_id` en `null`, que devuelve la Skill de la tirada y sigue el orden de bloqueos del ADR-0014;
   7. la operación (ADR-0004) y el aviso.
6. **Las impugnaciones pendientes del evento quedan sin efecto.** Este ADR reemplaza en parte el punto 5 del ADR-0015: `dispute_resolutions` suma la decisión sin efecto (`VOIDED`), la única que se guarda sin moderador, y la base lo controla con un `CHECK`. `disputes` expone la función que las cierra. Alcanza con la operación de Second Chance, que nombra la tirada, y con su fila en `second_chances`, que nombra el evento: las impugnaciones cerradas no dejan una operación cada una.
7. **La fila del evento es el punto de encuentro con las impugnaciones.** Second Chance invalida el evento antes de tocar sus impugnaciones. Impugnar bloquea el evento con `FOR SHARE` antes que sus impugnaciones, y después vuelve a mirar si está invalidado. Esto completa el punto 6 del ADR-0015.
8. **El evento nuevo sale sin la Skill que tenía la tirada.** La compensación la devuelve y la unidad queda disponible para otra tirada.

## Justificación

Reprocesar con la misma evaluación no cambia nada: las reglas de la batalla son fijas (ADR-0010), así que el evento nuevo sería igual al anterior, y además `UNIQUE (source_id)` lo toma como repetido. Volver a llamar a la IA es el único "nuevo procesamiento" que puede dar otro resultado. Es también el camino que dejaron preparado el ADR-0005 (un aviso nuevo para la misma tirada), el ADR-0006 (varias evaluaciones por tirada) y el ADR-0013 (un evento nuevo por cada evaluación nueva). Por eso no hay que tocar las tablas de `evaluation` ni las de `scoring`. Sí cambia desde cuándo `evaluation` cuenta las respuestas inválidas. Si contara todas las de la tirada, una tirada que llegó a moderación por respuestas inválidas volvería con el límite ya cumplido, e iría a revisión sin llamar a la IA.

`aura-rolls` ya es dueño del estado de la tirada y publica su aviso en la misma transacción (ADR-0005). Reprocesar es un cambio de estado de la tirada, así que no hace falta otro módulo. `skills`, `disputes` y `scoring` siguen haciendo cada uno lo suyo, por funciones que recibe desde `src/index.ts`.

Con una Second Chance por tirada, el farmeador no puede repetir hasta que le guste el resultado. Un doble clic tampoco gasta dos unidades: el segundo pedido encuentra la tirada pendiente y el `UPDATE` condicional no la cambia. Cuando la tirada vuelve a estar evaluada, lo frena `UNIQUE (roll_id)`. Para que el farmeador reciba siempre el mismo código, se mira `second_chances` antes. El repetido responde `409` y no la respuesta original, porque Second Chance no tiene una clave de idempotencia como el registro de la tirada: el criterio pide que no se cobre dos veces, y eso lo garantiza la base (R4, ADR-0002). La fila de `second_chances` también deja registrado qué Second Chance invalidó cada evento, con la Skill como estaba (F16, R5), algo que la compensación no guarda.

Un evento ya anulado por una impugnación no se puede reprocesar. Si se pudiera, el farmeador gastaría la unidad y recuperaría con el evento nuevo los puntos que un moderador le anuló. Por eso "válido" quiere decir sin invalidar y sin compensar, y se vuelve a chequear con las impugnaciones bloqueadas: una anulación que llega a la vez termina primero, y Second Chance la ve.

Las impugnaciones pendientes de un evento invalidado ya no tienen nada que corregir. Si quedaran abiertas, ningún moderador las resolvería nunca. Si Second Chance no se pudiera usar con impugnaciones pendientes, un rival podría bloquear la Skill de otro impugnando, que es lo que el ADR-0015 quiso evitar. Cerrarlas sin efecto deja la lista del moderador limpia, y quién las cerró sale del evento invalidado y de su fila en `second_chances` (R6). Que el `CHECK` permita el moderador vacío solo con esa decisión mantiene la garantía del ADR-0015 para las otras dos.

Bloquear las impugnaciones del evento no alcanza para frenar una impugnación nueva: si todavía no hay ninguna, no hay filas que bloquear. La fila del evento siempre existe. Second Chance la toma al invalidarla, e impugnar la toma con `FOR SHARE`, así que uno de los dos espera al otro. Si Second Chance va primero, la impugnación ve el evento invalidado y responde `409`. Si la impugnación va primero, Second Chance la encuentra pendiente y la cierra.

El orden de bloqueos no forma esperas en círculo:

- La batalla se toma con `FOR SHARE`, como al registrar una tirada, y su cambio de estado no toca tiradas.
- La tirada va antes que cualquier inventario, como en el worker de evaluación y en la moderación.
- El inventario de una Second Chance solo lo bloquean Second Chance y las compras, que bloquean una sola fila. Como el efecto no se puede editar, una Second Chance nunca queda reservada, y ni el worker de eventos ni una compensación lo bloquean.
- Después, el evento, sus impugnaciones y la compensación van en el mismo orden que impugnar y resolver (ADR-0015) y que el ADR-0014.

Que el efecto no se edite es una restricción chica: Second Chance no modifica un evento, sino que reprocesa la tirada. Una Skill que pasara a Second Chance con unidades reservadas, o que dejara de serlo con unidades ya usadas, no tendría un significado claro.

Solo con la batalla activa porque Second Chance es una Skill del juego, y la letra la limita a la batalla. Una impugnación, en cambio, corrige un error y la resuelve un moderador, y por eso no tiene plazo (ADR-0015).

Suposición: la IA puede dar otro resultado al reprocesar. Con temperatura 0 tiende a repetir la clasificación (R9), así que muchas veces el evento nuevo va a ser igual al anterior.

### Impacto en los atributos de calidad (ISO/IEC 25010:2023)

| Característica | Efecto | Justificación |
|---|---|---|
| Adecuación funcional | + | Cubre Second Chance (F16) como la regla de reprocesamiento de F9. No deja impugnaciones colgadas ni reprocesa eventos anulados (F18). Como costo, el efecto de una Skill ya no se puede cambiar de o hacia Second Chance, un recorte de F13 justificado arriba. |
| Eficiencia de desempeño | = | Es un pedido poco frecuente. La tirada reprocesada pasa otra vez por la cola de la IA, como una tirada nueva, y suma una evaluación más a su ritmo (R1). |
| Compatibilidad | = | Sin servicios externos nuevos. |
| Capacidad de interacción | = | Un endpoint más, con sus códigos de error (ya usada, evento no válido o anulado, batalla no activa). El resultado puede tardar lo que tarde la IA. |
| Fiabilidad | + | La unidad, la invalidación, el cierre de las impugnaciones, la compensación y el aviso se guardan juntos o nada (ADR-0002). Un pedido repetido no gasta dos unidades ni reprocesa dos veces (R4). Con la IA caída, la tirada espera en la cola (R3). |
| Seguridad | + | Solo el dueño de la tirada la reprocesa, y la operación queda en `operations`. Quién dejó sin efecto cada impugnación queda trazado (R6). |
| Mantenibilidad | = | No cambia las tablas de `evaluation` ni de `scoring`. Como costo, `aura-rolls` suma puertos hacia `disputes` y `scoring`; `dispute_resolutions` suma una excepción a la regla de que toda resolución tiene moderador; y cambian la cuenta de respuestas inválidas de `evaluation` y el bloqueo al impugnar de `disputes`. |
| Flexibilidad | = | Sin efecto. |
| Protección (safety) | = | No aplica. |

## Estado

Aceptada. Reemplaza en parte al ADR-0011 (el efecto Second Chance no se edita) y al ADR-0015 (una resolución de Second Chance no tiene moderador, punto 5 del ADR-0015).

## Consecuencias

- Se adoptó por: el reprocesamiento puede dar otro resultado, sin cambiar las tablas de `evaluation` ni de `scoring`.
- Se adoptó por: un doble clic no gasta dos unidades, y queda qué Second Chance invalidó cada evento (R4, R5).
- Se adoptó por: ninguna impugnación queda pendiente para siempre, nadie bloquea una Second Chance impugnando, y un evento anulado no se recupera con Second Chance.
- Se adoptó a pesar de: con temperatura 0, la IA suele repetir el resultado (R9).
- Se adoptó a pesar de: la tirada puede terminar en moderación o rechazada, y entonces el farmeador se queda sin evento: perdió el puntaje del evento anterior y la unidad.
- Se adoptó a pesar de: `dispute_resolutions` admite una resolución sin moderador, solo para la decisión sin efecto.
- Se adoptó a pesar de: el Administrador ya no puede cambiar el efecto de una Skill de o hacia Second Chance. Tiene que crear otra.
- Se adoptó a pesar de: el evento nuevo no tiene la Skill que el farmeador había armado, aunque la unidad vuelve a su inventario.
- Riesgo: el panel de Grafana de tiradas pendientes resta las resueltas a las registradas, y una tirada reprocesada se resuelve dos veces con un solo registro. Además, el tiempo hasta el resultado de la IA se mide desde el registro, así que una tirada reprocesada lo infla. El gauge de pendientes sí cuenta bien (R7). Se ajusta en la etapa 9.
- Riesgo: la etapa 6 agrega lecturas a `aura-rolls` mientras esta tarea le suma Second Chance (ADR-0014). Se coordina en la revisión del dueño del módulo.
- Contempla a futuro: el historial (F19) puede mostrar la Second Chance de cada evento invalidado con una lectura de `second_chances`, junto con las lecturas de la etapa 6.
- El punto 5 del ADR-0015 sigue diciendo que cada resolución tiene moderador: su estado y `adr/README.md` dicen que este ADR lo reemplaza en parte.

### Opción rechazada: rehacer el evento con la misma evaluación

No volvía a la cola de la IA ni a moderación, pero chocaba con `UNIQUE (source_id)` del ADR-0013, y como las reglas de la batalla son fijas, el evento nuevo salía igual al anterior, solo que sin la Skill.

### Opción rechazada: mandar la tirada directo a moderación

Un humano podía dar otro resultado, pero cargaba a los moderadores con tiradas que la IA ya clasificó con confianza, y la letra no lo sugiere.

### Opción rechazada: Second Chance en `skills` o en un módulo nuevo

`skills` pasaba a orquestar tiradas y eventos, que no son suyos. Un módulo nuevo era un dueño para un solo endpoint, sin tablas propias que no fueran de otro módulo.

### Opción rechazada: una Second Chance por evento

No necesitaba tabla nueva, porque la protegía el `UNIQUE (event_id)` de las compensaciones. Pero el farmeador podía repetir hasta que le guste el resultado, y no quedaba qué Skill produjo cada compensación.

### Opción rechazada: dejar pendientes las impugnaciones del evento invalidado

No cambiaba el modelo del ADR-0015, pero las impugnaciones quedaban pendientes para siempre, sin que ningún moderador las resolviera.

### Opción rechazada: no permitir Second Chance con impugnaciones pendientes

El moderador resolvía antes, pero un rival podía bloquear la Second Chance de otro impugnando.

### Opción rechazada: Second Chance sin plazo

Era igual que las impugnaciones, pero una Skill comprada podía cambiar el resultado de una batalla ya terminada.

### Opción rechazada: descontar la unidad después de bloquear la batalla

Seguía el orden del worker sin limitar la edición de las Skills, pero había que meter el descuento de la Second Chance dentro de la compensación, que ya recibe la devolución de la Skill de la tirada. La compensación pasaba a saber de dos Skills distintas.

## Material de referencia

- `features/stage-8-second-chance.md`, `features/stage-8-compensations.md` y `features/stage-8-skill-reservation.md`.
- ADR-0001, ADR-0002, ADR-0004, ADR-0005, ADR-0006, ADR-0008, ADR-0010, ADR-0011, ADR-0013, ADR-0014 y ADR-0015.
- `criteria.md`: Skills, correcciones y pedidos repetidos.
- `patterns.md`: monolito modular y hexagonal (puertos y adaptadores). La tirada vuelve a la IA por la cola punto a punto de ADR-0005, no por publicador-suscriptor.
- [Documentación de PostgreSQL: bloqueo explícito de filas](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS).
- Plantilla basada en [ADR-template de Paulo Merson](https://github.com/pmerson/ADR-template/blob/master/ADR-template_es-ES.md).
