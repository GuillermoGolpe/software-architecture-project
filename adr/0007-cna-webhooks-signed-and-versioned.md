# ADR-0007 - Habilitación ante la CNA con avisos por webhook firmados y versionados

## Equipo

- Federico Vareika

## Fuerzas

- **La respuesta de la CNA llega después** (F2): el pedido de habilitación queda pendiente, y la aprobación, la observación o el rechazo llegan más tarde. Al aprobarse se guarda el NNF.
- **La suspensión o la revocación rige "desde ese momento"** (F3), sin alterar lo hecho antes. La CNA la notifica por su cuenta, sin que se la pidamos.
- **Una notificación duplicada no genera inconsistencias** (F2, R4). Un servicio que reintenta hasta que le confirmamos también puede entregar avisos desordenados: un reintento viejo puede llegar después de un aviso más nuevo.
- **La CNA puede estar caída o lenta** (R3), y lo que no depende de ella tiene que seguir funcionando.
- **Hay que registrar quién modificó cada cosa** (R6). En los cambios de estado de la habilitación, quien modifica es la CNA, y el endpoint que recibe sus avisos no tiene un usuario con JWT (ADR-0003).
- **Cada llamada a un servicio externo queda en los logs** con el servicio, la duración y el resultado, y alimenta la métrica de errores por servicio externo (R7).
- **El simulador tiene que mostrar** aprobaciones, rechazos, suspensiones, demoras, caídas y notificaciones duplicadas (R8, alcance de la letra).
- **La habilitación la consumen otras etapas:** solo Farmeadores habilitados crean batallas (F4) y registran tiradas (F6); los perfiles pueden mostrar el NNF y las especialidades (F12); el inventario de Skills es del Farmeador (F15, F16).
- **Decisiones previas:**
  - el ADR-0001 deja la habilitación en el módulo `farmers`, con un puerto para la CNA, y la asincronía persistente para la etapa 4;
  - el ADR-0002 deja las garantías contra duplicados en la base;
  - el ADR-0003 dejó las notificaciones fuera del middleware de usuario, con su autenticación pendiente para este ADR, y el componente de reintentos con timeout y circuit breaker en `platform/`;
  - el ADR-0004 fija que el rol Farmeador lo escribe solo `farmers`, en la misma transacción que la habilitación, y que cada operación que cambia algo queda en `operations`.
- **Criterio del equipo:**
  - "Hacer cierta cantidad de reintentos con timeouts";
  - "Al final preferimos el versionado: cada notificación trae una versión, y solo se aplica si es mayor que la última guardada";
  - "Prefiero el JWT, ya hicimos trabajo con eso en la etapa anterior, y es la forma de verificar que la notificación es del CNA".

**Requisitos relacionados:** F2, F3, R3, R4, R6, R7, R8. Más adelante, F4, F6, F12, F15 y F16, que consumen la habilitación.

## Decisión

Nosotros integraremos la habilitación ante la CNA así:

1. **El pedido sale del backend con nuestro id.** El Farmeador pide la habilitación con sus datos y al menos una especialidad. `farmers` genera el id de la solicitud y se lo manda a la CNA junto con nuestra URL de avisos, que sale de la configuración (`.env`). La llamada usa el componente de reintentos, timeout y circuit breaker de `platform/` (ADR-0003). La CNA trata nuestro id como clave: un reintento del mismo pedido devuelve la misma solicitud, sin crear otra.
2. **Con la CNA caída, la solicitud no se guarda.** Primero se llama a la CNA y, si acepta, la solicitud se guarda como pendiente en una transacción corta. Si la CNA no responde después de los reintentos, se responde `503` y no queda nada guardado. El usuario vuelve a pedir, igual que en el registro de usuarios (ADR-0004).
3. **La CNA avisa por webhook.** Cada cambio de estado llega como un `POST` a nuestro endpoint de avisos, que queda fuera del middleware de usuario. Cada aviso deja un log con `service: 'cna'`, `operation` y `outcome`: aplicado, descartado por la versión o rechazado (R7).
4. **El aviso es un JWT firmado por la CNA.**
   - El cuerpo es un JWT firmado con la clave privada de la CNA, con un único algoritmo asimétrico fijo.
   - Lleva el emisor (`iss`), el destinatario (`aud`) y un vencimiento corto (`exp`).
   - El backend lo verifica con la clave pública de la CNA, que lee de `.env`, igual que el token del login. El verificador de `jose` pasa a `platform/`, para que `users` y `farmers` usen el mismo.
