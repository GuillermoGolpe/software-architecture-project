# ADR-0003 - JWT emitido por el servicio de autenticación y verificado localmente

## Equipo

- Federico Vareika

## Fuerzas

- **El ingreso es de un servicio externo** (F1): "El ingreso es por un servicio externo de autenticación". La letra pide simuladores, no servicios reales, y el simulador de autenticación tiene que mostrar éxito, rechazo, demora, caída y respuesta duplicada (R8, `AGENTS.md`).
- **El acceso depende del rol** (F1, R6), y casi todas las funcionalidades (F2 a F19) necesitan saber quién hace cada pedido y con qué roles. Los roles cambian mientras el usuario tiene la sesión abierta:
  - un Administrador asigna roles (criterio del equipo);
  - la CNA suspende o revoca una habilitación, y desde ese momento se impiden las acciones que la requieren (F3).
- **Si el servicio cae, lo que no depende de él sigue funcionando** (R3). No controlamos su disponibilidad ni su latencia.
- **La verificación corre en cada pedido**, incluido el registro de una tirada, que tiene que responder en menos de 500 ms (R1), también en picos de 50 veces la carga normal (R2).
- **Registro sin identificaciones duplicadas** (F1), y un registro o un logout repetido no deja estados inconsistentes (R4).
- **Cada llamada externa queda registrada** con el servicio, la duración y el resultado, y alimenta la métrica de errores por servicio externo (R7).
- **El ADR-0001 fija dónde va cada pieza:**
  - el mecanismo que verifica la identidad y el rol de cada pedido vive en `src/platform/`, que no depende de ningún módulo;
  - los usuarios y sus roles son de `users`;
  - cada servicio externo se usa a través de un puerto, con un adaptador real y uno simulado.
- **El ADR-0002:** las garantías contra duplicados las da la base, y cada tabla tiene un único dueño.
- **Criterio del equipo:**
  - "el login ya no se perderia si se cae el servicio";
  - "Hacer cierta cantidad de reintentos con timeouts";
  - "Que el sistema no dependa de servicios externos";
  - "Todas las tecnologias que vayamos a usar, las tenes que consultar antes conmigo".

**Requisitos relacionados:** F1, F3, R1, R2, R3, R4, R6, R7, R8. Indirectamente, F2 a F19, que usan la identidad y el rol que da esta pieza.

## Decisión

Nosotros integraremos el servicio de autenticación así:

1. **El servicio emite un JWT firmado con su clave privada.** El cliente ingresa a través del backend: manda email y contraseña, el backend se los pasa al servicio y le devuelve al cliente el JWT que recibe. El registro también pasa por el backend, que crea la cuenta en el servicio y el usuario en `users`. El backend no guarda contraseñas ni las escribe en los logs.
2. **El backend verifica el JWT localmente, sin llamar al servicio.**
   - Usa la clave pública del servicio, que lee de la configuración (`.env`).
   - Acepta un único algoritmo asimétrico fijo y rechaza cualquier otro, incluido `none`.
   - Verifica la firma, el vencimiento (`exp`), el emisor (`iss`) y el destinatario (`aud`).
   - La clave privada existe solo en el entorno del simulador. El par de claves se genera en cada máquina y no se commitea.
3. **El token identifica al usuario y no lleva roles.** El claim `sub` es el id del usuario en el servicio, y `users` lo guarda con una restricción única. En cada pedido, una sola consulta a nuestra base dice si el token está revocado y trae los roles del usuario.
4. **El logout revoca el token en nuestra base.** El id del token (`jti`) se guarda en una tabla de tokens revocados de `users`. Los tokens duran poco, con un vencimiento configurable. Esa tabla no es historia (ADR-0002), así que admite el `DELETE` de las filas vencidas. No hay refresh tokens.
5. **El middleware vive en `src/platform/` y trabaja contra una interfaz.** `platform/` define una interfaz del tipo "dado un token, devolvé el usuario y sus roles", y `users` la implementa. Las dos se conectan al armar la app. El middleware se aplica por ruta, así que las rutas sin usuario (health, registro, ingreso y, más adelante, las notificaciones de la CNA y de pagos) quedan afuera.
6. **Las llamadas al servicio usan timeout, reintentos y circuit breaker.**
   - Cada intento tiene un timeout.
   - Los reintentos son pocos, y solo ante un timeout o una falla del servicio, nunca ante un rechazo de credenciales.
   - Si el servicio sigue fallando, el circuit breaker corta las llamadas por un tiempo y el ingreso responde enseguida que el servicio no está disponible.

   Esta lógica es un componente de `src/platform/` que reusan después la CNA, la IA y los pagos. Cada módulo lo usa dentro del adaptador de su puerto (regla 7 del ADR-0001). El componente registra en cada llamada el servicio, la duración y el resultado, que alimentan la métrica de errores por servicio externo (R7).
