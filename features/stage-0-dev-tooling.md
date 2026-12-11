# Feature: Herramientas de desarrollo

- **Etapa:** 0
- **Responsable:** Federico
- **Requisitos:** ninguno propio de la etapa 0. Las herramientas sostienen R7 (logs), R8 (pruebas y simulaciones), el estilo de la guía de npm que pide la letra y las reglas de ADR-0001 (lint de límites) y ADR-0002 (migraciones, tests contra Postgres real). Son decisiones de herramientas: van a "Cómo trabajamos" de `AGENTS.md`, sin ADR.

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?
2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   Jest, ESLint, Pino, Docker Compose, sequelize-cli y jscpd

3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.
4. **¿Cómo se prueba y cómo se muestra en la demo?**
5. **¿Qué dudas o alternativas consideraron?**

## Revisión del agente

Qué falta o choca con `requirements.md`, `criteria.md` o los ADRs, y qué cambios sugiere, cada uno con su motivo.

La revisión se hizo contra `requirements.md` y `AGENTS.md` (con el subagente `requirements-analyst`), `criteria.md` y los ADR-0001 y ADR-0002. Las seis herramientas elegidas sirven, pero cada una necesita piezas o configuración que no estaban en la lista. Según el criterio, cada dependencia nueva se consulta.

### 1. ESLint necesita plugins para hacer cumplir lo que piden `AGENTS.md` y el ADR-0001

- **Estilo npm.** No existe una configuración oficial de ESLint para la guía de npm. Las reglas de formato salieron del núcleo de ESLint, así que hace falta `@stylistic/eslint-plugin`. Para TypeScript hace falta `typescript-eslint`.
- **Coma al inicio de la línea.** La guía de npm la pide, y las configuraciones comunes (`standard`, Prettier) hacen lo contrario.
  - **Sugerencia:** configurar las reglas a mano con `@stylistic`, sin Prettier ni `standard`.
- **Promesas sin manejar.** Se controlan con `@typescript-eslint/no-floating-promises`, que necesita lint con información de tipos y es más lento. Lo mismo para "evitá `any`" (`no-explicit-any`).
- **Nombres de archivo en kebab-case.** El núcleo de ESLint no lo verifica.
  - **Sugerencia:** `eslint-plugin-check-file`.
- **Límites entre módulos y dependencias circulares (ADR-0001).** `no-restricted-imports` no alcanza para expresar "prohibido importar los archivos internos de otro módulo, permitido importar los del propio". Opciones:
  - `eslint-plugin-boundaries` para los límites, más `eslint-plugin-import-x` para los ciclos;
  - `dependency-cruiser`, que hace las dos cosas pero corre fuera de ESLint.
  - **Sugerencia:** `dependency-cruiser`. Una sola herramienta cubre límites, ciclos y las reglas de los ADR, como que `platform/` no dependa de los módulos o que Sequelize solo se importe en `adapters/` y `platform/` (ADR-0002, regla 4). Corre dentro de `npm run lint`.
- **Prohibir `sync()` (ADR-0002, regla 5).** Se resuelve con una regla `no-restricted-properties` de ESLint, sin dependencias.

### 2. Sequelize y `sequelize-cli` necesitan acuerdos para TypeScript y para el ADR-0002

- **Migraciones en TypeScript.** `sequelize-cli` corre migraciones en JavaScript.
  - **Sugerencia:** escribirlas en TypeScript, compilarlas con el resto (`npm run build`) y apuntar `.sequelizerc` a `dist/`. No suma dependencias.
- **Migraciones transaccionales.** `sequelize-cli` no envuelve cada migración en una transacción. El ADR-0002 promete que "una migración que falla se revierte completa".
  - **Sugerencia:** convención de que cada migración abre su propia transacción.
- **Credenciales.** La configuración de `sequelize-cli` no puede tener credenciales (no se commitean secretos).
  - **Sugerencia:** configuración en `.js` que lee variables de entorno, más un `.env.example` sin valores reales.
- **Datos precargados para Bruno.** La demo necesita datos cargados de antemano. `sequelize-cli` tiene seeders, y no hay que sumar nada.
- **Versión de Sequelize y driver.**
  - **Sugerencia:** Sequelize v6 (la v7 todavía no es estable), con `pg` como driver.

### 3. Jest necesita soporte para TypeScript, HTTP y una estrategia para Postgres

- **TypeScript.** Hace falta `ts-jest`. Es lo más simple y usa el mismo `tsconfig`.
- **HTTP.** Para testear Express hace falta `supertest`.
- **Unitarios e integración por separado.** Con dos proyectos de Jest, los unitarios son rápidos y no usan base. Los de integración corren contra Postgres de a uno (`--runInBand`), para no pisarse.
- **Conflicto con el ADR-0002.** Limpiar la base entre tests con `TRUNCATE` choca con los triggers append-only, y deshacer cada test con rollback no sirve para los tests de concurrencia, que necesitan varias conexiones.
  - **Sugerencia:** al empezar la corrida, borrar y recrear el schema de la base de test y correr las migraciones. Cada test usa datos propios, con identificadores únicos, sin limpiar entre tests.
