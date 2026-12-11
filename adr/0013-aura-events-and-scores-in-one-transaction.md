# ADR-0013 - Eventos de Aura y puntaje por batalla y global en la misma transacción

## Equipo

- Felipe Lemos

## Fuerzas

- **El evento aplica la versión de reglas vigente y los modificadores, y conserva la evaluación, la versión de reglas, las Skills y el resultado. "Una misma tirada no genera más de un evento válido, salvo regla explícita que habilite un nuevo procesamiento"** (F9). La letra da Second Chance como ejemplo de Skill que "permite solicitar un nuevo procesamiento de una tirada".
- **Un evento válido modifica el puntaje del participante en la batalla, y el mismo evento no suma dos veces aunque llegue o se procese repetido** (F10, R4).
- **Cada cambio de puntaje identifica la tirada, la evaluación o intervención del Moderador, la versión de reglas, las Skills y el evento, y la historia no se borra por correcciones** (R5). Una impugnación anulada genera un movimiento compensatorio (F18, etapa 8).
- **Más adelante se consultan los puntajes, los últimos eventos y los Aura Moments, los rankings globales y por batalla (F11, F12), y el historial que explica el puntaje (F19).** Los Aura Moments (cambio de líder, remontada, racha, récord) necesitan la secuencia de cambios de puntaje.
- **Decisiones previas:**
  - el ADR-0001 deja F9, F10 y F18 en `scoring`, y F11, F12 y F19 en `rankings`, con cada tabla de un solo módulo;
  - el ADR-0002 pone las garantías en la base y protege la historia con triggers;
  - el ADR-0004 no registra en `operations` lo que el sistema hace solo;
  - el ADR-0005 publica "tirada evaluada" por el outbox y deja a esta etapa quién lo consume y cómo lo deduplica; el handler cierra el aviso en la transacción de su resultado;
  - el ADR-0006 publica el aviso solo para las tiradas clasificadas, por la IA o por un Moderador, y admite varias evaluaciones por tirada;
  - el ADR-0009 (métricas) mide en cada proceso lo que pasa en él;
  - el ADR-0010 da las reglas de la batalla (`rulesOf`): sin regla que coincida, el valor base es 0 y el evento se genera igual;
  - el ADR-0011 guarda en el evento la foto de la Skill aplicada (etapa 8).
- **Criterio del equipo:**
  - "Se guardarán todas las referencias a los valores y parámetros usados. Por ejemplo, los ids de la tirada, la evaluación, la versión de las reglas (los ids de las reglas utilizadas) y las skills utilizadas. También el resultado, el valor base y cualquier modificador";
  - "Si la tirada ya fue procesada, el segundo aviso se ignora";
  - "En cada transacción se actualiza el puntaje por batalla, y un trigger en la base actualiza el global a partir de ese cambio [...] El retraso esperado es ninguno".

- **El registro de una tirada tarda menos de 500 ms y aguanta picos de 50 veces la carga normal** (R1, R2), y se miden los eventos procesados (R7).

**Requisitos relacionados:** F9 (parte), F10, R4 (parte), R5 (parte), R7 (parte). Más adelante, F11, F12, F16, F18 y F19. Indirectamente, R1 y R2.

## Decisión

Nosotros generaremos los Eventos de Aura y aplicaremos el puntaje así, en el módulo `scoring`:

1. **Un proceso propio consume "tirada evaluada".** Un punto de entrada nuevo, `scoring-worker`, registra en `platform/queue/` el handler del aviso, y corre aparte en PM2 (ADR-0005). Expone sus métricas en su propio puerto (ADR-0009): un contador de avisos procesados con un label `outcome` (`created` o `repeated`) y otro label `rule` (`matched` o `none`, para los eventos con valor base 0), y un histograma de cuánto tarda en procesar cada aviso.
2. **El evento es historia.** Guarda:
   - la tirada, la batalla y el Farmeador;
   - la clasificación usada (categoría, impacto y magnitud), así un evento en 0 también se explica;
   - quién evaluó (`ai` o `moderator`), el id de origen (la evaluación de la IA o la decisión del Moderador) y, si fue un Moderador, su id;
   - los ids de las reglas de la batalla, como una lista de UUID, y el de la regla aplicada, o ninguna. Se guardan por id y sin foto, porque las reglas no se editan nunca (ADR-0010);
   - el valor base y el resultado, iguales hasta la etapa 8;
   - el puntaje del Farmeador en la batalla antes y después del evento;
   - `invalidated_at`, vacía, que la etapa 8 completa cuando un reprocesamiento o una impugnación invalidan el evento.

   Un trigger rechaza `DELETE`, `TRUNCATE` y cualquier `UPDATE` salvo completar `invalidated_at` una sola vez, de vacía a una fecha: la excepción de una columna de estado que prevé el ADR-0002, como la tabla de uso del ADR-0010. Por esa excepción, la tabla usa una función de trigger propia, no la compartida del ADR-0002.