7. **El simulador es un proceso aparte**, con su propio puerto, fuera del código del backend. Su comportamiento (éxito, rechazo, demora, caída y respuesta duplicada) se elige por configuración. La integración con el simulador usa HTTP, como con un servicio real. El puerto de autenticación de `users` tiene un adaptador HTTP y uno en memoria para los tests unitarios.

## Justificación

Elegimos que el backend verifique el JWT localmente porque es la única forma de que el login no se pierda si se cae el servicio, que es lo que pide el criterio del equipo y R3. Con el servicio caído solo fallan los ingresos nuevos, y responden rápido gracias al circuit breaker. Las sesiones abiertas siguen funcionando hasta que vence su token. Además, verificar en memoria y hacer una sola consulta con índice deja margen para los 500 ms de F6 (R1), sin trasladarle al servicio externo cada pedido de un pico (R2).

Que el servicio firme y el backend solo verifique respeta que el ingreso sea de un servicio externo (F1). También deja al backend sin ningún secreto capaz de crear identidades: aunque se filtre el `.env` del backend, la clave pública no sirve para fabricar tokens. Fijamos el algoritmo porque aceptar el que trae el token permite ataques conocidos, como `alg: none` o usar la clave pública como secreto de HMAC.

Los roles no van en el token porque cambian con la sesión abierta. Una suspensión de la CNA rige "desde ese momento" (F3) y un Administrador puede quitar un rol. Si los roles viajaran en el token, valdrían hasta su vencimiento. Leerlos de nuestra base no depende de ningún servicio externo. La revocación del logout aprovecha esa misma consulta.

La clave pública se lee de la configuración, y no del servicio al arrancar, para que el backend pueda arrancar y verificar tokens aunque el servicio esté caído (R3).

Usamos reintentos con timeout porque lo pide el criterio, y sumamos el circuit breaker para no esperar todos los reintentos en cada ingreso mientras el servicio está caído. Lo dejamos en `platform/` para que todas las llamadas externas se protejan igual (R3, regla 5 de `AGENTS.md`). Es lógica técnica, sin reglas de negocio, como pide el ADR-0001. El ADR-0001 preveía agregar las tácticas de tolerancia a fallos detrás de los puertos en la etapa 4; las adelantamos a la etapa 1 porque la autenticación es el primer servicio externo, y siguen estando detrás de los puertos.

El simulador es un proceso aparte porque el servicio es externo (F1, R3). Así la caída se demuestra de verdad, apagándolo, y el adaptador HTTP es el mismo que usaría un servicio real.

Suposiciones:
- La letra no pide rotación de claves ni refresh tokens, así que no los agregamos (regla 4).
- La identificación que no se duplica es el email. Cómo se modela el usuario lo decide el ADR-0004.

### Impacto en los atributos de calidad (ISO/IEC 25010:2023)

| Característica | Efecto | Justificación |
|---|---|---|
| Adecuación funcional | + | El ingreso es del servicio externo (F1), los roles están al día en cada pedido (F1, F3) y el logout anula el token. |
| Eficiencia de desempeño | + | La firma se verifica en memoria y la base se consulta una vez, con índice. Entra en los 500 ms de F6 (R1) sin depender de la latencia del servicio. |
| Compatibilidad | + | JWT es un estándar que entiende cualquier proveedor de autenticación (F1). |
| Capacidad de interacción | = | Cuando el token vence hay que volver a ingresar, pero con un `401` claro. |
| Fiabilidad | + | Las sesiones abiertas siguen si se cae el servicio (R3, criterio), hasta que vence su token. Solo fallan los ingresos nuevos, con una respuesta rápida por el circuit breaker. |
| Seguridad | + | La clave privada nunca está en el backend. El algoritmo es fijo, los claims se verifican, la revocación es inmediata y cada operación queda con su usuario (R6). |
| Mantenibilidad | − | Suma la tabla de revocados con su limpieza, la gestión de claves en cada máquina y un circuit breaker propio con tres estados que hay que testear. El puerto y los adaptadores siguen el ADR-0001. A favor, el componente de reintentos con circuit breaker lo reusan la CNA, la IA y los pagos (R3, etapas 2, 4 y 7). |
| Flexibilidad | + | Un proveedor real reemplaza al simulador cambiando solo la clave pública y el adaptador (F1, R3). |
| Protección (safety) | = | Sin impacto. |

## Estado

Aceptada

## Consecuencias

