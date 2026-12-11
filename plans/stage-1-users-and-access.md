# Plan de la etapa 1: Usuarios y acceso

## Objetivo

Registrar usuarios e ingresar con el simulador de autenticación, con acceso por rol.

## Requisitos

- [x] F1 - Registro e ingreso
- R6 (parte): acceso por rol y registro de quién hace cada operación.
- R3 (parte): el servicio de autenticación caído o lento.

## Criterio del equipo

De `criteria.md`:

- **Seguridad:** el login no se pierde si se cae el servicio de autenticación. Una persona puede tener varios roles. Los roles los asigna un Administrador, y el primer usuario registrado es Administrador por defecto. Un registro, a modo de logs, de todas las operaciones.
- **Servicios externos:** cierta cantidad de reintentos con timeouts.
- **Qué tiene que salir bien:** registro y login de todos los roles. Que el sistema no dependa de servicios externos.
- **API:** REST.

## Decisiones de arquitectura

- [x] Integración con el servicio de autenticación: cómo se ingresa, cómo se valida el token en cada request y qué pasa si el servicio cae o tarda (F1, R3, R6) → ADR-0003
- [x] Modelo de usuarios y roles, y registro de operaciones (F1, F2, F3, R6) → ADR-0004

## Tareas

- [x] Proponer y registrar la integración con autenticación (ADR-0003) — Responsable: Federico — Feature: `features/stage-1-authentication.md`
- [x] Proponer y registrar el modelo de usuarios, roles y registro de operaciones (ADR-0004) — Responsable: Federico — Feature: `features/stage-1-users-and-roles.md`
- [x] Simulador de autenticación que muestre éxito, rechazo, demora, caída y respuesta duplicada — Responsable: Federico — Feature: `features/stage-1-auth-simulator.md`
- [x] Registro de usuarios sin identificaciones duplicadas, con el primer usuario como Administrador (F1) — Responsable: Federico — Feature: `features/stage-1-users-and-roles.md`
- [x] Ingreso, validación del token en cada request y logout, con reintentos y timeouts (F1, R3) — Responsable: Federico — Feature: `features/stage-1-authentication.md`
- [x] Acceso por rol y asignación de los roles Organizador, Moderador y Administrador por un Administrador (F1, R6) — Responsable: Federico — Feature: `features/stage-1-users-and-roles.md`
- [x] Registro de operaciones append-only, con la primera tabla de historia y su trigger (R6, ADR-0002) — Responsable: Federico — Feature: `features/stage-1-users-and-roles.md`
- [x] Datos de la demo de la etapa (seeders y `db:seed`) y orden (`seq`) de la colección de Bruno para correrla de punta a punta. Incluye el Administrador de demo que usa `bruno/roles/`, con el email y la contraseña de `bruno/environments/local.bru`: hasta entonces, `npm run api-test` no pasa de punta a punta. Cada tarea con endpoints suma sus requests en el mismo commit — Responsable: Federico — Feature: `features/stage-1-demo-data.md`

## Terminada cuando

- [x] Todos los requisitos de la etapa cumplen la definición de terminado de AGENTS.md.
- [x] La demo de la etapa corre de punta a punta en Bruno.
- [x] Un integrante la revisó y la puede explicar.

## Notas de cierre

### Qué cambió respecto al plan

- Además de la revisión de Federico en cada tarea, Guillermo revisó la etapa completa antes del cierre.
- La tarea 8 tuvo su propia feature, `features/stage-1-demo-data.md`, en lugar de usar la de usuarios y roles.
- Se sumaron piezas que el plan no tenía:
  - el simulador de autenticación como proceso aparte, con endpoints de control para cambiar el modo durante la demo;
  - el circuit breaker propio, junto con los reintentos y el timeout, en `src/platform/`, para reusarlo con la CNA, la IA y los pagos;
  - el middleware de acceso por rol en `src/platform/http/`, que los otros módulos usan desde la interfaz pública de `users`;
  - el acceso a datos con SQL parametrizado y sin modelos, como convención en `AGENTS.md`;
  - `createIsolatedSchema`, para los tests de integración que necesitan una tabla vacía;
  - `jose` como dependencia, y la configuración de Jest para transformar sus módulos ES;
  - `409 LAST_ADMIN` al quitar el último Administrador, y `404 USER_NOT_FOUND` también para un id que no es UUID, confirmados en el Acuerdo de la feature de usuarios y roles;
  - el seeder registra la cuenta de demo por la API del simulador, así que `npm run db:seed` necesita el simulador levantado.

### Qué quedó pendiente

Está en `TODO.md`:

- mover `queryRows` a `src/platform/database/` con el segundo repositorio;
- aclarar en el documento de arquitectura que `operations` se accede con SQL y sin modelo;
- decidir si los hechos del negocio también dejan un log `info`;
- pasar el `requestId` a los logs de los módulos;
- decidir si se agrega CI;
- mover el helper del simulador de los tests a una carpeta compartida, si otro test de integración lo necesita;
- en el guion del video, aclarar que la regla del primer Administrador la demuestra un test;
- preguntar en el foro por la numeración de los funcionales.

### Qué aprendimos

aprendimos sobre verificar un JWT dado por un servicio externo, localmente. realizar un circuit breaker "a mano" no es complicado. poder simular un servicio externo y cambiar su comportamiento a traves de endpoints. los advisory locks en postgres para asegurar que no hayan race-conditions en operaciones criticas como la creacion de usuarios, y quitar el rol de admin a administradores. la estructura de seeders.
