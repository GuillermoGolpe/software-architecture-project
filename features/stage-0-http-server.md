# Feature: Servidor HTTP, logs y colección de Bruno

- **Etapa:** 0
- **Responsable:** Federico
- **Requisitos:** ninguno propio de la etapa 0. Cubre las tareas 6 (servidor Express), 7 (logger JSON) y 9 (colección de Bruno) de `plan.md`. Sostienen R7 (logs) y la demo de la letra, según ADR-0001 y "Cómo trabajamos" de `AGENTS.md`.

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   resuelve que haya una api http expuesta. el logger le da observabilidad y trazabilidad a la aplicacion, y bruno da un lugar centralizado para probar los endpoints.
2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   Como es un setup, pondria solo un endpoint de testeo, si opinas distinto, proponga. La coleccion de bruno tambien, despues se le va agregando mientras se hagan endpoints.
3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Casi nada
4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Manualmente con bruno, se puede automatizar?
5. **¿Qué dudas o alternativas consideraron?**

## Revisión del agente

Qué falta o choca con `requirements.md`, `criteria.md` o los ADRs, y qué cambios sugiere, cada uno con su motivo.

La revisión se hizo contra `requirements.md` (con el subagente `requirements-analyst`), `criteria.md`, ADR-0001, ADR-0002 y "Cómo trabajamos" de `AGENTS.md`. Ninguna tarea tiene un requisito propio de la etapa 0, pero la app, el manejo de errores y el logger los van a usar todos los módulos: R1, R3, R4, R6, R7 y R8, y los webhooks de F2, F3 y F15.

### 1. Un solo endpoint de prueba: de acuerdo, como `GET /health`

Un endpoint alcanza para probar la app, el logger y Bruno de punta a punta.

**Sugerencia:** que sea un health check (`GET /health`, que responde `200` con `{ "status": "ok" }`).

- **Motivo:** el criterio elige PM2 por la tolerancia a fallos y el MTTR, y R7 pide observabilidad. Un health check sirve para eso más adelante; un endpoint de prueba suelto quedaría como código muerto.
- Solo dice si el proceso responde. No consulta Postgres, que llega en la tarea 8, ni los servicios externos: si cae la IA, el proceso sigue sano (R3).

### 2. Separar la app del arranque, respetando ADR-0001

- `src/platform/http/app.ts` arma la app de Express: el log de cada request, el parseo de JSON, las rutas que recibe y el middleware de errores. No escucha ningún puerto.
- `src/index.ts` es el arranque: lee la configuración, crea el logger, arma la app con las rutas y llama a `listen`.
- **Motivo:** ADR-0001 prohíbe que `platform/` dependa de los módulos. Las rutas de cada módulo se montan en el arranque, fuera de `platform/` (F1, R6). Los tests usan la app con `supertest` sin abrir un puerto (R8).
- Al recibir `SIGTERM` o `SIGINT`, que son las señales que manda PM2, el servidor deja de aceptar pedidos, termina los que están en curso y sale.

### 3. Errores: un solo formato, decidido ahora

"Casi nada" vale para el endpoint de hoy. Pero el middleware de errores va a recibir los errores de todas las etapas: validaciones (F4 a F6), estados inválidos (F17, F18), duplicados de la base (R4, ADR-0002) y caídas de servicios externos (R3).

**Lo que hay que cubrir ahora:**

- una ruta que no existe responde `404`;
- un JSON mal formado responde `400`;
- un error inesperado responde `500` sin mostrar el stack ni datos internos, y se registra en el log con nivel `error`;
- si falta una variable de entorno, el proceso no arranca (ya lo hace `config.ts`).

**El formato del cuerpo de error es un contrato de la API** y lo van a usar todos los módulos, así que es una decisión de diseño. Va con `propose-decision`. Las opciones son un JSON propio (por ejemplo `{ "error": { "code", "message" } }`) o el estándar RFC 9457 (`application/problem+json`).

### 4. Logger: Pino en `platform/`, que se pueda usar fuera de Express

- `src/platform/logger.ts` crea el logger con los nombres de campo de `AGENTS.md`, el nivel como texto, `error` como campo del error y `redact` para el header `authorization`, las cookies y los campos de contraseñas y tokens.
- El worker de la etapa 4 no es HTTP y usa el mismo logger.
- El nivel sale de una variable `LOG_LEVEL`, para silenciar el log en los tests.
- El middleware de request registra el método, la ruta, el status y `durationMs`, que permite medir R1. Usa `info` si la respuesta está bien, `warn` si es un 4xx y `error` si es un 5xx.

**Para decidir: un `requestId` por request.** Es un id que se genera para cada pedido (con `crypto.randomUUID`, sin dependencias), se agrega a todos sus logs y se devuelve en el header `X-Request-Id`. Sirve para seguir un pedido de punta a punta y, en la etapa 4, hasta el worker (R7). No está entre los campos de `AGENTS.md`, así que sumarlo es un cambio en "Logs".