- Se adoptó por: si el servicio de autenticación se cae, las sesiones abiertas siguen funcionando (R3).
- Se adoptó por: la verificación de cada pedido no agrega una llamada externa, así que no pone en riesgo los 500 ms de F6 (R1, R2).
- Se adoptó por: un cambio de rol o una suspensión rige en el pedido siguiente (F1, F3).
- Se adoptó por: el backend no tiene ningún secreto que permita crear tokens.
- Se adoptó por: todas las llamadas externas del sistema se protegen con el mismo componente.
- Se adoptó a pesar de: cada pedido autenticado hace una consulta a Postgres, que pasa a ser necesaria también para verificar la identidad. El ADR-0002 ya la hace el punto único de falla.
- Se adoptó a pesar de: hay que generar y configurar un par de claves en cada máquina, y una configuración equivocada impide verificar todos los tokens.
- Se adoptó a pesar de: el usuario vuelve a ingresar cada vez que vence el token, porque no hay refresh tokens.
- Se adoptó a pesar de: la tolerancia a la caída del servicio dura lo que dura el token. Si el servicio sigue caído cuando vence, ese usuario no puede volver a ingresar hasta que el servicio vuelva. Un vencimiento más largo extiende esa tolerancia, a cambio de que un token robado sirva más tiempo.
- Se adoptó a pesar de: el registro escribe en dos lugares, el servicio y nuestra base. Si falla el segundo, quedan desparejos hasta que se reintente. El servicio responde igual a un registro repetido del mismo email, y así el reintento completa lo que faltó (R4). El detalle se acuerda en la tarea de registro.
- Se adoptó a pesar de: un circuit breaker propio es código nuestro que hay que testear en sus tres estados (cerrado, abierto y semiabierto).
- Riesgo: si la verificación acepta otro algoritmo o no revisa un claim, cualquiera puede fabricar un token. Cada rechazo tiene su test.
- Riesgo: la tabla de revocados crece si no se borran las filas vencidas.
- Contempla a futuro: la CNA (etapa 2), la IA (etapa 4) y los pagos (etapa 7) usan el mismo componente de reintentos con circuit breaker. Las notificaciones de la CNA y de pagos quedan fuera del middleware de usuario, y cómo se autentican lo deciden sus ADRs.
- Se implementa ahora (etapa 1): el simulador con sus cinco comportamientos y la generación de claves; el puerto de autenticación de `users` con sus adaptadores HTTP y en memoria; el middleware de `platform/` y su interfaz; la tabla de revocados; el componente de reintentos con circuit breaker; un test que demuestra que, con el servicio caído, un token emitido antes sigue funcionando y un ingreso nuevo falla rápido.

### Opción rechazada: validación remota del token en cada pedido (introspección)

El token sería opaco, y en cada pedido el backend le preguntaría al servicio si sigue siendo válido. Es lo que decía el criterio del equipo antes de esta decisión. Es simple y no guarda estado en el backend, pero hace que todo el sistema dependa del servicio: si se cae, nadie puede hacer nada. Eso va contra R3 y contra el criterio actual. Además, suma una llamada externa a cada pedido, incluida la de F6, que dejaría de cumplir los 500 ms cuando el servicio tarde (R1), y le traslada al servicio cada pico de 50 veces la carga normal (R2).

### Opción rechazada: sesión propia del backend

El servicio solo confirmaría las credenciales, y después el backend emitiría su propio JWT, firmado con un secreto de su `.env`. Tendría la misma fiabilidad y el mismo desempeño que la opción elegida, pero el backend pasaría a guardar un secreto capaz de crear tokens: si se filtra, se puede fabricar cualquier identidad, incluida la de un Administrador. Además, la sesión dejaría de ser del servicio externo que pide F1, y el formato del token sería propio, sin que lo reconozca otro proveedor.

## Material de referencia

- [RFC 7519: JSON Web Token (JWT)](https://www.rfc-editor.org/rfc/rfc7519).
- [RFC 8725: JSON Web Token Best Current Practices](https://www.rfc-editor.org/rfc/rfc8725), sobre fijar el algoritmo y verificar los claims.
- [RFC 7662: OAuth 2.0 Token Introspection](https://www.rfc-editor.org/rfc/rfc7662), la opción rechazada.
- Circuit breaker, en `patterns.md`.
- Michael T. Nygard, *Release It!*, 2.ª ed., capítulo 5 ("Stability Patterns"): timeouts, circuit breaker y reintentos.
- Len Bass, Paul Clements y Rick Kazman, *Software Architecture in Practice*, 4.ª ed., capítulo 4 ("Availability"): tácticas de detección y recuperación de fallas.
- `features/stage-1-authentication.md`: la idea de Federico y la revisión del agente.
- Plantilla basada en [ADR-template de Paulo Merson](https://github.com/pmerson/ADR-template/blob/master/ADR-template_es-ES.md).
