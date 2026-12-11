# ADR-0010 - Catálogo de reglas de puntuación sueltas que el Administrador apaga

## Equipo

- Federico Vareika
- Felipe Lemos

## Fuerzas

- **El Administrador configura el valor de combinaciones de categoría, impacto y magnitud, con su período de vigencia, sin cambiar código** (F8). Una versión nueva afecta solo a los eventos procesados bajo su vigencia y no recalcula nada. La letra da como ejemplo de regla "Deportiva + Positivo + Épica = 1.000 Aura".
- **La batalla se crea con sus reglas** (F4), y el criterio del equipo dice que una batalla tiene "reglas particulares".
- **El evento aplica la versión de reglas vigente y la conserva** (F9), y el historial explica el puntaje a partir de las reglas usadas (F19, R5).
- **La historia no se borra ni se modifica** (R5). El ADR-0002 nombra las reglas de F8 como historia, protegida con triggers, y admite cambiar una sola columna de estado en una tabla de historia.
- **Se registra quién modificó cada cosa** (R6). El Administrador gestiona las categorías y las reglas.
- **Recibir dos veces una solicitud no duplica cambios de estado** (R4).
- **Las categorías son de `rules`** (ADR-0001). La IA las recibe con su nombre y su descripción por un puerto de `evaluation` sin parámetros, y cada evaluación guarda las categorías que se le pasaron. Lo dice el ADR "Componente de evaluación con IA: rúbrica, puerto, mínimo de confianza y moderación" de la línea IA. El Moderador también clasifica con ellas (F17).
- **El ADR-0008, "Batallas con ciclo de vida a cargo del Organizador y ventana activa por tiempo",** dice que el Organizador elige "una o más reglas del catálogo de F8", que no cambian después. También dice que una batalla vencida sigue En curso hasta que el Organizador la finaliza. El de evaluación con IA es el ADR-0006.
- **Criterio del equipo:**
  - "Las reglas no se editan: para cambiar un valor, se apaga la regla y se crea una nueva. Al procesar el evento se aplica la regla de la batalla, que estará vigente, que coincida con su combinación";
  - "Cada conjunto de reglas elegidas para una batalla sería una versión de las reglas";
  - "No se podrá dejar no vigente una regla mientras esté en uso en una batalla";
  - "cada operación tenga una clave única del negocio que se proteja con UNIQUE, y con transiciones de estado condicionales".

- **La Skill Anti-Cringe limita una penalización de la categoría Cringe** (F16, etapa 8).

**Requisitos relacionados:** F4, F8, R4, R5, R6. Más adelante, F7, F9, F16, F17 y F19.

## Decisión

Nosotros modelaremos las reglas de puntuación y las categorías así, en el módulo `rules`:

