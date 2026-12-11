# ADR-0008 - Batallas con ciclo de vida a cargo del Organizador y ventana activa por tiempo

## Equipo

- Federico Vareika

## Fuerzas

- **Una batalla se crea con modalidad, participantes, fecha de inicio, duración y reglas, solo con Farmeadores habilitados** (F4).
- **Tiene los estados Creada, En curso, Finalizada y Cancelada, y no acepta tiradas fuera del período activo** (F5). El período activo lo definen la fecha de inicio y la duración de F4.
- **Una suspensión rige "desde ese momento", sin alterar lo hecho antes** (F3). Puede llegar mientras se crea una batalla, y el ADR-0002 dejó esa carrera para esta etapa.
- **Las reglas que define la letra son las de puntuación** (F8): un valor por cada combinación de categoría, impacto y magnitud, con su vigencia, que configura el Administrador. El evento aplica *"la versión de reglas vigente"* (F9). Las reglas son del módulo `rules`, de la etapa 7 (línea Reglas y Skills), que todavía no existe.
- **Las tiradas se aceptan solo en una batalla activa** (F6, etapa 4), y el registro de una tirada tarda menos de 500 ms (R1, y según el criterio del equipo, siempre), con picos de 50 veces la carga normal (R2). Esa consulta corre en cada tirada.
- **Se registra quién modificó cada cosa** (R6), y el acceso es por rol: el Organizador crea y administra batallas.
- **Recibir dos veces una solicitud no duplica cambios de estado** (R4).
- **Más adelante usan la batalla:** el puntaje en la batalla (F10), los Aura Moments, las consultas y los rankings (F11, F12), las impugnaciones de un participante (F18) y el historial (F19).
- **Decisiones previas:**
  - el ADR-0001 deja las batallas en el módulo `battles`, cada tabla con un único dueño, y la asincronía persistente para la etapa 4;
  - el ADR-0002 pone las garantías en la base;
  - el ADR-0004 dice que cada operación que cambia algo queda en `operations`;
  - el ADR-0007 dice que `farmers` expone una consulta de habilitación que recibe la transacción.
- **Criterio del equipo:**
  - "Competidores (2 o mas)";
  - "Crear batallas, incluir participantes";
  - "Si lo repite el usuario, no pasa nada si se duplica el funcionamiento. Solo quiero que se aguanten pedidos duplicados si es a base de re intentos de servicios externos".

**Requisitos relacionados:** F3, F4, F5, R4, R6. Más adelante, F6, F8, F9, F10, F11, F12, F18, F19, R1 y R2.

## Decisión

Nosotros modelaremos las batallas así:

1. **Las batallas son del módulo `battles`.** Una batalla tiene modalidad (texto libre), fecha de inicio, duración, sus reglas y al menos 2 participantes sin repetir. La crea el Organizador con `POST /battles`, y una batalla creada no se edita.
2. **Los participantes se verifican en la base, en la misma transacción que la creación.** `farmers` expone en su `index.ts` una consulta que recibe la transacción, toma las solicitudes aprobadas de los participantes con un bloqueo compartido (`FOR SHARE`) e informa cuáles no están habilitados. Si alguno no lo está, la creación falla y no se guarda nada. Los participantes se guardan con una clave foránea a `users`, como `registration_requests`.
3. **Las reglas se eligen de un catálogo de `rules` y no cambian después.** El Organizador elige una o más reglas del catálogo de F8 al crear la batalla. `battles` las valida por un puerto hacia la interfaz pública de `rules`, y guarda su identificador sin clave foránea. Una regla no se edita: para cambiar un valor se apaga y se crea otra (ADR-0010), así que la batalla usa el valor de las reglas que eligió (F8, F9).
4. **El Organizador mueve los estados, con un `UPDATE` condicional:**
   - Creada pasa a En curso (dentro de la ventana: no antes de la fecha de inicio ni después de su fin) o a Cancelada;
   - En curso pasa a Finalizada o a Cancelada;
   - Finalizada y Cancelada son finales;
   - cada transición es un `UPDATE ... WHERE status = <esperado>`, y para iniciar el `WHERE` también exige que `now()` esté dentro de la ventana, así la garantía queda en la base. Si no actualiza ninguna fila, la transición no vale desde el estado actual, y no se registra otra operación.
