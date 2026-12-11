# Feature: Integración con autenticación

- **Etapa:** 1
- **Responsable:** Federico
- **Requisitos:** F1, R3 (parte: el servicio de autenticación caído o lento) y R6 (parte: acceso por rol). Cubre las tareas 1 (ADR-0003) y 5 (ingreso, validación del token y logout) de `plan.md`.

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   Permite que un usuario tenga y pueda acceder a su cuenta. Haciendo en un futuro lo que pueda hacer su rol.
2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   El usuario hace login con email y password. El back envia estos datos al servicio de autenticacion, y devuelve su respuesta. Si los datos son validos, se recibe un jwt firmado con la llave privada del servicio. El jwt se devuelve al usuario, y la llave publica la mantiene el sistema, para verificar el jwt mientras que el usuario lo use.
3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Servicio de autenticacion caido. Datos invalidos deben responder correctamente
4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Se prueba con un simulador del servicio de autenticacion. Se prueba con tests unitarios, y tests de bruno.
5. **¿Qué dudas o alternativas consideraron?**

## Revisión del agente

Qué falta o choca con `requirements.md`, `criteria.md` o los ADRs, y qué cambios sugiere, cada uno con su motivo.

Revisada con el `requirements-analyst` contra `requirements.md`, `criteria.md`, ADR-0001 y ADR-0002. Federico ya decidió: JWT firmado por el servicio de autenticación, verificación local de la firma, roles leídos de nuestra base en cada request, y logout con una lista de tokens revocados en Postgres y vencimiento corto.

### 1. Qué clave firma y qué clave verifica

La primera versión de la idea decía "firmado con la llave publica". Con firma asimétrica, el servicio firma con su clave **privada** y el backend verifica con la **pública**.

**Sugerencia:** corregirlo así en la idea y en el ADR. La clave privada nunca sale del simulador. Federico corrigió la idea.

### 2. La contraseña no se hashea en el cliente

Si el cliente manda el hash, ese hash pasa a funcionar como contraseña: quien lo copie puede ingresar sin conocer la contraseña real. No suma seguridad.

**Sugerencia:**
- la contraseña viaja tal cual, y la protege el transporte (HTTPS en un despliegue real);
- la hashea y la guarda **el servicio de autenticación**, con un algoritmo lento como bcrypt o argon2;
- el backend no guarda contraseñas: solo pasa el pedido y oculta `password` y los tokens en los logs con `redact` de Pino.

### 3. El registro también pasa por el servicio de autenticación (F1, R4)

Si las credenciales son del servicio, el registro (tarea 4) escribe en dos lugares: crea la cuenta en el servicio y el usuario en nuestra base. Si una de las dos escrituras falla, quedan desparejas, y un registro repetido no puede crear dos usuarios.

**Sugerencia:**
- la identificación que no se duplica es el **email**, que es lo que usás para ingresar, con una restricción única en la base (ADR-0002);
- el servicio responde igual a un registro repetido del mismo email (idempotente). Así, si falla el insert en nuestra base, reintentar el registro completa lo que faltó;
- el claim `sub` del token es el id que da el servicio. Se guarda en nuestro usuario con una restricción única, y es lo que vincula el token con el usuario y sus roles.

### 4. Dónde viven las piezas (ADR-0001)

`platform/` no puede importar módulos, pero el middleware tiene que verificar el token, ver si está revocado y cargar los roles.

**Sugerencia:**
- `platform/` define una interfaz, por ejemplo "dado un token, devolvé el usuario y sus roles", y el middleware que la usa;
- el módulo de usuarios la implementa (verificación de la firma, tabla de revocados y roles), y se conecta al armar la app;
- la tabla de revocados es del módulo de usuarios, y no es historia, así que admite el `DELETE` de los tokens vencidos.

### 5. Cómo obtiene el backend la clave pública (R3)

Si el backend le pide la clave al servicio al arrancar, no puede arrancar mientras el servicio esté caído.

**Sugerencia:** la clave pública va en la configuración. Federico eligió que se lea de `.env`, en base64 porque un PEM ocupa varias líneas. Así, verificar un token no depende nunca del servicio. Sin rotación de claves: la letra no la pide.

### 6. Vencimiento del token y costo por request (R1, R2)

Sin refresh tokens, que la letra no pide, cuando el token vence el usuario vuelve a ingresar.

**Sugerencia:**
- un vencimiento corto, por ejemplo de 15 minutos, configurable;
- verificar si el token está revocado y cargar los roles en una sola consulta con índice, porque corre también en F6, que tiene que responder en menos de 500 ms;
- borrar las filas vencidas de la tabla de revocados.

### 7. Qué puede salir mal, además de lo que anotaste

