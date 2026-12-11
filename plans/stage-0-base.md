# Plan de la etapa 0: Base del proyecto

## Objetivo

Un esqueleto que compila, corre tests y lint, con la colección de Bruno vacía y los logs funcionando.

## Requisitos

Esta etapa no cubre requisitos de la letra. Prepara la base sobre la que se construyen todos los demás.

## Criterio del equipo

De `criteria.md`:

- **Estilo:** monolito modular, en un mismo repo, con event-driven solo para la evaluación con IA. Eventos encolados de forma persistente: Postgres como cola, con la opción de pasar a Redis con Bull. PM2 para varios procesos.
- **Base de datos:** una sola base desde el principio, Postgres, con Sequelize. Hay que garantizar la correctitud de los datos y que no haya cosas repetidas.
- **Framework HTTP:** Express.
- **Lo que no queremos:** ninguna tecnología sin consultarla antes con el equipo. Arquitectura mínima, que se arma agregando piezas.
- **Riesgos:** que fallen los servicios externos (IA, CNA, pasarela de pagos).

## Decisiones de arquitectura

- [x] Estilo arquitectónico y estructura de módulos (monolito modular) → ADR-0001
- [x] Base de datos (Postgres) → ADR-0002

El event-driven, la cola persistente y PM2 se deciden en la etapa 4 (F6, R1, R2, R3), donde aparecen las tiradas y la evaluación con IA. El ADR-0001 solo define los módulos y sus límites, de forma que se puedan comunicar por eventos más adelante.

Decisiones de herramientas, que van a "Cómo trabajamos" de `AGENTS.md` y no llevan ADR. Cada una se consulta con el equipo antes de agregarla:

- [x] Framework HTTP: Express (elegido por el equipo).
- [x] Acceso a la base de datos: Sequelize (elegido por el equipo).
- [x] Cómo se manejan las migraciones con Sequelize.
- [x] Runner de tests.
- [x] Lint según la guía de npm, con regla contra promesas sin manejar.
- [x] Librería de logs en JSON.
- [x] Cómo se levanta Postgres en desarrollo (por ejemplo, Docker Compose).
- [x] Si se usa `jscpd` para `dry-refactoring` (pendiente en `TODO.md`).

## Tareas

- [x] Proponer y registrar el estilo arquitectónico y la estructura de módulos (ADR-0001) — Responsable: Federico — Feature: `features/stage-0-architecture-style.md`
- [x] Proponer y registrar la base de datos (ADR-0002) — Responsable: Federico — Feature: `features/stage-0-database.md`
- [x] Acordar las herramientas (Express, Sequelize y sus migraciones, tests, lint, logs, Postgres local, jscpd) y anotarlas en `AGENTS.md` — Responsable: Federico — Feature: `features/stage-0-dev-tooling.md`
- [x] Inicializar el proyecto Node.js con TypeScript, los scripts `build`, `test`, `lint` y `start` y la carpeta `src/platform/` según ADR-0001 (los módulos se crean en la etapa que los usa) — Responsable: Federico — Feature: `features/stage-0-project-setup.md`
- [x] Configurar el lint con la guía de npm, la regla de promesas y la regla de límites entre módulos (ADR-0001) — Responsable: Federico — Feature: `features/stage-0-project-setup.md`
- [x] Levantar el servidor Express, separando la construcción de la app del arranque — Responsable: Federico — Feature: `features/stage-0-http-server.md`
- [x] Logger JSON con los campos acordados en `AGENTS.md`, con tests — Responsable: Federico — Feature: `features/stage-0-http-server.md`
- [x] Conectar con Postgres mediante Sequelize y dejar listo el mecanismo de migraciones, con un test de conexión — Responsable: Federico — Feature: `features/stage-0-database.md`
- [x] Crear la colección de Bruno en `bruno/` con el entorno local — Responsable: Federico — Feature: `features/stage-0-http-server.md`

## Terminada cuando

- [x] `npm run build`, `npm test` y `npm run lint` pasan sin errores.
- [x] `npm start` levanta el servidor conectado a Postgres.
- [x] Los logs salen en JSON con los campos acordados.
- [x] La colección de Bruno existe con su entorno local.
- [x] Los ADR-0001 y 0002 están aceptados.
- [x] Un integrante la revisó y la puede explicar.

## Notas de cierre

### Qué cambió respecto al plan

- Las tareas del servidor, el logger y la colección de Bruno se hicieron en un solo feature, `features/stage-0-http-server.md`, y la de la conexión con Postgres reusó el acuerdo de `features/stage-0-database.md`.
- Se sumaron piezas que el plan no tenía:
  - el `requestId` en los logs y en el header `X-Request-Id`;
  - el formato único de errores de la API, como convención en `AGENTS.md`;
  - el criterio "Debe ser una API REST" en `criteria.md`;
  - el CLI de Bruno para correr la colección (`npm run api-test`);
  - el override de `uuid` para Sequelize, para que `npm audit --omit=dev` dé 0;
  - permitir arrow functions, con funciones con nombre cuando se declaran con `function`.
- Se fijó Node 22, y los tests de integración se niegan a correr contra una base que no termine en `_test`.

### Qué quedó pendiente

Está en `TODO.md`:

- decidir si se agrega CI;
- definir la transacción de la primera migración y agregar `db:seed` con los datos de la demo;
- pasar el `requestId` a los logs de los módulos.

Las métricas de R7 quedan para la etapa 9.

### Qué aprendimos

aprendimos sobre varias tecnologias: logs estructurados con pino, mensajes de error estructurados, el plan a hacer la cola de mensajes con una tabla en postgres en vez de usar rabbitmq o bullmq, y varias mas. que se puede testear todo, incluyendo el linter, las dependencias, los endpoints con bruno-cli.
