# ADR-0004 - Roles en `users` y registro global de operaciones en `platform/`

## Equipo

- Federico Vareika

## Fuerzas

- **El acceso depende del rol** (F1, R6). Los roles de la letra son Usuario, Farmeador, Organizador, Moderador y Administrador.
- **Una persona puede tener varios roles**, y el Administrador asigna y quita roles (criterio del equipo). Según la idea de Federico, un Administrador no gestiona sus propios roles.
- **El primer usuario registrado es Administrador** (criterio del equipo). Dos registros simultáneos con la base vacía no pueden terminar con dos primeros Administradores, y el sistema no puede quedar sin Administradores.
- **El Farmeador sale de la habilitación de la CNA** (F2), y una suspensión o revocación rige "desde ese momento" (F3). No lo asigna un Administrador.
- **Registro sin identificaciones duplicadas** (F1). ADR-0003 fijó el email como identificación y el claim `sub` del token como vínculo con el usuario.
- **El registro de operaciones** (R6): "quién registró, moderó, impugnó o modificó cada cosa". La letra no enumera las operaciones ni define los campos. Lo van a escribir casi todos los módulos: F2 a F8 y F13 a F18.
- **Repetir un pedido no duplica nada** (R4): ni roles, ni usuarios, ni entradas del registro.
- **Cada pedido autenticado lee los roles** en una sola consulta (ADR-0003), también la de F6, que tiene que responder en menos de 500 ms (R1, R2).
- **ADR-0001:**
  - los usuarios y sus roles son de `users`, y la tabla de módulos le asigna R6;
  - "dónde se guarda el registro de operaciones (R6) se decide en la etapa 1";
  - cada tabla tiene un único dueño;
  - `platform/` no tiene reglas de negocio ni depende de módulos;
  - las interfaces públicas pueden recibir la transacción en curso.
- **ADR-0002:** el registro de operaciones es una tabla de historia append-only, protegida con triggers. Las garantías contra duplicados y carreras las da la base.
- **Criterio del equipo:**
  - "prefiero tener un registro a modo de "logs" de todas las operaciones";
  - "prefiero que las operaciones esten en una tabla "global" "operations" o algo asi q sea append-only.";
  - API REST.

**Requisitos relacionados:** F1, F2, F3, R1, R3, R4, R6, R7. Indirectamente, F4 a F8 y F13 a F18, que registran sus operaciones; F11, F12 y F19, cuyas consultas piden login; y R5, que traza los cambios de puntaje por su cuenta.

## Decisión

Nosotros haremos lo siguiente:

1. **Roles en `users`.** Una tabla de roles por usuario, con una restricción única (usuario, rol), guarda los roles Farmeador, Organizador, Moderador y Administrador. Usuario no se guarda: todo usuario registrado lo es.
2. **El Administrador gestiona Organizador, Moderador y Administrador.**
   - No puede cambiar sus propios roles.
   - Quitar el rol de Administrador falla si deja al sistema sin ninguno.
   - El primer usuario registrado recibe el rol de Administrador.

   Las dos garantías sobre Administradores las da la base. Con la base vacía no hay ninguna fila que bloquear, así que el registro y la baja del rol de Administrador toman un advisory lock de transacción de Postgres (`pg_advisory_xact_lock`) con una clave fija. Dentro de ese bloqueo, el registro verifica si ya hay usuarios y la baja verifica que quede otro Administrador.
3. **El Farmeador es una fila de rol que escribe solo `farmers`.** Desde la etapa 2, `farmers` lo agrega o lo quita a través de la interfaz pública de `users`, en la misma transacción que la aprobación, la suspensión o la revocación de la habilitación. El Administrador no puede asignarlo ni quitarlo.
4. **Registro con email, contraseña y confirmación.** El backend verifica que la confirmación coincida y le pasa al servicio de autenticación solo el email y la contraseña (ADR-0003). Guarda el email en minúsculas, con una restricción única, junto con el `sub` que devuelve el servicio. El registro escribe en dos lugares, y el contrato con el servicio cierra el caso en que el segundo falla:
   - si el email es nuevo para el servicio, crea la cuenta y devuelve su `sub`;
   - si el email ya existe con **la misma contraseña**, devuelve el mismo `sub`. Así, reintentar un registro que quedó a medias lo completa (R4);
   - si el email ya existe con otra contraseña, lo rechaza, y nadie puede quedarse con una cuenta a medio crear;
   - si el usuario ya existe en nuestra base, el backend responde `409 EMAIL_ALREADY_REGISTERED`;
   - si el servicio no responde después de los reintentos, el backend responde `503` y no crea nada (ADR-0003).