### 5. Bruno: la colección mínima, y sí, se puede automatizar

- `bruno/bruno.json`, `bruno/environments/local.bru` con `baseUrl` y `bruno/platform/health.bru`, con un assert sobre el status y el cuerpo. `AGENTS.md` pide una carpeta por funcionalidad (`F06-...`); el health check no tiene un F, así que propongo `platform/`, como la carpeta de `src/`.

**Automatizarla:** Bruno tiene un CLI (`@usebruno/cli`, el comando `bru run`) que corre la colección y falla si un assert no se cumple. Es una dependencia nueva, así que se consulta.

- **Opción A, sin CLI:** el mismo comportamiento ya se prueba con `supertest` en Jest. Bruno queda para probar a mano y grabar la demo.
- **Opción B, con el CLI** como dependencia de desarrollo y un script `npm run api-test`, que corre la colección contra el servidor levantado.

**Sugerencia: la opción B.** La colección se sigue abriendo y usando a mano en Bruno de escritorio: el CLI y la app leen los mismos archivos `.bru` y el mismo entorno. `AGENTS.md` pide que la colección "sirva también como prueba". Sin correrla, un endpoint puede cambiar sin que nadie actualice su request, y lo notamos recién al grabar la demo. No entra en `npm test`, porque necesita el servidor levantado.

### 6. Criterio de observabilidad sin completar

La sección "Seguridad y observabilidad (R6, R7)" de `criteria.md` está vacía. Sobre esta tarea pesan dos preguntas: qué se registra (el `requestId` del punto 4) y si el health check entra ahora. Si tenés un criterio, lo transcribo con tus palabras.

## Acuerdo

Lo que se implementa, después de revisar la idea entre los dos. Si incluye una decisión de arquitectura, va el ADR.

Federico aprobó los puntos 1 a 4 de la revisión, el `requestId` y la opción B de Bruno, con uso manual desde Bruno de escritorio. Para el formato de errores eligió la opción A (JSON propio) y la dejó como convención en "Cómo trabajamos" de `AGENTS.md`, sin ADR. Las métricas de R7 quedan para la etapa 9.

- **Endpoint:** `GET /health` responde `200` con `{ "status": "ok" }`, sin consultar la base ni servicios externos.
- **App y arranque:** `src/platform/http/app.ts` arma la app sin escuchar un puerto; `src/index.ts` lee la configuración, crea el logger, monta las rutas y escucha. Con `SIGTERM` o `SIGINT` cierra el servidor después de terminar los pedidos en curso.
- **Errores:** `{ "error": { "code", "message" } }` con el status HTTP que corresponde y sin stack. Ahora: `404 NOT_FOUND`, `400 INVALID_JSON` y `500 INTERNAL_ERROR`. Cada módulo traduce sus errores de dominio en su adaptador HTTP.
- **Logger:** Pino en `src/platform/logger.ts`, con los campos de `AGENTS.md`, el nivel como texto, `error` como campo del error, `redact` y el nivel desde `LOG_LEVEL`. Se puede usar fuera de Express.
- **Log de requests:** un middleware propio registra método, ruta, status, `durationMs` y `requestId`, con `info`, `warn` (4xx) o `error` (5xx).
- **`requestId`:** se genera con `crypto.randomUUID`, va en todos los logs del pedido y en el header `X-Request-Id`. Se suma a los campos de "Logs" de `AGENTS.md`.
- **Bruno:** `bruno/` con `environments/local.bru` y `platform/health.bru`, con asserts. `@usebruno/cli` como dependencia de desarrollo y `npm run api-test` para correr la colección contra el servidor levantado; no entra en `npm test`. La misma colección se usa a mano desde Bruno de escritorio.

## Cambio (revisión de la entrega): el health check mira Postgres

`GET /health` respondía `ok` sin consultar nada, y sin Postgres la API no puede atender. Federico dio su criterio ("el health que mire Postgres", `criteria.md`, "Seguridad y observabilidad"):

- `createApp` recibe `checkReady`, lo que `/health` comprueba además de que el proceso responde. La API le pasa un `SELECT 1`, y los simuladores, `null`. Los servicios externos siguen sin mirarse, así que una IA caída no marca el proceso como enfermo (R3). Redis tampoco, porque el registro de tiradas no lo necesita: el aviso queda en el outbox (ADR-0005).
- Si la comprobación falla o tarda más de 2 s, responde `503 NOT_READY`, y el log del pedido lleva la causa. El tiempo máximo usa `withTimeout`, que pasó de `platform/queue/producer.ts` a `src/platform/timeout.ts` para que la cola y el health check esperen de la misma forma.
- Probado en vivo con Postgres pausado: `503` en 2 s, y `ok` otra vez al volver.