5. **"Activa" es En curso y dentro de la ventana de tiempo.** Una batalla acepta tiradas solo si está En curso y `now()` está entre la fecha de inicio y la fecha de inicio más la duración. Así F5 se cumple aunque el Organizador no la finalice a tiempo.
6. **`battles` expone en su `index.ts` la consulta "¿está activa y este Farmeador participa?"**, que recibe la transacción, lee la batalla por clave y la toma con un bloqueo compartido (`FOR SHARE`). La usa F6 (etapa 4), dentro de la transacción que guarda la tirada. Así se resuelve la carrera entre el cierre de una batalla y una tirada que el ADR-0002 dejó para esta etapa.
7. **Un participante suspendido sigue en la batalla.** No registra tiradas nuevas, porque F6 mira el rol Farmeador (ADR-0007), y la batalla se puede iniciar igual. Lo hecho antes no cambia (F3).
8. **Cada creación y cada transición quedan en `operations`**, con el Organizador como actor (ADR-0004).

## Justificación

Elegimos que el Organizador mueva los estados porque es quien *"crea y administra batallas"* y es la idea del equipo. Además, así cada transición tiene un actor que queda en `operations` (R6). Agregamos la ventana de tiempo porque sin ella una batalla En curso pasada su duración aceptaría tiradas, y F5 dice que no se aceptan fuera del período activo. La ventana se compara con `now()` dentro de la transacción de la tirada, sin depender de ningún proceso.

Las transiciones usan un `UPDATE` condicional para que la garantía esté en la base (ADR-0002): dos Organizadores que inician o cancelan la misma batalla a la vez no la cambian dos veces, y una transición repetida no cambia nada (R4).

Verificamos la habilitación con un bloqueo compartido en la misma transacción para resolver en la base la carrera con una suspensión (ADR-0002, ADR-0007). El aviso de la CNA actualiza la solicitud con un `UPDATE`, que espera al bloqueo compartido: o la batalla se crea antes y la suspensión llega después, sin alterarla (F3), o la suspensión llega antes y la creación falla. La consulta tiene que filtrar por el estado aprobado, y depende del aislamiento por defecto de Postgres (`READ COMMITTED`): el bloqueo espera al aviso y relee la fila confirmada. Bajo `REPEATABLE READ` daría un error de serialización.

La consulta de F6 usa el mismo razonamiento con la fila de la batalla. El `UPDATE` condicional que la finaliza o la cancela espera a las tiradas que la tomaron con el bloqueo compartido, y una tirada que llega después del cierre espera y relee Finalizada o Cancelada. Sin el bloqueo, una tirada que leyó "En curso" podría confirmarse después del cierre. Los bloqueos compartidos no se bloquean entre sí, así que las tiradas simultáneas de una batalla no se esperan unas a otras.

Las reglas se eligen del catálogo de F8 porque son las únicas reglas que define la letra, y así el Organizador elige *"una por una de un listado"*, como propuso el equipo. Vale la versión vigente de cada regla, porque F8 dice que una versión nueva afecta a los eventos procesados bajo su vigencia. Que las reglas no cambien después de crear la batalla evita resolver qué pasa con una batalla a mitad de camino, y F4 y F5 no piden editarla. El catálogo es de `rules` (ADR-0001, regla 3), así que se usa por un puerto, y su identificador se guarda sin clave foránea porque esa tabla todavía no existe. Con el adaptador en memoria, la línea Núcleo y la línea Reglas y Skills avanzan en paralelo (`stages.md`).

La creación no lleva una clave de idempotencia, por el criterio del equipo: solo se aguantan los duplicados que vienen de los reintentos de un servicio externo. Crear una batalla no llama a ningún servicio externo.

Suposiciones:
- La letra no fija un mínimo de participantes. Usamos 2, por el criterio del equipo.
- La letra no dice qué transiciones valen. Las define el equipo (punto 4).
- La letra no pide editar una batalla. No se edita (regla 4).
- Cualquier Organizador administra cualquier batalla, no solo quien la creó. `operations` registra cuál hizo cada cambio (R6).
- R4 dice que una solicitud recibida dos veces no duplica cambios de estado. El equipo lo interpreta para los reintentos de servicios externos, así que dos `POST /battles` iguales crean dos batallas.

### Impacto en los atributos de calidad (ISO/IEC 25010:2023)