1. **Una regla es una combinación con su valor.** Cada regla tiene un UUID, la categoría guardada como texto, el impacto (positivo o negativo), la magnitud (Menor, Media, Alta o Épica), un valor entero y un booleano que dice si está vigente. Con impacto positivo el valor es ≥ 0, y con impacto negativo es ≤ 0, y la base lo verifica con un `CHECK`. En el catálogo puede haber varias reglas con la misma combinación y distinto valor.
2. **Una regla es vigente desde que se crea hasta que el Administrador la apaga.** No se programan reglas a futuro ni se reactiva una regla apagada. Para cambiar un valor, el Administrador apaga la regla y crea otra.
3. **La regla es historia.** Un trigger de Postgres deja cambiar solo el booleano, y solo de vigente a no vigente. Rechaza cualquier otro `UPDATE`, incluido reactivarla, y también el `DELETE` y el `TRUNCATE`. Por esa excepción la tabla usa una función de trigger propia, y no la compartida del ADR-0002. Un test de integración demuestra que la base rechaza esos cambios.
4. **Una regla se apaga solo si no está en uso.** Está en uso mientras alguna batalla la tomó y todavía no la liberó (punto 5). Apagar toma la regla con `FOR UPDATE`, después verifica que no esté en uso, y la cambia con un `UPDATE ... WHERE vigente`. Apagarla dos veces no cambia nada ni registra otra operación (R4). No se programa el apagado.
5. **`battles` le avisa a `rules` qué reglas usa.** El `index.ts` de `rules` expone dos operaciones que reciben la transacción en curso:
   - **tomar reglas:** `battles` la llama al crear la batalla. Toma las reglas con `FOR SHARE`, verifica que existan y estén vigentes, y guarda el uso en una tabla propia de `rules`, con un `UNIQUE (batalla, categoría, impacto, magnitud)` que impide dos reglas con la misma combinación en una batalla;
   - **liberar reglas:** `battles` la llama cuando la batalla pasa a Finalizada o Cancelada. Liberar no borra el uso: completa su columna "liberada en".

   La tabla de uso es historia (ADR-0002), porque guarda la versión de reglas de cada batalla (F9, F19, R5). Su trigger rechaza el `DELETE`, el `TRUNCATE` y cualquier `UPDATE` salvo completar "liberada en" una sola vez, de vacía a una fecha. Una regla está en uso mientras alguna batalla la tomó y no la liberó. Así `rules` sabe qué reglas están en uso sin depender de `battles`. La parte de `battles` la hace la línea Núcleo, dentro de lo que ya dice su ADR: elige "una o más reglas", que no cambian después.
6. **El valor base sale de las reglas de la batalla.** El `index.ts` de `rules` da las reglas de una batalla, con la transacción en curso. Al procesar el evento (F9, etapa 5) se usa la regla de la batalla que coincide con la combinación de la tirada. Si ninguna coincide, el valor base es 0: el evento se genera igual, sin regla aplicada, y no mueve el puntaje salvo lo que agreguen los modificadores que se decidan en la etapa 5. El evento usa las reglas de su batalla aunque se procese después de liberarlas. Si el evento guarda además qué regla aplicó y cuánto dio, lo decide la etapa 5.
7. **Categorías.** Cada categoría tiene un nombre, único entre las categorías existentes, y una descripción, que la IA usa en la rúbrica. El Administrador las crea libremente, y las borra solo si ninguna regla vigente las usa. Crear una regla exige que su categoría exista y la toma con `FOR SHARE`; borrar una categoría la toma con `FOR UPDATE` antes de verificar que ninguna regla vigente la use. El `index.ts` de `rules` da todas las categorías existentes, que es lo que el puerto de categorías de la línea IA necesita, sin cambios.
8. **Solo el Administrador** crea y apaga reglas, y crea y borra categorías (`403` para el resto). Cada operación queda en `operations` con quién la hizo, en la misma transacción (ADR-0004). Crear dos veces la misma regla da dos reglas, porque el catálogo admite combinaciones repetidas y el criterio solo protege los pedidos repetidos de servicios externos y de compras.
9. **Datos de la demo.** Un seeder carga las 7 categorías de la letra, con las descripciones que usa hoy la IA, y unas pocas reglas con UUIDs fijos, para que la IA tenga categorías y las batallas tengan reglas desde el arranque.

## Justificación

Elegimos reglas sueltas porque es lo que la letra llama regla ("Deportiva + Positivo + Épica = 1.000 Aura") y lo que el ADR de batallas ya espera: el Organizador elige una o más reglas. Así ese ADR y el puerto de categorías de la línea IA quedan como están.

Apagar en lugar de editar sigue el criterio ("las reglas no se editan"): una regla que usó un evento nunca cambia, así que el puntaje se sigue explicando (F19, R5). Lo garantiza la base con el trigger, y no solo el código, como pide el ADR-0002. Que no se reactive evita que una regla apagada vuelva a aparecer con otra historia de uso. El ADR-0002 prevé una columna de estado en una tabla de historia pensando en la etapa 5, pero el motivo es el mismo acá: todo lo demás de la fila queda protegido y el único cambio posible va en un solo sentido. Por eso no hace falta reemplazar ese ADR.

