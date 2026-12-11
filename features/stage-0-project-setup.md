# Feature: Setup del proyecto y lint

- **Etapa:** 0
- **Responsable:** Federico
- **Requisitos:** ninguno propio de la etapa 0. Cubre las tareas 4 (inicializar el proyecto) y 5 (configurar el lint) de `plan.md`, según ADR-0001, ADR-0002 y "Herramientas" de `AGENTS.md`.

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   Tener una base del codigo estable. El linter debe funcionar acorde a lo hablado.

2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   - strict
   - dist/
   - carpeta test/
   - va lo necesario

3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Lentitud del linter

4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Si, me alcanza

5. **¿Qué dudas o alternativas consideraron?**

## Revisión del agente

Qué falta o choca con `requirements.md`, `criteria.md` o los ADRs, y qué cambios sugiere, cada uno con su motivo.

Esta feature implementa decisiones ya tomadas: ADR-0001, ADR-0002 y "Herramientas" de `AGENTS.md`. Los requisitos que afectan a las herramientas ya los analizó el `requirements-analyst` en `features/stage-0-dev-tooling.md`, así que esta revisión se hizo contra esos documentos.

### 1. "Va lo necesario": un módulo de configuración

`tsc` falla si no hay ningún archivo para compilar, y `AGENTS.md` prohíbe el código muerto, así que hace falta una pieza real y chica.

**Sugerencia:** `src/platform/config.ts`.

- Lee del entorno las variables que van a usar el servidor (tarea 6) y la base (tarea 8), por ejemplo `PORT` y los datos de conexión.
- Falla con `new Error` si falta alguna variable.
- Tiene sus tests.
- `.env.example` documenta esas variables.

El servidor, el logger y la conexión quedan para sus tareas.

### 2. Carpeta `test/`: separada por tipo y con la misma estructura que `src/`

**Sugerencia:**

- `test/unit/` y `test/integration/`, cada una con la misma estructura que `src/` (por ejemplo, `test/unit/platform/config.test.ts`);
- un proyecto de Jest para cada una, que es lo que permite `npm run test:unit` y la integración de a uno;
- `dependency-cruiser` permite que `test/` importe archivos internos, porque testear un adaptador lo necesita. `src/` nunca importa de `test/`.

### 3. Dos `tsconfig`

**Sugerencia:**

- `tsconfig.json`, en modo `strict`, que incluye `src/` y `test/`. Lo usan el lint con información de tipos y `ts-jest`.
- `tsconfig.build.json`, que compila solo `src/` a `dist/`. Así los tests no terminan en `dist/`.

### 4. Lentitud del linter

**Sugerencias:**

- usar `projectService` de `typescript-eslint`, que es el modo más rápido del lint con información de tipos;
- correr ESLint con `--cache`, que solo vuelve a revisar los archivos que cambiaron;
- lintear solo `src/` y `test/`.

`dependency-cruiser` es rápido y no suma demora.

### 5. El lint tiene que tener reglas para cada punto del estilo de `AGENTS.md`

| Regla de `AGENTS.md` | Regla del lint |
|---|---|
| 2 espacios, menos de 80 caracteres | `@stylistic/indent`, `@stylistic/max-len` |
| Sin punto y coma, salvo antes de `(` o `[` | `@stylistic/semi: never` y `no-unexpected-multiline` |
| Comillas simples | `@stylistic/quotes` |
| Coma al inicio de la línea | `@stylistic/comma-style: first` y `@stylistic/comma-dangle: never` |
| Llave en la misma línea | `@stylistic/brace-style: 1tbs` |
| Nombres en camelCase, UpperCamelCase y CAPS_SNAKE_CASE | `@typescript-eslint/naming-convention` |
| Archivos en kebab-case | `check-file/filename-naming-convention` |
| Funciones con nombre | `func-names` (se permiten arrow functions, por decisión de Federico) |
| Errores como `new Error` | `@typescript-eslint/only-throw-error` |
| Nunca asignar `undefined` | `no-undef-init` y `no-restricted-syntax` sobre `= undefined` |
| Evitar `any` | `@typescript-eslint/no-explicit-any` |
| Promesas sin manejar | `@typescript-eslint/no-floating-promises` |
| Sin `sync()` (ADR-0002) | `no-restricted-properties` |
| Nada muerto | `@typescript-eslint/no-unused-vars` |

### 6. Probar el lint sin dejar archivos que lo rompan

Un archivo que viole el lint no puede quedar en el repo, porque `npm run lint` fallaría siempre.

**Sugerencia:** tests de Jest que usan la API de ESLint y la de `dependency-cruiser` sobre ejemplos en `test/fixtures/`, carpeta que el lint principal ignora. Por ejemplo:

- un import al archivo interno de otro módulo se rechaza;
- un ciclo se rechaza;
- `platform/` importando un módulo se rechaza;
- Sequelize fuera de `adapters/` se rechaza;
- una promesa sin `await` se rechaza;
- un punto y coma se rechaza.

Así cada regla de los ADRs tiene un test que demuestra que funciona, como pide `AGENTS.md`.

### 7. Otros detalles del setup

- **Versión de Node:** `engines` en `package.json` y un `.nvmrc` con Node 22.
- **`.gitignore`:** suma `dist/` y `coverage/`.
- **`package-lock.json`:** se commitea, para que los tres instalen las mismas versiones.
- **`npm start`:** corre `node --env-file=.env dist/index.js`. `src/index.ts` se crea en la tarea 6, junto con el servidor.

## Acuerdo

Lo que se implementa, después de revisar la idea entre los dos. Si incluye una decisión de arquitectura, va el ADR.

Federico aprobó la revisión completa. Son detalles de implementación dentro de ADR-0001, ADR-0002 y "Herramientas" de `AGENTS.md`, así que no llevan ADR.

- **Código:** `src/platform/config.ts` lee y valida las variables de entorno, con sus tests y `.env.example`.
- **Tests:**
  - `test/unit/` y `test/integration/`, con la misma estructura que `src/`, y un proyecto de Jest para cada una;
  - `test/` puede importar archivos internos de `src/`, pero `src/` no importa de `test/`;
  - la ubicación de los tests se anota en "Pruebas" de `AGENTS.md`.
- **TypeScript:**
  - `tsconfig.json` en modo `strict`, con `src/` y `test/`;
  - `tsconfig.build.json` compila solo `src/` a `dist/`.
- **Lint:**
  - ESLint con `projectService` y `--cache`, una regla por cada punto del estilo de `AGENTS.md`; se permiten arrow functions, y las funciones declaradas con `function` llevan nombre;
  - `dependency-cruiser` con las reglas de ADR-0001 y ADR-0002;
  - tests que demuestran cada regla sobre ejemplos en `test/fixtures/`.
- **Detalles:** Node 22 en `engines` y en `.nvmrc`, y `package-lock.json` commiteado. `npm start` apunta a `dist/index.js`, que se crea en la tarea 6.