5. **Registro global de operaciones en `platform/`.**
   - `platform/` es dueño de la tabla `operations` y expone una función para registrar una entrada, que cada módulo llama dentro de la transacción de su operación.
   - Se registra toda operación que cambia algo y se completa bien, hecha por un usuario o por un servicio externo. Las consultas y los pedidos rechazados no se registran: van a los logs (R7). Tampoco se registran los cambios que hace el propio sistema sin que nadie los pida, como generar un evento (F9), aplicar el puntaje (F10) o detectar un Aura Moment (F11), porque R5 ya los traza con su tirada, su evaluación y su versión de reglas.
   - Cada entrada guarda el momento, quién la hizo (un usuario, o un servicio externo cuando no hay usuario), la acción como un texto fijo en `CAPS_SNAKE_CASE`, el tipo y el id de la cosa afectada, y el `requestId`. El id del usuario se guarda sin clave foránea, para que la tabla de `platform/` no dependa del schema de `users`.
   - Una entrada se escribe solo si la operación cambió algo. Por ejemplo, si la base no insertó la fila porque ya existía, no hay entrada. Así un pedido repetido no duplica el registro (R4).
   - `platform/` es el único dueño de tablas que no es un módulo. Su acceso a datos vive en `src/platform/`, donde ADR-0002 permite el ORM, con SQL parametrizado y sin modelos (`AGENTS.md`, "Herramientas").
   - Es una tabla de historia: un trigger rechaza `UPDATE`, `DELETE` y `TRUNCATE` (ADR-0002).
6. **Endpoints:**
   - `POST /users` para registrarse;
   - `GET /users/me` para ver el usuario actual y sus roles;
   - `PUT /users/{id}/roles/{role}` y `DELETE /users/{id}/roles/{role}` para gestionar roles, idempotentes: asignar un rol que ya tiene o quitar uno que no tiene responde igual y no registra otra operación.
7. **Acceso por rol en cada ruta.** El middleware de ADR-0003 recibe, para cada ruta, los roles que la pueden usar, y responde `403` si el usuario no tiene ninguno. Las reglas que dependen de los datos, como que un Administrador no cambie sus propios roles, las verifica el caso de uso de cada módulo.
8. **Las consultas piden login.** Solo quedan sin login el health, el registro, el ingreso y las notificaciones de servicios externos (ADR-0003).

## Justificación

Ponemos el registro de operaciones en `platform/` porque lo escriben casi todos los módulos y no tiene reglas de negocio: guarda quién hizo qué, sin decidir nada. Si fuera de `users`, todos los módulos dependerían de `users` solo para registrar. En `platform/`, ningún módulo depende de otro para registrar, y `platform/` sigue sin depender de módulos (ADR-0001). Es el mismo razonamiento del componente de servicios externos de ADR-0003. Así, `users` sigue siendo dueño de los roles y del acceso, que es la otra mitad de R6, y `platform/` es dueño del registro.

Una tabla global responde la pregunta de R6, "quién hizo qué", en un solo lugar, como pide el criterio del equipo. La escribimos en la misma transacción que la operación (regla 6 del ADR-0001), para que no haya operación sin registro ni registro sin operación. La protegemos con un trigger porque un registro que se puede editar no prueba nada (ADR-0002).

Registramos solo lo que cambia algo y se completa, porque "todas las operaciones" incluiría las consultas, que son la mayoría de los pedidos y no dicen quién modificó nada. Los rechazos y los errores ya quedan en los logs de R7.

El Farmeador es una fila de rol para que la consulta única por pedido de ADR-0003 alcance para todos los roles, sin consultar `farmers` en cada pedido (R1). La escribe `farmers` en la misma transacción que la habilitación, así la suspensión rige desde ese momento (F3) y el rol no puede quedar desparejo con la habilitación. Una notificación duplicada de la CNA no duplica el rol, por la restricción única (R4).

Las garantías sobre Administradores van en la base porque son carreras entre pedidos, y el ADR-0002 decidió resolverlas ahí.

Que las consultas pidan login es lo más simple y coherente con ADR-0003. Además, la letra describe al Usuario como alguien que "consulta batallas, perfiles y rankings": un rol, no un visitante anónimo.

Suposición: la intervención del Moderador también se guarda en las tablas de `scoring` (R5). No es una duplicación: esas tablas explican por qué cambió el puntaje, y `operations` dice quién hizo qué.

### Impacto en los atributos de calidad (ISO/IEC 25010:2023)