5. **El aviso trae el estado completo y su versión.** No trae el cambio, sino el estado entero: la solicitud, el estado, el NNF si lo hay, y una versión que la CNA incrementa en cada aviso de esa solicitud. La CNA es la autoridad sobre el estado: se aplica cualquier aviso con una versión mayor que la guardada, sin validar la transición.
6. **El aviso se aplica con una actualización condicional.** Un `UPDATE ... WHERE id = $1 AND version < $2` cambia el estado, el NNF y la versión en una sola sentencia. Si actualiza una fila, en la misma transacción se agrega o se quita el rol Farmeador por la interfaz pública de `users`, y se registra la operación en `operations`, con la CNA como actor. Si no actualiza ninguna, el aviso es un duplicado o es viejo, y no se hace nada más.
7. **La respuesta al aviso,** si hubo transacción, se da después del commit:
   - `2xx` si se aplicó y también si se descartó por la versión, para que la CNA deje de reintentar;
   - `401` si la firma o los claims no son válidos;
   - `404` si la solicitud no existe. La CNA reintenta, y eso cubre el aviso que llega antes de que se confirme la transacción del punto 2;
   - `409` si el NNF ya lo tiene otro usuario. La transacción se revierte y queda un log `error`.

   Ante cualquier respuesta que no sea `2xx`, la CNA reintenta un número limitado de veces, con espera entre intentos, y después abandona ese aviso.
8. **El modelo de la solicitud:**
   - estados: pendiente, aprobada, observada, rechazada, suspendida y revocada;
   - el usuario tiene el rol Farmeador solo mientras su solicitud está aprobada;
   - observada y rechazada cierran esa solicitud, y el usuario puede pedir otra;
   - una suspensión se puede levantar: la CNA manda un aviso con el estado aprobada y una versión mayor, y el rol vuelve;
   - revocada no deja volver a pedir;
   - un índice único parcial permite una sola solicitud por usuario entre pendiente, aprobada, suspendida y revocada. El segundo pedido responde `409` sin llamar a la CNA;
   - el NNF es único entre usuarios (punto 7);
   - las especialidades son una lista de textos libres, con al menos uno;
   - el Farmeador se identifica con el id de su usuario.
9. **El simulador de la CNA es un proceso aparte,** como el de autenticación (ADR-0003). Firma sus avisos con su clave privada, que solo existe en su entorno, y los reintenta como dice el punto 7. Por su API de control muestra aprobación, observación, rechazo, suspensión, levantamiento de la suspensión, revocación, demora, caída, aviso duplicado y avisos desordenados. El puerto de la CNA de `farmers` tiene un adaptador HTTP y uno en memoria.

## Justificación

Elegimos el webhook porque la letra dice que "la CNA notifica" (F3) y porque es la única forma de que una suspensión rija "desde ese momento". Con consultas periódicas, rige recién en la consulta siguiente.

Firmamos el aviso con un JWT asimétrico por el criterio del equipo. Es la forma de verificar que el aviso viene de la CNA: el backend solo tiene la clave pública, así que ni un `.env` filtrado ni nosotros podemos fabricar un aviso. Eso da no repudio de cada cambio de estado que registramos con la CNA como actor (R6). Además, reusa el mecanismo del login (ADR-0003), y el sistema verifica la identidad de los servicios externos de una sola forma (regla 5 de `AGENTS.md`).

El versionado es el criterio del equipo, y resuelve con una sola pieza los duplicados y el desorden. Una clave de idempotencia descarta el aviso repetido, pero no el aviso viejo que llega después de uno nuevo: si una suspensión se reintenta después de que se levantó, la clave no la frena, porque es un aviso distinto, y el Farmeador quedaría suspendido sin motivo. La versión sí la frena. Como la suspensión se puede levantar, los estados forman un ciclo, y una actualización condicional por estado tampoco alcanza.

El aviso trae el estado completo porque el versionado descarta los avisos viejos, y con ellos se pueden saltear versiones intermedias. Si el NNF viajara solo en la aprobación y llegara antes la suspensión, se perdería. Por la misma razón, la CNA es la autoridad y no validamos la transición: un aviso salteado no puede dejar la solicitud trabada.