3. **El valor base sale de las reglas de la batalla.** Se busca la regla que coincide con la categoría, el impacto y la magnitud; sin ninguna, el valor es 0.
4. **El aviso repetido no hace nada.** El id de origen no se repite: `UNIQUE (source_id)`, porque la evaluación y la decisión son UUID distintos, con un `CHECK` de que `evaluated_by` es `ai` o `moderator`. El evento se inserta con `INSERT ... ON CONFLICT (source_id) DO NOTHING RETURNING`: un aviso que llega dos veces no inserta nada, no suma y se cierra igual. El destino del `ON CONFLICT` es solo ese `UNIQUE`, así que un choque con el índice de la tirada sigue siendo un error. Ese índice es `UNIQUE (roll_id) WHERE invalidated_at IS NULL`: un solo evento válido por tirada. En la etapa 8, el reprocesamiento completa `invalidated_at` del evento anterior y una evaluación nueva genera el suyo, sin cambiar la tabla.
5. **El puntaje por batalla y el global, en la misma transacción.** `scoring` es dueño de las dos tablas. En una transacción, y en este orden:
   1. se crea la fila de puntaje del Farmeador en la batalla si no existía (`INSERT ... ON CONFLICT DO NOTHING`) y se bloquea con `SELECT ... FOR UPDATE`, así dos avisos del mismo Farmeador en la misma batalla no leen el mismo "antes";
   2. se calculan el antes y el después;
   3. se inserta el evento (punto 4);
   4. solo si se insertó, se actualiza el puntaje de la batalla;
   5. se cierra el aviso del outbox, también si era repetido.

   Un trigger `AFTER INSERT OR UPDATE` sobre el puntaje por batalla le pasa la diferencia al global del Farmeador, y crea su fila si no existía. Los bloqueos van siempre en el mismo orden: el puntaje de la batalla, después (en la etapa 8) la reserva y el inventario de la Skill, cuyo efecto hace falta para calcular el "después", y por último el global, por el trigger. Así no hay bloqueos cruzados. Las dos tablas de puntaje rechazan `DELETE` y `TRUNCATE`, y el global solo lo escribe el trigger: otro trigger rechaza los cambios del global que no vengan de él (`pg_trigger_depth()`), porque cualquier otra escritura lo desincronizaría.
6. **Se procesa siempre que la tirada fue clasificada:** aunque la batalla ya haya terminado o se haya cancelado, o el Farmeador haya sido suspendido después de tirar. La tirada ya había sido aceptada.
7. **No va a `operations`** (ADR-0004): lo hace el sistema solo. Cada evento deja un log `info` con `rollId`, `battleId`, `eventId`, `farmerId` y `durationMs`, y un aviso repetido deja otro.
8. **Lo que lee el resto.** El `index.ts` de `scoring` da el evento de una tirada y el puntaje de una batalla por Farmeador, que la demo consulta por la API. `rankings` (etapa 6) lee los puntajes y los eventos por esa interfaz.

## Justificación

Elegimos guardar el evento y los dos puntajes en una transacción porque es lo que pide el criterio: sin atraso, y con la base como garantía de que el evento y su puntaje existen juntos o no existen (ADR-0002). El trigger del global hace que ningún camino que cambie el puntaje por batalla, ni las correcciones de la etapa 8, pueda olvidarse del global.

Las tablas de puntaje son de `scoring`, aunque los rankings sean de `rankings`, porque el trigger y la transacción solo funcionan dentro de un mismo módulo sin romper "una tabla, un dueño" (ADR-0001). `rankings` queda como el módulo de lectura: Aura Moments, consultas e historial.

La deduplicación va sobre la evaluación de origen y no sobre la tirada porque F9 pide un solo evento válido "salvo regla explícita que habilite un nuevo procesamiento". Un `UNIQUE` sobre la tirada frenaría el aviso repetido, pero también al reprocesamiento de la etapa 8, y habría que cambiar la tabla (regla 4).

Un proceso propio aísla el puntaje de la IA: si Ollama no tiene el modelo y el `evaluation-worker` no arranca, o la IA tarda, los eventos de las tiradas ya clasificadas se siguen generando. Es lo que pide el criterio de fiabilidad.

Guardar el puntaje antes y después en cada evento le da a la etapa 6 la secuencia de cada Farmeador en cada batalla, que necesitan los Aura Moments y el historial. El orden entre los Farmeadores de una batalla, para el cambio de líder, lo resuelve la etapa 6.

Suposiciones:
- La letra no dice qué pasa con una tirada de una batalla cancelada o de un Farmeador suspendido. Se procesa igual: ya fue aceptada (F3: una suspensión no altera lo hecho antes).
- El resultado es igual al valor base hasta que la etapa 8 aplique las Skills.
- El criterio dice que, si la tirada ya fue procesada, el segundo aviso se ignora. El ADR lo ignora por su evaluación de origen, que es lo que se repite. En la etapa 5 no llega un aviso de otro origen para una tirada que ya tiene evento válido, porque cada tirada se clasifica una sola vez (ADR-0006); ese caso lo define el reprocesamiento de la etapa 8.
- La letra no define el ranking global. Es la suma de los puntajes del Farmeador en todas sus batallas, incluidas las canceladas, porque sus tiradas también se procesan.