No se apaga una regla en uso para que las reglas de una batalla no cambien mientras se juega, como dice el ADR de batallas. Por eso `rules` necesita saber qué reglas están en uso. Como `battles` ya depende de `rules`, `rules` no puede consultarlo (ADR-0001), y es `battles` el que avisa, en la misma transacción.

Los bloqueos siguen el razonamiento del ADR de batallas para la suspensión de un Farmeador. Si apagar toma la regla primero, una batalla que la elige espera y relee "no vigente". Si la batalla la toma primero, apagar espera y, en una sentencia nueva, ve el uso. Un único `UPDATE ... WHERE NOT EXISTS (uso)` no alcanzaría: en `READ COMMITTED`, cuando el `UPDATE` espera un bloqueo, Postgres vuelve a mirar la fila pero no vuelve a correr la subconsulta. Lo mismo vale para borrar una categoría mientras se crea una regla.

Borrar una categoría no rompe la historia, porque cada regla guarda la categoría como texto y cada evaluación guarda las categorías que se le pasaron a la IA.

Suposiciones:
- El período de vigencia empieza al crear la regla y termina cuando el Administrador la apaga. El Administrador configura el fin, no el inicio. Las fechas de los dos momentos salen de las entradas de `operations` (crear y apagar), así que el período se puede reconstruir para F19.
- La "versión de reglas" que nombra la letra es el conjunto de reglas de la batalla.
- No hace falta una regla para cada combinación, porque la letra dice "combinaciones" y no "cada combinación". Sin regla para la combinación, el valor base es 0.
- La IA recibe todas las categorías existentes, no solo las de la batalla. Si clasifica en una categoría que ninguna regla de la batalla tiene, vale 0.

### Impacto en los atributos de calidad (ISO/IEC 25010:2023)

| Característica | Efecto | Justificación |
|---|---|---|
| Adecuación funcional | + | Cubre F8 sin cambiar código ni recalcular, y le da a la batalla sus reglas (F4). Ningún evento se queda sin valor base, porque sin regla vale 0 (F9), aunque eso hace que una tirada bien clasificada pueda sumar 0. |
| Eficiencia de desempeño | = | Las reglas de una batalla salen de una consulta por índice, al procesar el evento y fuera del registro de la tirada (R1). |
| Compatibilidad | = | Sin integraciones nuevas. |
| Capacidad de interacción | − | Para cambiar un valor, el Administrador apaga la regla y crea otra, y no puede apagar una regla hasta que el Organizador finalice cada batalla que la usa (F8). |
| Fiabilidad | + | No depende de servicios externos. Las carreras con la creación de batallas y de reglas se resuelven en la base, y apagar dos veces no cambia nada (R4). |
| Seguridad | + | Solo el Administrador cambia reglas y categorías, cada cambio queda en `operations` (R6), y la base impide modificar o reactivar una regla (R5). |
| Mantenibilidad | + | Una regla es una fila simple, sin versiones ni secuencias, y los rechazos de la base se prueban con tests de integración (R8). Encaja con el ADR de batallas ("una o más reglas") y con el puerto de categorías de `evaluation` sin cambiarlos (ADR-0001). A cambio, `battles` tiene que avisar a `rules` en dos momentos. |
| Flexibilidad | + | Se agregan reglas y categorías sin cambiar código (F8), y cada batalla combina las que necesita (F4). |
| Protección (safety) | = | Sin impacto. |

## Estado

Aceptada

## Consecuencias

