# Feature: Usuarios, roles y registro de operaciones

- **Etapa:** 1
- **Responsable:** Federico
- **Requisitos:** F1, F2, F3 y R6 (parte: acceso por rol y registro de quién hace cada operación). Cubre las tareas 2 (ADR-0004), 4 (registro), 6 (acceso por rol y asignación de roles), 7 (registro de operaciones) y 8 (datos de la demo) de `plan.md`.

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   Resuelve el registro e ingreso y los datos que se tienen que mandar para ellos.
2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   Se pide email y contrasena (y confirmar contrasena si es registro), los roles se guardan en la base de datos y se consultan en cada request, un administrador puede agregar y quitar roles, el registro de operaciones no estoy seguro, consulta con la letra para esto y digame.
3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Un administrador no puede gestionar sus propios roles para que no salga mal eso. No se si algo mas.
4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Se prueba con pruebas unitarias y de integracion con bruno (con un simulador de autenticador).
5. **¿Qué dudas o alternativas consideraron?**

## Revisión del agente

Qué falta o choca con `requirements.md`, `criteria.md` o los ADRs, y qué cambios sugiere, cada uno con su motivo.

Revisada con el `requirements-analyst` contra `requirements.md`, `criteria.md` y los ADRs 0001 a 0003.

### 1. Qué dice la letra del registro de operaciones (R6)

La letra dice solo esto: "Acceso por roles. Se registran las operaciones relevantes: quién registró, moderó, impugnó o modificó cada cosa." No enumera las operaciones ni define los campos. Llevando esos cuatro verbos a las funcionalidades:

| Verbo | Operaciones | Quién |
|---|---|---|
| registró | usuario (F1), solicitud de habilitación (F2), batalla (F4), tirada (F6), compra (F14) | el usuario que hace el pedido |
| moderó | tirada clasificada o rechazada (F17), impugnación resuelta (F18) | Moderador |
| impugnó | evento impugnado (F18) | participante |
| modificó | roles (F1), estado de una batalla (F5), umbral de confianza (F7), reglas (F8), Skills (F13), uso de una Skill (F16) | Administrador, Organizador o Farmeador |
| modificó (externo) | habilitación aprobada, observada, rechazada, suspendida o revocada (F2, F3), pago confirmado (F15) | la CNA o la pasarela, sin usuario |

Tu criterio dice "todas las operaciones", que va más allá de las "relevantes" de la letra.

**Sugerencias:**
- **Qué se registra:** toda operación que **cambia algo** y se completa bien, hecha por un usuario o por un servicio externo. Las consultas no se registran, y los pedidos rechazados tampoco: esos van a los logs de Pino (R7), que son otra cosa (no son durables ni están protegidos).
- **Qué guarda cada entrada:**
  - el momento;
  - quién: el id del usuario, o el servicio externo (`cna`, `payments`) cuando no hay usuario;
  - la acción, como un texto fijo, por ejemplo `ROLE_ASSIGNED`;
  - el tipo y el id de la cosa afectada;
  - el `requestId`, para cruzarla con los logs.
- **Cómo se guarda:** es una tabla de historia (ADR-0002), con su trigger que rechaza `UPDATE`, `DELETE` y `TRUNCATE`. Se escribe **en la misma transacción** que la operación (regla 6 del ADR-0001), para que no haya operación sin registro ni registro sin operación.
- **Relación con R5:** R5 es la trazabilidad del puntaje y vive en las tablas de `scoring`. Que una intervención del Moderador aparezca también en el registro no es duplicación: son dos preguntas distintas, "por qué cambió el puntaje" y "quién hizo qué".

### 2. Dónde vive el registro de operaciones

Es una decisión de arquitectura: el ADR-0001 la dejó para esta etapa. Todos los módulos van a escribir en él, y cada tabla tiene un único dueño (regla 3 del ADR-0001). Opciones para `propose-decision`:
- **en `users`:** los demás módulos escriben por su `index.ts`, así que todos pasan a depender de `users`;
- **en `src/platform/`:** registrar una entrada es técnico, sin reglas de negocio, y cada módulo lo llama dentro de su transacción. `platform/` ya es dueño de la conexión a la base;
- **sin tabla central:** cada tabla de dominio guarda quién hizo cada cambio. No hay una sola tabla para consultar, y el criterio pide un registro.

### 3. Qué datos pide el registro

Email, contraseña y confirmación, como dijiste.

**Sugerencias:**
- el backend verifica que la contraseña y la confirmación coincidan (`400`), y solo manda email y contraseña al servicio;
- el email se guarda en minúsculas, para que `Ana@x.com` y `ana@x.com` no sean dos usuarios;
- los datos del Farmeador (NNF, especialidades) no van acá: llegan con la habilitación (F2), en la etapa 2.

### 4. Cómo se guardan los roles

**Sugerencias:**
- una tabla de roles por usuario, con una restricción única (usuario, rol). Así asignar dos veces el mismo rol no lo duplica (R4);
- "Usuario" no es una fila: todo usuario registrado lo es;
- **el Farmeador** es una decisión para el ADR. Puede ser:
  - una fila de rol que solo escribe `farmers` (etapa 2), por la interfaz pública de `users` y en la misma transacción que la habilitación. Así la consulta única por pedido de ADR-0003 sigue alcanzando, y F3 rige desde ese momento;
  - o algo que se calcula desde el estado de la habilitación. Así la consulta de cada pedido cruza módulos.

  En los dos casos, el Administrador no puede asignar ni quitar Farmeador.