- **`npm test` necesita Postgres.** `AGENTS.md` pide correr `npm test` antes de cerrar cada tarea.
  - **Sugerencia:** `npm test` corre los dos tipos de test y exige tener Postgres levantado (`docker compose up -d`). También habrá `test:unit` y `test:integration` para correrlos por separado.
- **Picos de carga (R8, R2).** Jest no los cubre: van con una herramienta de carga en la etapa 9.

### 4. Pino necesita configuración para los campos de `AGENTS.md`

- **Formato por defecto.** Pino guarda el error en `err` y no en `error`, el nivel como número y la hora como epoch.
  - **Sugerencia:** configurar el campo de error y el nivel como texto.
- **Datos sensibles.** Se usa `redact` para no registrar secretos ni tokens (`AGENTS.md`, R6).
- **Logs de cada request HTTP.** Hace falta `pino-http`.
- **Logs legibles en desarrollo.** `pino-pretty` es opcional.
  - **Sugerencia:** no agregarlo por ahora.
- **Métricas (R7).** No las cubre Pino: se deciden en la etapa 9.

### 5. Docker Compose

**Sugerencia:**

- un solo servicio de Postgres, con versión fija de la imagen;
- dos bases: una de desarrollo y una de test;
- un volumen persistente (ADR-0002);
- un healthcheck para que las migraciones y los tests esperen a que la base esté lista;
- las credenciales desde `.env`.

Por ahora la aplicación corre fuera de Compose, con `npm start`.

### 6. Express: versión 5

Express 5 pasa al middleware de errores las promesas rechazadas de los handlers `async`. Express 4 necesita un wrapper en cada handler. Con la versión 5, "nunca dejes una promesa sin `await` ni `catch`" y "un problema, una forma de resolverlo" se cumplen sin código extra.

### 7. `jscpd`

**Sugerencia:**

- va como dependencia de desarrollo, con un script `npm run duplication`, para que todos usen la misma versión;
- no entra en `npm run lint`, porque la skill `dry-refactoring` lo usa al cerrar cada tarea y no en cada cambio;
- hay que verificar que la versión instalada tenga el reporter `ai` que usa la skill.

### 8. Variables de entorno sin dependencias

Node 20 o superior carga `.env` con `--env-file`, así que no hace falta `dotenv`.

**Sugerencia:** fijar Node 22 (LTS) como versión mínima.

## Acuerdo

Lo que se implementa, después de revisar la idea entre los dos. Si incluye una decisión de arquitectura, va el ADR.

Federico eligió la opción 1 de la propuesta: las seis herramientas, más lo que necesitan para cumplir la letra, `AGENTS.md` y los ADRs. Son decisiones de herramientas, así que se anotan en "Cómo trabajamos" de `AGENTS.md`, sin ADR.

- **Runtime:** Node.js 22, con `node --env-file` en vez de `dotenv`.
- **HTTP:** Express 5.
- **Base de datos:** Sequelize v6 con `pg`, importados solo en `adapters/persistence/` y `src/platform/`, y prohibido `sync()`.
- **Migraciones:** con `sequelize-cli`, en `src/platform/database/` (con el módulo dueño en el nombre del archivo), en TypeScript compilado, cada una dentro de su transacción. Seeders para la demo y credenciales desde el entorno, con `.env.example`.
- **Postgres local:** Docker Compose con una versión fija, una base de desarrollo, otra de test, un volumen y un healthcheck.
- **Tests:**
  - Jest con `ts-jest` y `supertest`;
  - unitarios e integración por separado, y la integración de a uno;
  - la base de test se recrea al empezar cada corrida, sin `TRUNCATE`;
  - `npm test` corre los dos tipos y necesita Postgres; `npm run test:unit` corre solo los unitarios.
- **Lint:** ESLint con `typescript-eslint`, `@stylistic` y `check-file`, sin Prettier. Usa información de tipos para `no-floating-promises` y prohíbe `sync()` con `no-restricted-properties`.
- **Límites entre módulos:** `dependency-cruiser`, dentro de `npm run lint`.
- **Logs:** Pino, con los campos de `AGENTS.md`, nivel como texto y `redact`. El log de cada request lo escribe un middleware propio en `src/platform/`; se descartó `pino-http`, porque aportaba poco y usaba otros nombres de campo.
- **Duplicación:** `jscpd` como dependencia de desarrollo, con `npm run duplication`.
- **Fuera por ahora:** `pino-pretty`, Prettier, métricas y la herramienta de carga (etapa 9). El CI queda pendiente en `TODO.md`, a confirmar por Federico.
- **La instalación y la configuración** se hacen en las tareas siguientes de la etapa 0.