| Característica | Efecto | Justificación |
|---|---|---|
| Adecuación funcional | + | El Organizador crea y administra la batalla (F4), y la ventana cumple *"no se aceptan tiradas fuera del período activo"* (F5) aunque nadie la finalice. |
| Eficiencia de desempeño | = | La consulta de F6 es una lectura por clave con un bloqueo compartido, que no hace esperar a otras tiradas (R1). En el pico de R2 muchas tiradas comparten el bloqueo de una fila, con un costo que se mide en la etapa 9. |
| Compatibilidad | = | Sin efecto. |
| Capacidad de interacción | − | Una batalla puede seguir "En curso" pasada su duración, aunque ya no acepte tiradas (F5), hasta que el Organizador la finalice, y así se ve en las consultas (F12). |
| Fiabilidad | + | La ventana y las transiciones no dependen de ningún proceso periódico, y la carrera con una suspensión se resuelve en la base (F3, ADR-0002). |
| Seguridad | + | Solo el Organizador cambia una batalla, y cada creación y cada transición quedan en `operations` con su actor (R6). |
| Mantenibilidad | + | Una máquina de estados chica, con `UPDATE` condicionales y sin procesos extra. Las reglas van por un puerto, testeable con un adaptador en memoria, que permitió conectar `rules` sin tocar `battles`. |
| Flexibilidad | = | Sin efecto. |
| Protección (safety) | = | Sin impacto. |

## Estado

Aceptada

## Consecuencias

- Se adoptó por: el Organizador controla las etapas de la batalla, y cada cambio queda atribuido a él (R6).
- Se adoptó por: no se aceptan tiradas fuera del período activo, aunque el Organizador se olvide de finalizar la batalla (F5).
- Se adoptó por: una suspensión y la creación de una batalla nunca dejan a un Farmeador suspendido como participante nuevo (F3, F4).
- Se adoptó por: `battles` avanza sin esperar al módulo `rules`.
- Se adoptó a pesar de: el estado guardado puede quedar atrasado respecto del tiempo. Una consulta (F12) puede mostrar "En curso" una batalla vencida.
- Se adoptó a pesar de: dos `POST /battles` iguales crean dos batallas.
- Se adoptó a pesar de: el identificador de las reglas se fija con un adaptador en memoria antes de que exista `rules`. Si la etapa 7 define otro, hay que ajustar el puerto.
- Riesgo: la consulta de F6 sirve solo si se usa dentro de la transacción que guarda la tirada. Si la tirada se guarda en otra transacción, la carrera con el cierre vuelve.
- Contempla a futuro: la consulta "¿activa y participa?" para F6 y la impugnación de un participante (F18, etapa 8). Los datos de la batalla (estado, participantes, modalidad, fechas y reglas) para las consultas (F12, etapa 6). El puntaje de la batalla es de `scoring` (F10, etapa 5).
- Se implementa ahora (etapa 3): el módulo `battles` con sus tablas, sus rutas y su puerto a `rules` con el adaptador en memoria; la consulta con bloqueo de `farmers`; la consulta para F6; un test de concurrencia de la creación con una suspensión, y otro de dos transiciones a la vez.

### Opción rechazada: el estado sale del tiempo

Creada, En curso y Finalizada se calcularían al consultar, a partir de la fecha de inicio y la duración, y el Organizador solo cancelaría. El estado siempre coincidiría con el tiempo y no habría transiciones guardadas. Pero el Organizador no manejaría las etapas, como pide la idea del equipo, e iniciar y finalizar no tendrían un actor que registrar (R6).

### Opción rechazada: un proceso programado mueve los estados

Un proceso periódico pasaría las batallas a En curso y a Finalizada en su momento. El estado se actualizaría solo, pero si el proceso se cae, los estados se atrasan. Además, haría consultas periódicas aunque no haya cambios, y adelantaría la asincronía persistente que el ADR-0001 deja para la etapa 4.

## Material de referencia

- [Documentación de PostgreSQL: bloqueos a nivel de fila (`FOR SHARE`)](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS), [`UPDATE`](https://www.postgresql.org/docs/current/sql-update.html) y [aislamiento `READ COMMITTED`](https://www.postgresql.org/docs/current/transaction-iso.html#XACT-READ-COMMITTED), para las dos carreras.
- ADR-0002: origen de las dos carreras que resuelve este ADR.
- Len Bass, Paul Clements y Rick Kazman, *Software Architecture in Practice*, 4.ª ed., capítulo 8 ("Modifiability"): reducir el acoplamiento con interfaces.
- `features/stage-3-battles.md`: la idea de Federico y la revisión del agente.
- Plantilla basada en [ADR-template de Paulo Merson](https://github.com/pmerson/ADR-template/blob/master/ADR-template_es-ES.md).