### Impacto en los atributos de calidad (ISO/IEC 25010:2023)

| Característica | Efecto | Justificación |
|---|---|---|
| Adecuación funcional | + | Cumple F9 y F10 en una transacción, y deja lugar al reprocesamiento y a las impugnaciones de la etapa 8 sin cambiar las tablas. |
| Eficiencia de desempeño | + | Consultar un ranking es leer filas ya sumadas (F12). Escribir es un insert y dos updates por evento, en el worker y no en el registro de la tirada (R1). La fila global de un Farmeador que juega varias batallas a la vez es un punto de espera, de milisegundos. |
| Compatibilidad | = | Coexiste con los demás procesos en PM2 y comparte la base y la cola, sin integraciones nuevas. |
| Capacidad de interacción | + | El puntaje se ve en cuanto se genera el evento, sin atraso. |
| Fiabilidad | + | El evento y el puntaje se guardan juntos o nada; un aviso repetido no suma (R4); los eventos se siguen generando aunque falle la IA. |
| Seguridad | + | El evento es historia protegida en la base, y cada cambio de puntaje apunta a su tirada, evaluación y reglas (R5). |
| Mantenibilidad | = | Son tres tablas y dos triggers, pero las escribe un solo módulo, el trigger saca el global del código, y reusa el outbox (ADR-0005) y las métricas (ADR-0009) como los demás procesos. La etapa 8 agrega la foto de la Skill, la reserva, el reprocesamiento y las compensaciones sobre el mismo evento, sin cambiar las tablas. |
| Flexibilidad | = | Sin efecto. |
| Protección (safety) | = | Sin impacto. |

## Estado

Aceptada. Reemplazada en parte por el ADR-0014: no hay módulo `rankings`, y las consultas del punto 8 las hacen `battles` y `farmers`.

## Consecuencias

- Se adoptó por: el puntaje se ve sin atraso y no puede desincronizarse del evento ni entre el puntaje por batalla y el global.
- Se adoptó por: un aviso repetido no suma dos veces (F10, R4), y la etapa 8 puede reprocesar sin cambiar la tabla.
- Se adoptó por: una falla de la IA no frena el puntaje de las tiradas ya clasificadas.
- Se adoptó a pesar de: cada evento actualiza dos filas de puntaje. Dos eventos del mismo Farmeador en batallas distintas se esperan para actualizar su global; es una espera de milisegundos, en el worker.
- Se adoptó a pesar de: un proceso más en PM2, con su conexión a Redis y a Postgres y su puerto de métricas.
- Resuelto: las batallas que se crean por la API toman sus reglas de `rules` (ADR-0010, `f59c7dd`).
- Pendiente: el orden de los eventos entre Farmeadores de una misma batalla (para el cambio de líder de F11) lo define la etapa 6.
- Contempla a futuro: en la etapa 8, la foto de la Skill, consumir o liberar su reserva en esta transacción, el reprocesamiento y las compensaciones por impugnación; en la etapa 6, los Aura Moments, las consultas y el historial, que leen por la interfaz de `scoring`.
- Se implementa ahora (etapa 5): el módulo `scoring` con el evento, los dos puntajes y sus triggers; el `scoring-worker` con sus métricas; las dos consultas de la demo; los tests (incluidos el aviso repetido y los triggers) y la colección de Bruno.

### Opción rechazada: solo eventos, puntaje calculado al consultar

Se guardaría solo el evento, y el puntaje se sumaría en cada consulta. Es lo más simple al escribir y no hay copias que desincronizar, pero cada consulta recorre todos los eventos, y en los picos (R2) eso compite con el registro de tiradas. El equipo lo descartó en su criterio de rankings.

### Opción rechazada: puntaje en `rankings`, por otro aviso

`scoring` guardaría el evento y publicaría "evento generado", y `rankings` actualizaría los puntajes en su propia transacción. Respetaría el reparto del ADR-0001 al pie de la letra, pero el ranking quedaría un momento atrás del evento, en contra del criterio, y sumaría otro aviso que no se puede perder ni duplicar.

## Material de referencia

- Letra del obligatorio: F9 y F10 de la rúbrica, y la Skill Second Chance de la sección "Skills y tienda".
- ADR-0001, ADR-0002, ADR-0004, ADR-0005, ADR-0006, ADR-0009, ADR-0010 y ADR-0011.
- [Documentación de PostgreSQL: triggers](https://www.postgresql.org/docs/current/triggers.html) e [índices parciales](https://www.postgresql.org/docs/current/indexes-partial.html).
- Chris Richardson, [Idempotent Consumer](https://microservices.io/patterns/communication-style/idempotent-consumer.html).
- `features/stage-5-aura-events.md`: la idea de Felipe, la revisión del agente y el acuerdo.
- Plantilla basada en [ADR-template de Paulo Merson](https://github.com/pmerson/ADR-template/blob/master/ADR-template_es-ES.md).