La actualización condicional pone la garantía en la base (ADR-0002): dos avisos simultáneos se ordenan por el bloqueo de la fila, sin leer y después escribir. El rol y `operations` van en la misma transacción porque así el rol no puede quedar desparejo con la habilitación (ADR-0004), y un descarte no deja registro.

Respondemos `2xx` a los descartes porque el emisor reintenta mientras no le confirmamos. Un error ante un duplicado lo haría reintentar para siempre.

Con la CNA caída no guardamos la solicitud porque guardarla para reenviarla después necesita un mecanismo persistente de reintento (un outbox), y el ADR-0001 deja la asincronía persistente para la etapa 4. Llamamos a la CNA antes de guardar para no tener una transacción abierta durante los reintentos. El id que mandamos hace que un reintento no cree una segunda solicitud (R4).

Suposiciones:
- La letra nombra solo la suspensión y la revocación (F3). Que una suspensión se pueda levantar lo agrega el equipo, porque una suspensión que no se levanta equivale a una revocación.
- La letra no dice qué pasa después de una observación, de un rechazo o de una revocación. Lo decidió el equipo (punto 8).
- La letra no pide reconciliar consultando a la CNA, así que un aviso que nunca llega es un riesgo aceptado.

### Impacto en los atributos de calidad (ISO/IEC 25010:2023)

| Característica | Efecto | Justificación |
|---|---|---|
| Adecuación funcional | + | La suspensión rige apenas llega el aviso (F3), y el estado completo con su versión evita los estados inconsistentes por duplicados o desorden (F2). |
| Eficiencia de desempeño | = | La firma se verifica en memoria y cada aviso es un `UPDATE` por clave primaria. No agrega carga a los pedidos de los usuarios. |
| Compatibilidad | + | El webhook con un JWT es un contrato estándar. |
| Capacidad de interacción | = | El usuario no lo nota. Con la CNA caída, el pedido responde `503` y se vuelve a pedir (R3). |
| Fiabilidad | + | Un aviso duplicado o viejo no tiene efecto (R4), y la CNA reintenta mientras no confirmamos. Con la CNA caída, solo falla pedir la habilitación (R3). Como costo, un aviso que nunca llega deja la solicitud pendiente sin reconciliación, y como una pendiente bloquea pedir otra, el Farmeador no puede volver a pedir. Es un riesgo aceptado: sin plata de por medio, no justifica consultar a la CNA (criterio, "Skills y pagos"). |
| Seguridad | + | Solo la CNA puede firmar un aviso, así que hay no repudio de cada cambio de estado (R6), y un `.env` filtrado no permite falsificar avisos. |
| Mantenibilidad | + | Reusa `jose`, el patrón de ADR-0003 y el componente de reintentos, con un solo verificador en `platform/`. La pasarela de pagos (F15) puede reusar el verificador. Como costo, suma un segundo par de claves, un simulador con diez modos y el traslado del verificador de `users` a `platform/`. |
| Flexibilidad | + | Un servicio real de la CNA reemplaza al simulador cambiando solo la clave pública y el adaptador (R3). |
| Protección (safety) | = | Sin impacto. |

## Estado

Aceptada

## Consecuencias