### 5. El primer Administrador y el último

- **Dos registros a la vez con la base vacía** pueden terminar con dos Administradores, o con ninguno. **Sugerencia:** la base decide quién es el primero (ADR-0002), por ejemplo con un bloqueo dentro de la transacción del registro, y lo demuestra un test de concurrencia.
- **Tu regla de que un Administrador no gestiona sus propios roles** evita que alguien se quite el rol a sí mismo. Pero si dos Administradores se quitan el rol uno al otro al mismo tiempo, el sistema queda sin ninguno. **Sugerencia:** quitar el rol de Administrador falla si deja al sistema sin Administradores, y se verifica con un bloqueo en la base.

### 6. Qué puede salir mal, además de lo que anotaste

| Caso | Respuesta sugerida |
|---|---|
| Email ya registrado | `409 EMAIL_ALREADY_REGISTERED` |
| La contraseña y la confirmación no coinciden, o falta un dato | `400` |
| Servicio de autenticación caído durante el registro | `503`. Reintentar el registro completa lo que faltó (ADR-0003) |
| Asignar un rol que ya tiene, o quitar uno que no tiene | idempotente: `204`, sin registrar otra operación |
| Rol inexistente, o asignar o quitar Farmeador | `400` |
| Usuario inexistente | `404` |
| No es Administrador, o quiere cambiar sus propios roles | `403` |

### 7. Endpoints

Es un contrato de API, así que va en el ADR. **Sugerencia, en estilo REST:**
- `POST /users` para registrarse;
- `GET /users/me` para ver el usuario actual y sus roles. Sirve para la demo, y es el comienzo de los "perfiles" que menciona la tabla de roles;
- `PUT /users/{id}/roles/{role}` y `DELETE /users/{id}/roles/{role}`. `PUT` y `DELETE` ya son idempotentes por definición (R4).

El ingreso y el logout son de `features/stage-1-authentication.md`.

### 8. ¿Las consultas piden login? (F12, F19)

La letra describe al Usuario como alguien que "consulta batallas, perfiles y rankings", y ADR-0003 deja como rutas sin login solo health, registro, ingreso y las notificaciones externas.

**Sugerencia:** que todas las consultas pidan login. Es lo más simple y lo más coherente con ADR-0003. Si se prefieren consultas públicas, se decide acá.

### 9. Pruebas y demo

**Sugerencias:**
- **tests unitarios** de cada caso de la tabla del punto 6;
- **tests de integración contra Postgres:**
  - el email único;
  - el trigger que rechaza modificar el registro de operaciones;
  - la concurrencia del primer y del último Administrador;
- **en Bruno, en orden:**
  1. registrar el primer usuario, que queda Administrador;
  2. registrar un segundo usuario;
  3. el segundo ingresa e intenta una acción de Administrador: `403`;
  4. el Administrador le asigna Organizador;
  5. el Administrador intenta cambiar sus propios roles: `403`;
  6. registrar un email repetido: `409`.

### Para `propose-decision` (ADR-0004)

- dónde vive el registro de operaciones y qué registra (puntos 1 y 2);
- el Farmeador, como fila de rol escrita por `farmers` o calculado desde la habilitación (punto 4);
- los endpoints (punto 7);
- si las consultas piden login (punto 8).

## Acuerdo

Lo que se implementa, después de revisar la idea entre los dos. Si incluye una decisión de arquitectura, va el ADR.

Federico aprobó la revisión y la propuesta de `propose-decision`, registrada en [ADR-0004](../adr/0004-users-roles-and-global-operations-log.md). Se implementa:

- **Roles en `users`:**
  - una tabla de roles por usuario, con unicidad (usuario, rol);
  - el Administrador gestiona Organizador, Moderador y Administrador, y no puede cambiar sus propios roles;
  - el primer usuario es Administrador, y el sistema no puede quedar sin ninguno, con un advisory lock de Postgres y tests de concurrencia.
- **Farmeador:** es una fila de rol que solo escribe `farmers`, a partir de la etapa 2.
- **Registro:**
  - pide email, contraseña y confirmación;
  - el email se guarda en minúsculas y es único;
  - se guarda el `sub` que devuelve el servicio;
  - si el registro queda a medias, reintentarlo con la misma contraseña lo completa.
- **Registro de operaciones:**
  - la tabla `operations` es de `platform/`, append-only con trigger, y se escribe en la misma transacción que la operación;
  - registra solo las operaciones que cambian algo, de usuarios o de servicios externos.
- **Endpoints:** `POST /users`, `GET /users/me`, y `PUT` y `DELETE /users/{id}/roles/{role}`, idempotentes.
- **Errores de la gestión de roles** (confirmados por Federico al implementar la tarea 6):
  - `409 LAST_ADMIN` cuando quitar el rol de Administrador dejaría al sistema sin ninguno;
  - `404 USER_NOT_FOUND` también cuando el id de la URL no es un UUID, igual que si el usuario no existiera.
- **Acceso:** cada ruta declara los roles permitidos en el middleware, y todas las consultas piden login.
- **Pruebas y demo:** los casos de los puntos 6 y 9 de la revisión.