- Se adoptó por: cada batalla tiene sus reglas particulares, que no cambian mientras se juega (F4).
- Se adoptó por: una regla usada por un evento no cambia nunca, y lo garantiza la base (R5, F19).
- Se adoptó por: el ADR de batallas y el puerto de categorías de la línea IA quedan como están.
- Se adoptó a pesar de: una regla queda bloqueada mientras una batalla vencida siga En curso, hasta que el Organizador la finalice.
- Se adoptó a pesar de: una combinación sin regla en la batalla suma 0, aunque la IA haya clasificado bien la tirada.
- Se adoptó a pesar de: `battles` tiene que llamar a `rules` al crear y al terminar o cancelar una batalla. Si se olvida de liberar, la regla queda bloqueada.
- Se adoptó a pesar de: una tirada que se procesa después de finalizar su batalla usa las reglas de la batalla, aunque el Administrador ya haya apagado alguna. Se aparta de la letra del criterio ("que estará vigente"), que piensa en batallas en curso, y sigue su otra parte: la versión de reglas es el conjunto de reglas de la batalla. Si no, esas tiradas sumarían 0. Lo decidió Felipe.
- Riesgo: la Skill Anti-Cringe (F16) busca la categoría "Cringe" por su nombre. Si el Administrador la borra, la Skill deja de tener efecto. No se protege con código especial (regla 4); se revisa en la etapa 8.
- Riesgo: si se borra una categoría y después se crea otra con el mismo nombre, las reglas apagadas viejas quedan asociadas por el texto. No rompe la historia, que guarda el texto.
- Riesgo: una tirada que espera en la cola o en moderación se calcula al procesarla, con las reglas de su batalla, que no cambian.
- Pendiente con la línea Núcleo: las dos llamadas de `battles` a `rules` y los UUIDs fijos de las reglas del seeder.
- Contempla a futuro: el evento usa las reglas de su batalla (F9, etapa 5), la IA y el Moderador usan las categorías (F7, F17), y el historial muestra las reglas de cada evento (F19).
- Se implementa ahora (etapa 7): el módulo `rules` con reglas, categorías y la tabla de uso, el trigger y su test, la interfaz pública, las rutas del Administrador, el registro en `operations`, el seeder, la colección de Bruno y los tests de concurrencia de apagar contra tomar y de borrar una categoría contra crear una regla.

### Opción rechazada: juegos de reglas completos con versiones

El Administrador crearía juegos, cada uno con versiones numeradas que tienen un valor para cada combinación, y la batalla elegiría un juego. Daba versiones completas y una vigencia sin huecos, pero exigía cambiar el ADR de batallas ("una o más reglas") y el puerto de categorías de la línea IA, sumaba números de versión, concurrencia entre versiones y reglas para que una categoría no saliera de un juego, y pedía un valor para cada combinación, que la letra no pide.

### Opción rechazada: una tabla global versionada

Una sola secuencia de versiones para todo el sistema. Era el modelo más simple, pero la batalla no tendría reglas que elegir, y F4 y las "reglas particulares" del criterio perderían sentido. Además, chocaba con el ADR de batallas.

## Material de referencia

- ADR-0001, ADR-0002 y ADR-0004.
- ADR-0008, "Batallas con ciclo de vida a cargo del Organizador y ventana activa por tiempo", puntos 3 y 4.
- ADR-0006, "Componente de evaluación con IA: rúbrica, puerto, mínimo de confianza y moderación", puntos 1 y 2.
- [Documentación de PostgreSQL: bloqueos a nivel de fila](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS), [aislamiento `READ COMMITTED`](https://www.postgresql.org/docs/current/transaction-iso.html#XACT-READ-COMMITTED), [restricciones `UNIQUE` y `CHECK`](https://www.postgresql.org/docs/current/ddl-constraints.html) y [triggers](https://www.postgresql.org/docs/current/triggers.html).
- `features/stage-7-scoring-rules.md`: la idea de Felipe, la revisión del agente y el acuerdo.
- Plantilla basada en [ADR-template de Paulo Merson](https://github.com/pmerson/ADR-template/blob/master/ADR-template_es-ES.md).
