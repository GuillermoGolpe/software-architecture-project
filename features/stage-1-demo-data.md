# Feature: Datos de la demo de la etapa 1

- **Etapa:** 1
- **Responsable:** Federico
- **Requisitos:** F1 y R6 (datos para mostrar el registro, el ingreso y la gestión de roles). Cubre la tarea 8 de `plan.md`: seeders, `db:seed`, el Administrador de demo que usa `bruno/roles/` y el orden (`seq`) de la colección de Bruno.

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   Poder correr repetidas veces los tests end to end y que el funcionamiento sea el mismo
2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   Con un seeder de la base.

   (Sobre cómo llega la cuenta al simulador:) No lo tengo pensado.
3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Que se borre el administrador del seed antes de que se corran los tests o durante.
4. **¿Cómo se prueba y cómo se muestra en la demo?**

   No lo sé.
5. **¿Qué dudas o alternativas consideraron?**

   No lo sé.

## Revisión del agente

Qué falta o choca con `requirements.md`, `criteria.md` o los ADRs, y qué cambios sugiere, cada uno con su motivo.

Con el informe de `requirements-analyst`. `criteria.md` no dice nada sobre los datos de la demo.

1. **La cuenta del simulador (respuesta 2).** El Administrador de demo tiene que existir en nuestra base (`users`, con su `auth_subject` y el rol) y en el simulador, que tiene la contraseña y emite el token. El simulador genera el `sub` al azar y es otro proceso: el seeder no puede importar su código (ADR-0003) ni saber el `sub` de antemano. Hay que elegir cómo se crea la cuenta:
   - **A.** El seeder registra la cuenta por la API del simulador (`POST /accounts`), usa el `sub` que devuelve y crea el usuario con el rol en la base. Se puede repetir, el `sub` tiene un solo origen y sirve para las cuentas de demo de las etapas que vienen. A cambio, el simulador tiene que estar levantado al correr `db:seed`.
   - **B.** Un script registra al Administrador por nuestra API (`POST /users`), aprovechando que el primer usuario es Administrador. Solo funciona con la base vacía: la segunda vez el usuario ya no es Administrador.
   - **C.** El simulador arranca con una cuenta de demo de `sub` fijo y el seeder inserta ese mismo `sub`. No hace llamadas de red, pero el `sub` queda duplicado en dos lugares y el simulador hace algo que un servicio real no hace.

   Recomendación: A, porque es la única que se puede repetir sobre una base con datos sin duplicar el `sub` (respuesta 1).
2. **Correr el seed dos veces (respuesta 1, R4).** No puede duplicar usuarios, roles ni cuentas, ni fallar: inserciones con `ON CONFLICT` en la base, y en el simulador el registro repetido con la misma contraseña ya devuelve el mismo `sub`.
3. **Que se borre el Administrador (respuesta 3).** Ya está cubierto por ADR-0004: no hay endpoint para borrar usuarios, el Administrador no cambia sus propios roles y no se puede quitar el último. `bruno/roles/` lo verifica. Si igual pasara, volver a correr `db:seed` le devuelve el rol.
4. **`operations`.** El seed no es una operación de un usuario ni de un servicio externo, así que no deja entradas, igual que los cambios que hace el sistema (ADR-0004). Tampoco hace falta `db:seed:undo`: `operations` no admite borrados, y para empezar de cero se recrea la base.
5. **Cómo se prueba (respuesta 4).** Un test de integración que corre el seed dos veces contra el simulador real (como `running-simulator.ts`) y verifica que queda un solo Administrador de demo con el mismo `sub`. En la demo: `npm run db:migrate`, `npm run auth-simulator`, `npm run db:seed`, `npm start` y `npm run api-test` dos veces seguidas, las dos en verde.
6. **Orden de Bruno.** Ya funciona: `platform` (1), `simulators/auth` (2, termina volviendo a modo `success`), `users` (3) y `roles` (4). No hace falta cambiarlo.
7. **Etapas que vienen (regla 4).** El seed tiene que poder crecer a Farmeadores habilitados (etapa 2; el rol Farmeador lo escribe solo `farmers`), batallas con fechas relativas a "ahora" (etapa 3), reglas de puntuación y Skills (etapa 7). Por ahora carga solo al Administrador: Organizador y Moderador no tienen funciones en esta etapa.
8. **Contraseña en `local.bru`.** `demo-admin-password` es solo de la demo local; se confirma que cuenta como valor no sensible.

## Acuerdo

Lo que se implementa, después de revisar la idea entre los dos. Si incluye una decisión de arquitectura, va el ADR.

Federico eligió la opción A y confirmó que la contraseña de demo de `local.bru` es un valor no sensible. Es una decisión de herramientas: va en "Cómo trabajamos" de `AGENTS.md`, sin ADR. Se implementa:

- **Seeder del Administrador de demo** (`src/platform/database/seeders/`, con el módulo dueño en el nombre):
  - registra la cuenta `admin@auramax.demo` en el simulador con `POST /accounts` y usa el `sub` que devuelve;
  - crea el usuario en `users` y le da el rol de Administrador, en una transacción, con `ON CONFLICT`: si ya existe, actualiza su `sub` y le devuelve el rol;
  - es una herramienta de desarrollo, no el backend: llama una vez al simulador, con timeout y sin reintentos, y si no responde falla con un mensaje que pide levantarlo;
  - no deja entradas en `operations` y no tiene `db:seed:undo`: para empezar de cero se recrea la base.
- **Script** `npm run db:seed`, que necesita el simulador levantado.
- **Pruebas y demo:** un test de integración que corre el seed dos veces contra el simulador real, en un schema propio, y la colección completa corrida dos veces seguidas.