| Característica | Efecto | Justificación |
|---|---|---|
| Adecuación funcional | + | Roles múltiples, Farmeador según la habilitación (F2, F3) y todas las operaciones en un registro (R6, criterio). |
| Eficiencia de desempeño | − | Leve. Los roles se leen en la consulta única de ADR-0003 (R1), pero cada operación suma un insert en `operations` dentro de su transacción, también cada tirada en los picos de R2. Se mide en la etapa 9. |
| Compatibilidad | = | Sin impacto. |
| Capacidad de interacción | + | Endpoints REST idempotentes y errores claros, como `409` para un email repetido y `403` para cambiar los propios roles. |
| Fiabilidad | + | La operación y su registro se confirman juntos. El sistema no queda sin Administradores, ni con dos primeros Administradores. |
| Seguridad | + | Trazabilidad y no repudio, con un registro que no se puede modificar (R6, ADR-0002). El Farmeador no se puede asignar a mano. |
| Mantenibilidad | + | Una sola forma de registrar para todos los módulos, sin acoplarlos a `users` (ADR-0001). |
| Flexibilidad | = | Sin impacto. |
| Protección (safety) | = | Sin impacto. |

## Estado

Aceptada

## Consecuencias

- Se adoptó por: "quién hizo qué" se responde con una sola tabla, que nadie puede modificar (R6).
- Se adoptó por: ningún módulo depende de `users` para registrar sus operaciones.
- Se adoptó por: cada pedido lee todos los roles, incluido el Farmeador, en una sola consulta (R1, ADR-0003).
- Se adoptó por: una suspensión de la CNA quita el rol en la misma transacción, y rige desde ese momento (F3).
- Se adoptó a pesar de: ADR-0001 le asignó R6 a `users`. Con este ADR, R6 queda repartido: `users` se ocupa del acceso por rol, y `platform/` del registro de operaciones.
- Se adoptó a pesar de: `platform/` pasa a ser dueño de una tabla con datos del negocio, aunque sin reglas. Tiene que seguir sin depender de los módulos: las acciones y los tipos de cosa los define cada módulo, no `platform/`.
- Se adoptó a pesar de: el rol Farmeador es un dato derivado de la habilitación. Si `farmers` cambia la habilitación sin pasar por `users`, quedan desparejos. Se cuida con la transacción compartida y con tests en la etapa 2.
- Se adoptó a pesar de: cada operación suma un insert, también cada tirada en los picos de R2. Se mide en la etapa 9.
- Se adoptó a pesar de: la tabla `operations` crece sin límite, porque no se borra. La letra no pide archivarla.
- Riesgo: si un módulo olvida registrar una operación, nada lo detecta automáticamente. Cada operación que cambia algo tiene un test que verifica su entrada.
- Contempla a futuro: F2 y F3 (etapa 2) escriben el rol Farmeador. Todas las etapas registran sus operaciones con la misma función. Los "perfiles" que menciona la tabla de roles empiezan con `GET /users/me`.
- Se implementa ahora (etapa 1): las tablas de usuarios y roles en `users`; la tabla `operations` con su trigger y la función para registrar en `platform/`; el primer y el último Administrador, con tests de concurrencia; los endpoints; las entradas del registro de operaciones para usuario registrado, rol asignado y rol quitado.

### Opción rechazada: el registro de operaciones en `users`

`users` sería dueño de la tabla, y los demás módulos registrarían a través de su `index.ts`. Respetaba al pie de la letra que ADR-0001 le asignó R6 a `users`. Se rechazó porque todos los módulos pasarían a depender de `users` solo para registrar, y `users` mezclaría una preocupación técnica con su dominio.

### Opción rechazada: un módulo `operations`

Un módulo nuevo con su `index.ts` y solo esta tabla. Se rechazó porque tendría `domain/`, `application/` y `adapters/` para una tabla sin reglas de negocio, que es la estructura sin propósito que ADR-0001 evita. Además, había que cambiar la tabla de módulos de ADR-0001.

### Opción rechazada: sin tabla central

Cada tabla de dominio guardaría quién hizo cada cambio. Evitaba una tabla más, pero no había un lugar único para responder "quién hizo qué", que es lo que pide el criterio del equipo.

### Opción rechazada: Farmeador calculado desde la habilitación

El middleware calcularía el rol Farmeador desde el estado de la habilitación en `farmers`, en cada pedido. Evitaba un dato derivado, pero sumaba una consulta a otro módulo en cada pedido (R1), y obligaba al mecanismo de `platform/`, o a `users`, a depender de `farmers`.

## Material de referencia

- `features/stage-1-users-and-roles.md`: la idea de Federico y la revisión del agente.
- [Postgres: advisory locks](https://www.postgresql.org/docs/current/explicit-locking.html#ADVISORY-LOCKS).
- [OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html), sobre qué guardar en un registro de auditoría.
- Len Bass, Paul Clements y Rick Kazman, *Software Architecture in Practice*, 4.ª ed., capítulo 8 ("Security"): tácticas de no repudio y de auditoría.
- Plantilla basada en [ADR-template de Paulo Merson](https://github.com/pmerson/ADR-template/blob/master/ADR-template_es-ES.md).