- Se adoptó por: una suspensión o una revocación rige en el pedido siguiente al aviso (F3).
- Se adoptó por: los avisos duplicados y los desordenados no dejan inconsistencias, con una sola sentencia en la base (F2, R4).
- Se adoptó por: el backend no tiene ningún secreto que permita fabricar avisos de la CNA, y cada cambio de estado queda atribuido a ella (R6).
- Se adoptó por: el sistema verifica la identidad de los servicios externos de una sola forma.
- Se adoptó a pesar de: hay que generar y configurar un segundo par de claves, para el simulador de la CNA. Una configuración equivocada rechaza todos los avisos.
- Se adoptó a pesar de: el contrato depende de que la CNA mande el estado completo y una versión estrictamente creciente por solicitud. Lo cumple el simulador; un proveedor real tendría que ofrecerlo, o su adaptador tendría que derivarlo.
- Se adoptó a pesar de: con la CNA caída, el usuario tiene que volver a pedir la habilitación.
- Se adoptó a pesar de: si la CNA confirma un pedido y después falla nuestro guardado, la CNA tiene una solicitud que nosotros no. Sus avisos responden `404` hasta que la CNA agota sus reintentos, sin efecto. El usuario vuelve a pedir, con un id nuevo. Lo mismo pasa con dos pedidos simultáneos del mismo usuario: los dos llegan a la CNA, y el índice parcial rechaza el segundo guardado.
- Riesgo: un aviso que nunca llega deja la solicitud pendiente. No hay reconciliación.
- Riesgo: si la verificación acepta otro algoritmo o no revisa un claim, cualquiera puede aprobarse solo. Cada rechazo tiene su test.
- Contempla a futuro: en la etapa 3, `farmers` expone en su `index.ts` una consulta de habilitación que recibe la transacción, para la carrera entre una suspensión y la creación de una batalla (F4, ADR-0002). F6 (etapa 4) usa la fila de rol, que ya se lee en cada pedido. También expone los datos del Farmeador para F12 (etapa 6). El id del Farmeador es el del usuario, así que el inventario de F15 y F16 (etapas 7 y 8) no necesita otro id. La pasarela de pagos puede reusar el verificador de avisos.
- Se implementa ahora (etapa 2): el verificador en `platform/`; el módulo `farmers` con su puerto de la CNA, sus adaptadores HTTP y en memoria, sus tablas y el endpoint de avisos; el simulador de la CNA con sus modos y la generación de sus claves; tests de dos avisos simultáneos, del mismo aviso dos veces, de los avisos desordenados y de dos pedidos simultáneos del mismo usuario contra Postgres.

### Opción rechazada: clave de idempotencia en la tabla de operaciones

Era la primera idea del criterio del equipo: una columna única y nullable en la tabla de operaciones, que se inserta en la misma transacción que la operación; si la fila ya existe, no se hace nada. El chequeo es atómico, pero exige que la CNA dé una clave por aviso o acepte la nuestra, y descarta solo el aviso repetido. Un aviso viejo y distinto, como una suspensión que se reintenta después de que se levantó, tiene otra clave y se aplicaría, dejando al Farmeador suspendido sin motivo. El equipo prefirió el versionado.

### Opción rechazada: webhook con firma HMAC y secreto compartido

El aviso sería JSON, con un header que lleva un HMAC del cuerpo, hecho con un secreto que tienen la CNA y el backend. Es más simple y es lo habitual en webhooks. Pero el secreto lo tienen las dos partes: un `.env` filtrado permite falsificar avisos, y no hay forma de demostrar que un cambio de estado lo hizo la CNA (R6). Además, el sistema tendría dos formas distintas de verificar a un servicio externo, la del login y esta. Va contra el criterio del equipo.

### Opción rechazada: consultas periódicas a la CNA (polling)

Un proceso consultaría cada cierto tiempo el estado de las solicitudes vivas. No habría un endpoint público que proteger, y una consulta fallida se corrige en la siguiente. Pero la suspensión regiría recién en la consulta siguiente, no "desde ese momento" (F3). Habría consultas aunque nada cambie, con una carga que crece con las solicitudes, y un proceso periódico persistente que adelanta la asincronía de la etapa 4 (ADR-0001). Además, la letra describe a la CNA notificando, no respondiendo consultas.

## Material de referencia

- [RFC 7519: JSON Web Token (JWT)](https://www.rfc-editor.org/rfc/rfc7519).
- [RFC 8725: JSON Web Token Best Current Practices](https://www.rfc-editor.org/rfc/rfc8725), sobre fijar el algoritmo y verificar los claims.
- Gregor Hohpe y Bobby Woolf, *Enterprise Integration Patterns*: Idempotent Receiver, y Request-Reply con Return Address.
- [Documentación de PostgreSQL: `UPDATE`](https://www.postgresql.org/docs/current/sql-update.html) y [índices parciales](https://www.postgresql.org/docs/current/indexes-partial.html).
- Michael T. Nygard, *Release It!*, 2.ª ed., capítulo 5 ("Stability Patterns"): timeouts, circuit breaker y reintentos.
- `features/stage-2-cna-registration.md`: la idea de Federico y la revisión del agente.
- Plantilla basada en [ADR-template de Paulo Merson](https://github.com/pmerson/ADR-template/blob/master/ADR-template_es-ES.md).