| Caso | Respuesta sugerida |
|---|---|
| Email o contraseña incorrectos | `401 INVALID_CREDENTIALS`, sin reintentar |
| Datos inválidos (falta el email, formato mal) | `400` con el código de validación |
| Servicio lento | timeout por intento y pocos reintentos, solo ante timeout o falla del servicio, nunca ante un rechazo |
| Servicio caído | después de los reintentos, `503 AUTH_SERVICE_UNAVAILABLE`. Las sesiones abiertas siguen (R3) |
| Respuesta duplicada del simulador | se descarta: un login repetido devuelve otro token válido, sin efectos |
| Token vencido, mal firmado o revocado | `401` con un código distinto para cada caso |
| Logout repetido | idempotente: el token ya revocado no da error |
| Rol insuficiente | `403` |

**Sugerencia:** decidir en el ADR si además va un *circuit breaker* (`patterns.md`). Corta las llamadas mientras el servicio está caído y responde rápido. La letra no lo pide explícitamente, y los reintentos con timeout ya cubren el criterio.

### 8. El simulador (R8)

AGENTS.md pide que muestre éxito, rechazo, demora, caída y respuesta duplicada.

**Sugerencia:**
- un **proceso aparte**, con su propio puerto: así la caída se muestra de verdad, apagándolo, y la integración usa HTTP como con un servicio real;
- el comportamiento se elige por configuración del simulador, para poder mostrarlo en la demo desde Bruno;
- en los tests unitarios se usa un adaptador en memoria (AGENTS.md).

Si el simulador es un proceso aparte, es una pieza nueva de la arquitectura y va en el ADR. Encaja con PM2, que el criterio ya menciona.

### 9. Rutas sin token de usuario

Varias rutas no llevan token de usuario:
- health, registro e ingreso;
- más adelante, las notificaciones de la CNA (F2, F3) y de la pasarela de pagos (F15).

**Sugerencia:** el middleware se aplica por ruta y no a toda la app. Si las consultas de F12 y F19 son públicas, se decide en ADR-0004.

### 10. Pruebas y demo (R8)

**Sugerencia:**
- **tests unitarios** de cada caso de la tabla del punto 7;
- **tests de integración contra Postgres** para la tabla de revocados y la unicidad del email;
- **un test que demuestre la táctica de R3:** con el servicio caído, un token emitido antes sigue funcionando y un login nuevo responde `503` después de los reintentos;
- **en Bruno:** registro, ingreso, una ruta protegida, logout y la misma ruta rechazada.

### 11. Dependencia nueva

Verificar un JWT necesita una librería. Hay dos opciones:
- `jose`, que no tiene dependencias propias y soporta claves asimétricas;
- `jsonwebtoken`, que es la más usada.

**Sugerencia:** `jose`. Según "Lo que no queremos" del criterio, la elige el equipo.

### Para `propose-decision` (ADR-0003)

De esta revisión salen las decisiones de arquitectura que no están cerradas:
- si el ingreso pasa por el backend o el cliente va directo al servicio. Recomiendo que pase por el backend: es una sola API y la colección de Bruno queda simple;
- el simulador como proceso aparte o dentro del backend;
- de dónde sale la clave pública;
- reintentos con timeout, con o sin circuit breaker.

Tu idea es una de las opciones.

## Acuerdo

Lo que se implementa, después de revisar la idea entre los dos. Si incluye una decisión de arquitectura, va el ADR.

Federico aprobó la revisión y la opción A de `propose-decision`, registrada en [ADR-0003](../adr/0003-auth-service-jwt-verified-locally.md) (aceptado). Se implementa:

- **Ingreso y registro a través del backend.** El backend pasa los datos al servicio de autenticación, no guarda contraseñas y las oculta en los logs. La identificación única es el email, y `sub` vincula el token con el usuario de `users`.
- **JWT firmado por el servicio y verificado localmente,** con `jose`:
  - la clave pública se lee de `.env`, en base64;
  - el algoritmo es fijo, y se verifican la firma, `exp`, `iss` y `aud`;
  - el par de claves se genera con un script y no se commitea.
- **En cada request, una consulta a la base:** si el token está revocado y los roles del usuario.
- **Logout:** guarda el `jti` en la tabla de revocados de `users`. El vencimiento es corto y configurable, y las filas vencidas se borran.
- **Middleware en `src/platform/`,** contra una interfaz que implementa `users`. Se aplica por ruta.
- **Componente en `src/platform/` para servicios externos:** timeout, reintentos y circuit breaker propio, con log de servicio, duración y resultado.
- **Simulador como proceso aparte** (`npm run auth-simulator`), con éxito, rechazo, demora, caída y respuesta duplicada.
- **Pruebas:**
  - los casos de la tabla del punto 7;
  - integración contra Postgres para la tabla de revocados y la unicidad del email;
  - un test que demuestra que, con el servicio caído, un token emitido antes sigue funcionando y un ingreso nuevo falla rápido;
  - en Bruno: registro, ingreso, una ruta protegida, logout y la misma ruta rechazada.
