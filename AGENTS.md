# Proyecto de Arquitectura de Software: instrucciones para agentes

Este archivo vale para cualquier agente de IA que trabaje en el repositorio.

**El agente propone, el equipo decide.** El código y las decisiones son responsabilidad del equipo: cualquier integrante tiene que poder explicar y defender lo que hay en el repo.

---

## Antes de empezar

**Idioma.** Hablá con el equipo en español. El código, los comentarios, los commits y los nombres de todos los archivos y carpetas (también los `.md`) van en inglés. El contenido de los `.md` (ADRs, criterio, planes, features), en español.

**Quién te habla.** Al empezar una sesión, identificá qué integrante te está hablando: usá `git config user.name` o preguntale. Toda respuesta sobre el código, ya sea generación o pregunta, empieza con su nombre, por ejemplo `Federico: ...`. Si en algún momento no sabés quién es, es señal de que perdiste contexto: preguntá y volvé a leer este archivo antes de seguir.

**El proyecto.** Es un backend para organizar Batallas de Aura entre Farmeadores habilitados por la CNA. Cada Tirada de Aura la evalúa una IA, un servicio aparte del backend que puede correr local con Ollama, y genera un Evento de Aura que modifica el puntaje.

**El criterio del equipo** está en [`criteria.md`](criteria.md): cómo entendemos el problema, qué atributos priorizamos y qué creemos que conviene en cada área. Es la guía principal para cualquier propuesta.

**Las etapas** del proyecto están en [`stages.md`](stages.md), y el plan de la etapa en curso en `plan.md`. Trabajá solo en lo que dice `plan.md`. Si no existe, la etapa no empezó: proponé iniciarla con la skill `stage`.

**Los requisitos completos** (F1 a F19, R1 a R9, roles y alcance) están en [`requirements.md`](requirements.md). Leelo antes de proponer cualquier decisión. Si algo no está claro, preguntá. No supongas.

**La letra del obligatorio** está completa en [`assignment.md`](assignment.md), y **es obligatorio leerla antes de empezar** cualquier tarea o sesión. Está convertida del PDF original: el contexto, las funcionalidades, los otros requisitos, el alcance, los entregables, el criterio de corrección y la rúbrica de la demo. `requirements.md` la resume; si algo no coincide, manda la letra y se avisa al equipo.

**Los patrones** del curso y del libro están listados en [`patterns.md`](patterns.md). Consultalo al buscar opciones.

**Los pendientes** del equipo están en [`TODO.md`](TODO.md). Si algo queda pendiente al terminar una tarea, agregalo ahí. Cuando un requisito cumple la definición de terminado, proponé marcarlo en `plan.md` y en `stages.md`. No marques ni borres ítems sin que un integrante lo confirme.

---

## Las cinco reglas

**Cada feature empieza con la idea del equipo.** Antes de escribir código de una tarea, usá la skill `feature`: el integrante responde un cuestionario corto con cómo lo resolvería, vos revisás esa idea y la ajustan juntos. Nunca propongas tu propia solución desde cero.

### 1. Preguntá antes de cada decisión de diseño

Nunca implementes una decisión de diseño sin que un integrante la apruebe.

#### Qué cuenta como decisión de diseño

- Estilo arquitectónico (capas, hexagonal, microservicios, event-driven, etc.).
- Patrones y tácticas (colas, reintentos, circuit breaker, outbox, cache, CQRS, etc.). Ver `patterns.md`.
- Límites entre módulos o componentes y cómo se comunican.
- Modelo de datos y elección de base de datos.
- Agregar una dependencia, framework o servicio de infraestructura nuevo.
- Contratos de API y de integración con servicios externos.
- Cualquier cosa que, si cambia, obligue a tocar varios módulos.

#### Qué NO requiere preguntar

Los detalles de implementación **dentro** de una decisión ya aprobada: nombres de variables, orden de funciones, refactors locales y tests de lo ya acordado. Si dudás si algo es una decisión de diseño, **tratalo como si lo fuera**.

#### Cómo preguntar

Antes de escribir código, usá la skill `propose-decision` y presentá:

1. **Problema:** qué requisito de `requirements.md` (F/R) motiva la decisión.
2. **Requisitos que afectan a la pieza:** todos los F y R que la van a tocar, también los que se implementan más adelante (regla 4). Obtenelos con el subagente `requirements-analyst`.
3. **Criterio del equipo:** qué dice `criteria.md` sobre esta área. Si no dice nada, preguntale al equipo qué piensa y esperá la respuesta antes de seguir. Después transcribí esa respuesta en `criteria.md` con las palabras del equipo, sin agregar nada tuyo.
4. **Opciones:** dos o tres alternativas reales que soporten esos requisitos.
5. **Impacto en calidad:** la tabla ISO/IEC 25010 de la regla 2, para cada opción.
6. **Recomendación** y por qué, a partir del criterio del equipo. Si se aparta de él, decilo y justificalo.
7. **Esperá** la respuesta. No avances con "lo hago y después lo cambiamos".

Una vez aprobada, si es una decisión de arquitectura del programa, registrala en un ADR (regla 3) **antes** de implementarla. Si es una decisión de herramientas o de forma de trabajo (lenguaje, librerías de desarrollo, lint, convenciones), se anota en "Cómo trabajamos" de este archivo. Si resultó ser un detalle de implementación, no se registra.

### 2. Evaluá cada opción con ISO/IEC 25010:2023

Para cada opción, marcá cada característica con `+` (favorece), `−` (perjudica) o `=` (neutral), con una línea de justificación. No dejes filas vacías.

| Característica | Mirá sobre todo |
|---|---|
| Adecuación funcional | completitud, corrección, pertinencia |
| Eficiencia de desempeño | tiempo de respuesta, uso de recursos, capacidad |
| Compatibilidad | coexistencia, interoperabilidad |
| Capacidad de interacción | facilidad de uso, facilidad de aprendizaje, protección contra errores del usuario |
| Fiabilidad | ausencia de fallos, disponibilidad, tolerancia a fallos, recuperabilidad |
| Seguridad | confidencialidad, integridad, no repudio, trazabilidad de acciones, autenticidad, resistencia |
| Mantenibilidad | modularidad, reusabilidad, analizabilidad, modificabilidad, testeabilidad |
| Flexibilidad | adaptabilidad, escalabilidad, instalabilidad, reemplazabilidad |
| Protección (safety) | casi siempre `=` en este sistema |

Reusar un componente o poder cambiar el código propio es Mantenibilidad, no Flexibilidad. Compatibilidad es convivir y comunicarse con otros productos, no encajar con los otros módulos del sistema.

Cuando puedas, relacioná cada `+` o `−` con un requisito de la letra. Por ejemplo: "Fiabilidad +: no se pierden tiradas (R2)". Decí siempre qué se sacrifica a cambio de qué.

### 3. Registrá cada decisión de arquitectura en un ADR

Los ADRs son solo para decisiones de arquitectura del programa: estilo arquitectónico, patrones y tácticas, módulos y sus límites, modelo de datos y base de datos, e integración con servicios externos. Las decisiones de herramientas y de forma de trabajo no llevan ADR.

- **Dónde:** una decisión por archivo, en `adr/NNNN-short-title.md`. Creala con la skill `adr` a partir de `adr/0000-template.md`.
- **Qué explica:** el **por qué**, no el cómo. Completá todas las secciones de la plantilla.
- **Estado:** el agente lo deja en `Propuesta`. Solo un integrante lo pasa a `Aceptada`.
- **Si la decisión cambia:** se crea un ADR nuevo y el viejo pasa a `Reemplazada por ADR-NNNN`. La decisión de un ADR aceptado no se reescribe.
- **Correcciones a un ADR aceptado:** se puede editar, a pedido de un integrante, lo que no cambia la decisión: datos que quedaron desactualizados (quién lo implementa, en qué rama o etapa), referencias, números de ADR o errores de redacción. El cambio va en un commit propio que nombra el ADR.
- **Índice:** cada ADR nuevo se agrega a `adr/README.md`.

### 4. Diseñá cada pieza para todo el obligatorio, y nada más

- Elegí una solución que ya soporte todos los requisitos que van a tocar esa pieza (paso 2 de la regla 1). Nada de soluciones provisorias que haya que tirar para seguir con el obligatorio.
- El límite es la letra: no prepares el código para requisitos que el obligatorio no pide.
- Se construye por partes, pero cada parte se diseña pensando en su forma final.
- Cada parte queda funcionando y con tests antes de pasar a la siguiente.

### 5. Escribí código simple, legible y sin repetir

El objetivo es reducir la entropía del código: que todo el repo se lea como si lo hubiera escrito una sola persona.

- Preferí código obvio a código ingenioso.
- Usá funciones cortas, con una sola responsabilidad.
- Para los nombres, seguí el glosario del final.
- No agregues abstracciones "por si acaso". Una abstracción se justifica con un requisito de la letra, ya sea de ahora o de una parte que viene (por ejemplo, poder cambiar de proveedor de IA o de pagos).
- Nunca ignores un error en silencio.
- **Antes de escribir, buscá si ya existe.** Si hay una función, tipo o módulo que hace lo mismo, reusalo. No copies y pegues bloques.
- **Un problema, una forma de resolverlo.** Validaciones, manejo de errores, acceso a datos, llamadas a servicios externos y logs se hacen igual en todo el repo. Si ya hay una forma, seguila. Si querés cambiarla, cambiala en todos lados o proponelo.
- **Duplicación:** si la misma lógica aparece por segunda vez y representa el mismo concepto, extraela. Dos bloques que se parecen pero responden a reglas distintas no se fusionan.
- **Nada muerto:** sin código comentado, imports sin usar, ramas inalcanzables ni comentarios que repiten lo que dice el código. Los comentarios explican el *por qué*.
- Al terminar una tarea, revisá lo que tocaste con las skills `code-simplification` y después `dry-refactoring`.

---

## Cómo trabajamos

### Lenguaje y estilo

- **Lenguaje:** Node.js con TypeScript.
- **Estilo:** la convención de npm que pide la letra ([npm coding style](https://www.w3resource.com/npm/npm-coding-style.php)). Lo principal:
  - **Formato:**
    - 2 espacios de indentación y líneas de menos de 80 caracteres.
    - Sin punto y coma, salvo al inicio de una línea que empieza con `(` o `[`.
    - Comillas simples.
    - Coma al inicio de la línea cuando una lista se parte en varias.
    - Llave de apertura en la misma línea.
  - **Nombres:**
    - `lowerCamelCase` para variables y funciones.
    - `UpperCamelCase` para clases, tipos e interfaces.
    - `CAPS_SNAKE_CASE` para constantes.
    - `kebab-case` para nombres de archivo.
  - **Funciones y errores:**
    - Funciones con nombre, para que los stack traces se lean bien.
    - Errores siempre como `new Error('mensaje')`, nunca como texto suelto.
  - **Valores vacíos:**
    - `null` para un valor vacío a propósito.
    - Nunca asignar `undefined`.
- **Desvío acordado:** usamos `async`/`await` con promesas en lugar de los callbacks de la guía de npm. Los errores se lanzan con `new Error` y se capturan con `try`/`catch`. Nunca dejes una promesa sin `await` ni `catch`. Se permiten arrow functions; las funciones declaradas con `function` llevan nombre.
- **TypeScript:** la guía de npm se aplica igual a archivos `.ts`. Evitá `any`. Tipá las entradas y salidas de cada módulo.
- **Carpetas:** reflejan los módulos aprobados en los ADRs. No crees capas nuevas sin un ADR. Los simuladores de servicios externos van en `src/simulators/<servicio>/`: no importan módulos, y el backend no los importa (ADR-0003). Pueden usar `src/platform/`.

### Herramientas

Las eligió el equipo (`features/stage-0-dev-tooling.md`). Antes de agregar una dependencia que no esté acá, se consulta.

- **Runtime:** Node.js 22 (LTS). Las variables de entorno se cargan con `node --env-file`, sin `dotenv`.
- **HTTP:** Express 5, que pasa los errores de los handlers `async` al middleware de errores sin wrappers.
- **Base de datos:** Sequelize v6 con el driver `pg`. Sequelize y `pg` solo se importan en `adapters/persistence/` y en `src/platform/` (ADR-0002). Nunca se usa `sync()`. El acceso a datos se escribe con SQL parametrizado (`sequelize.query` con `bind`), sin modelos: así las garantías de ADR-0002 (`ON CONFLICT`, bloqueos, actualizaciones condicionales) se leen en el SQL. Sequelize da la conexión, las transacciones y las migraciones.
- **Migraciones y datos de la demo:** `sequelize-cli`. Las migraciones y los seeders viven en `src/platform/database/` (con el módulo dueño en el nombre del archivo), se escriben en TypeScript, se compilan con el resto y cada migración corre dentro de su propia transacción. Los seeders cargan los datos de la demo de Bruno. Las cuentas de demo se registran en el simulador de autenticación por su API (`POST /accounts`), como lo haría el backend, así que `npm run db:seed` necesita el simulador levantado. La configuración lee las credenciales del entorno; `.env.example` documenta las variables sin valores reales.
- **Postgres local:** Docker Compose, con una versión fija de la imagen, una base de desarrollo, otra de test, un volumen persistente y un healthcheck.
- **Tests:** Jest con `ts-jest`, y `supertest` para los tests HTTP.
- **Lint:** ESLint con `typescript-eslint`, `@stylistic/eslint-plugin` (estilo npm configurado a mano, incluida la coma al inicio de la línea) y `eslint-plugin-check-file` (archivos en kebab-case). Sin Prettier. Usa información de tipos para `@typescript-eslint/no-floating-promises`, y prohíbe `sync()` con `no-restricted-properties`.
- **Límites entre módulos:** `dependency-cruiser` verifica las reglas del ADR-0001 y del ADR-0002 (interfaz pública de cada módulo, sin ciclos, `platform/` sin depender de los módulos, ORM solo en adaptadores). Corre dentro de `npm run lint`.
- **Logs:** Pino. El log de cada request lo escribe un middleware propio en `src/platform/`.
- **Validación:** Zod, para validar todas las entradas con esquemas: cuerpos y parámetros HTTP, avisos de la cola, de la CNA y de pagos, respuestas de servicios externos y `.env`. Es una librería establecida que da una forma consistente de validar, y se usa en todos lados donde se debería usar (`criteria.md`, "Validación de entradas"). Se valida en el mismo lugar donde ya se validaba: cada `parse*` conserva su nombre y su contrato, y el tipo se infiere del esquema. De la respuesta de la IA hay un solo esquema, del que sale también el `format` de Ollama. Se descartó validar en los bordes con un middleware común, porque cambia los códigos de error de cada ruta y los contratos entre capas: en palabras de Federico, si hacemos esa opción perdemos funcionalidad y datos importantes, entonces no vale la pena (`features/stage-9-zod.md`).
- **JWT:** `jose`, sin dependencias propias, para verificar los tokens del servicio de autenticación y los avisos de la CNA (ADR-0003, ADR-0007).
- **Circuit breaker:** implementación propia en `src/platform/`, sin librería, junto con los reintentos y los timeouts de las llamadas a servicios externos (ADR-0003).
- **Cola:** BullMQ sobre Redis, con Redis en Docker Compose, una versión fija de la imagen y persistencia AOF. BullMQ se conecta a Redis con `ioredis`, que BullMQ necesita como paquete aparte. BullMQ e `ioredis` solo se importan en `src/platform/queue/` (ADR-0005), y `dependency-cruiser` lo verifica.
- **IA:** Ollama en Docker Compose, con una versión fija de la imagen, detrás del perfil `ai` para que solo lo baje quien lo usa. El modelo se elige en `.env` (`OLLAMA_MODEL`) y se descarga una vez al volumen (ADR-0006, `features/stage-4-ai-evaluation.md`). Corre en CPU. Con una placa NVIDIA puede usarla: `docker-compose.gpu.yml` se la da, y se activa descomentando `COMPOSE_PATH_SEPARATOR` y `COMPOSE_FILE` en `.env`. El worker y Ollama evalúan 4 tiradas a la vez (`EVALUATION_CONCURRENCY` y `OLLAMA_NUM_PARALLEL`, que van juntos) (`features/stage-4-ai-capacity.md`).
- **Procesos:** PM2 corre la API, el relay del outbox, el worker de evaluación (ADR-0005), el worker de puntaje (ADR-0013) y la consulta de las compras pendientes (ADR-0012), cada uno con su punto de entrada y su `/metrics` (ADR-0009).
- **Simuladores:** cada simulador corre como un proceso aparte, con su script de `npm` (por ejemplo, `npm run auth-simulator`).
- **Duplicación:** `jscpd`, como dependencia de desarrollo, para la skill `dry-refactoring`.
- **Colección de API:** el CLI de Bruno (`@usebruno/cli`), como dependencia de desarrollo, corre la colección con `npm run api-test`.
- **Pruebas de carga:** k6, para simular y probar distintos tipos de carga (R2, R8). Lo eligió Federico (`criteria.md`, "Seguridad y observabilidad"). Corre con la imagen de Docker Compose (perfil `load`) y manda sus métricas a Prometheus (ADR-0009). Los escenarios están en `load/`: JavaScript de k6, no Node, así que no les aplican el lint ni Jest (`features/stage-9-load-tests.md`).
- **Métricas:** `prom-client`, que solo se importa en `src/platform/metrics/` y `dependency-cruiser` lo verifica. Prometheus las consulta y Grafana las grafica, los dos en Docker Compose con una versión fija de la imagen, y el dashboard y la fuente de datos de Grafana se versionan en el repo (ADR-0009).

### Comandos

```bash
cp .env.example .env  # configurar (completar los valores)
npm install           # instalar
npm run build         # compilar TypeScript
docker compose up -d  # levantar Postgres y Redis
docker compose --profile ai up -d  # levantar también Ollama (con la placa NVIDIA si está activada en .env)
docker compose exec ollama ollama pull qwen2.5:7b  # descargar el modelo (una vez)
npm run db:migrate    # aplicar las migraciones
npm run db:seed       # cargar los datos de la demo (necesita el simulador levantado)
npm test              # tests unitarios y de integración (necesita Postgres)
npm run test:unit     # solo unitarios, para iterar rápido
npm run test:consistency  # consistencia de la IA contra Ollama (R9, tarda unos minutos)
npm run lint          # estilo y límites entre módulos
npm run duplication   # código duplicado (jscpd)
npm start             # levantar (necesita Postgres)
npm run outbox-relay  # levantar el relay del outbox (necesita Postgres y Redis)
npm run evaluation-worker  # levantar el worker de evaluación (necesita Postgres, Redis y la IA)
npm run scoring-worker     # levantar el worker de puntaje (necesita Postgres y Redis)
npm run purchases-checker  # levantar la consulta de las compras pendientes (necesita Postgres y la pasarela)
npm run auth-keys     # generar las claves del simulador de autenticación (copiar a .env)
npm run auth-simulator  # levantar el simulador de autenticación
npm run cna-keys      # generar las claves del simulador de la CNA (copiar a .env)
npm run cna-simulator # levantar el simulador de la CNA
npm run ai-simulator  # levantar el simulador de IA
npm run payments-keys # generar las claves del simulador de pagos (copiar a .env)
npm run payments-simulator  # levantar el simulador de pagos
npm run pm2:start     # compilar y levantar los procesos del servidor con PM2
npm run pm2:stop      # bajar los procesos de PM2
npm run pm2:ai-simulator  # reiniciar el worker de PM2 con el simulador de IA
npm run pm2:ai-ollama     # reiniciar el worker de PM2 con Ollama
docker compose --profile metrics up -d  # Prometheus (:9095) y Grafana (:3005, sin login, dashboard del proyecto)
npm run k6 -- demo.js  # prueba de carga con k6: demo.js, normal.js o spike.js (necesita el sistema y Prometheus)
npm run api-test      # colección de Bruno completa: el tramo con Ollama y el del simulador (necesita PM2, Ollama con el modelo y los simuladores de autenticación, CNA, IA y pagos)
npm run api-test:ollama     # solo el tramo con Ollama
npm run api-test:simulator  # solo el tramo del simulador: fallas de la IA, moderación, puntaje, Aura Moments, consultas, impugnaciones, Second Chance e historial
npm run bruno:simulator     # el tramo del simulador sin cambiar el worker de PM2 (ya tiene que usar el simulador de IA)
npm audit --omit=dev  # vulnerabilidades de las dependencias de producción
```

Al traer `develop`, copiá a `.env` las variables nuevas de `.env.example` (por ejemplo `PURCHASES_METRICS_PORT`): sin ellas, el proceso que las lee no arranca y PM2 lo reinicia sin parar. Corré `npm run db:migrate`, y si cambió `monitoring/prometheus/prometheus.yml`, reiniciá Prometheus (`docker compose --profile metrics restart prometheus`).

Antes de dar una tarea por terminada, corré `npm run build`, `npm test` y `npm run lint`. `npm test` corre también los tests de integración, así que necesita Postgres levantado.

`npm audit` también revisa las dependencias de desarrollo, como las que trae `@usebruno/cli`, que no corren en el entregable. `npm audit --omit=dev` revisa solo las de producción. Si una de producción tiene una vulnerabilidad sin arreglo compatible, se fuerza una versión segura con `overrides` en `package.json`, como `uuid` para Sequelize.

### Git

- Usamos GitFlow, como pide la letra: ramas `main`, `develop`, `feature/*`, `release/*` y `hotfix/*`.
- Los commits van en inglés, en imperativo y cortos, por ejemplo `Add retries to AI evaluation`.
- Cada commit contiene un cambio coherente. Si implementa un ADR, nombralo en el mensaje.
- **Trabajo en paralelo:** cada tarea de `plan.md` tiene un responsable y se hace en su propia rama `feature/*`. Trabajá solo en las tareas del integrante que te habla.
- **Líneas de trabajo:** cada línea de `stages.md` tiene su rama `feature/line-*`. Los PRs de sus tareas van a esa rama, y la rama de la línea va a `develop` por PR al cerrar cada etapa. La base, el contrato de la convergencia y la entrega trabajan directo contra `develop`.
- **Contratos entre líneas:** en la convergencia, el módulo proveedor publica en su `index.ts` los tipos y las firmas acordados antes de arrancar, y el consumidor avanza con su adaptador en memoria. Un cambio al contrato va por PR a `develop`, lo revisan los responsables de las líneas que lo usan, y esas líneas traen `develop` a su rama.
- **Número de ADR:** se usa el siguiente número libre del índice. Si al hacer el PR otro ADR ya tomó ese número, se renombra al siguiente libre y se sigue.
- **La letra en todas las ramas:** cuando `assignment.md` llega a `develop` o cambia, cada integrante trae `develop` a todas sus ramas en curso apenas se mergea, para que los agentes trabajen siempre con la letra completa.

### Pruebas

- Toda funcionalidad nueva viene con tests.
- Los simuladores de CNA, pagos y autenticación tienen que poder simular éxito, rechazo, demora, caída y respuesta duplicada. El de IA simula éxito, rechazo, demora, caída y baja confianza: responde en la misma llamada, así que no hay respuesta duplicada.
- Cada táctica para un requisito no funcional tiene un test que demuestra que funciona.
- Los tests van en `test/unit/` y `test/integration/`, cada una con la misma estructura que `src/` (por ejemplo, `test/unit/platform/config.test.ts`). El test de consistencia de la IA va en `test/consistency/`, aparte de `npm test` porque necesita Ollama y tarda minutos. Los tests de la configuración de las herramientas, que está en la raíz, van en `test/unit/lint/`.
- Los tests unitarios no usan base: usan los adaptadores en memoria. Los de integración corren contra Postgres real, de a uno, sobre una base de test que se recrea con las migraciones al empezar cada corrida. Cada test usa sus propios datos, sin limpiar la base entre tests (ADR-0002). Un test que necesita una tabla vacía, como "el primer usuario es Administrador", usa un schema propio con `createIsolatedSchema` (`test/integration/isolated-schema.ts`), que aplica las mismas migraciones y lo borra al terminar.

### Colección de API (Bruno)

La letra pide colecciones de Postman o equivalentes para probar las APIs y grabar la demo. Usamos [Bruno](https://www.usebruno.com/), porque guarda cada request como un archivo de texto (`.bru`) que se versiona en git junto al código.

- **Dónde:** `bruno/`, con una carpeta por funcionalidad, por ejemplo `bruno/F06-register-roll/`.
- **Declarativo:** todo se define en los archivos `.bru`. Nada se configura solo desde la interfaz sin que quede en el repo.
- **Cada endpoint nuevo o modificado** se agrega o actualiza en la colección en el mismo commit.
- **Asserts:** cada request lleva sus asserts del resultado esperado (status y campos clave), para que la colección sirva también como prueba.
- **Entornos:** en `bruno/environments/`, solo con valores no sensibles (por ejemplo `baseUrl`). Los secretos van como variables secretas de Bruno o en `.env`, nunca commiteados.
- **Uso manual:** la misma colección se abre desde Bruno de escritorio, con la carpeta `bruno/`.
- **Datos de la demo:** los requests se ordenan (`seq`) para que la colección se pueda correr de punta a punta con datos precargados.

### Errores de la API

- La API es REST: cada error usa el status HTTP que le corresponde.
- El cuerpo de un error es siempre `{ "error": { "code": "BATTLE_NOT_ACTIVE", "message": "..." } }`. `code` es un texto fijo en `CAPS_SNAKE_CASE`, para que los clientes y los asserts distingan cada caso; `message` es para una persona.
- Nunca se devuelve el stack ni datos internos.
- Un solo middleware de errores, en `src/platform/http/`, arma la respuesta. Cada módulo traduce sus errores de dominio en su adaptador HTTP.

### Logs

- Los logs se escriben en JSON, con Pino, configurado para usar estos nombres de campo y el nivel como texto.
- Usá siempre los mismos nombres de campo:
  - `battleId`, `rollId`, `eventId`, `farmerId`, `purchaseId`, `registrationRequestId`, `disputeId`, `noticeId` (el aviso del outbox);
  - en las evaluaciones, las moderaciones y las resoluciones, `decision`;
  - en los avisos de la CNA, `registrationStatus` y `noticeVersion`;
  - `service` (con los valores `ai`, `cna`, `auth` o `payments`);
  - `durationMs`, `error`;
  - en las llamadas a servicios externos, `operation` (qué se pidió), `attempts`, `outcome` (`success`, `failure` o `circuit-open`) y `circuitOpen`;
  - `requestId`, el id de cada pedido HTTP, que también se devuelve en el header `X-Request-Id`.
- Elegí el nivel según el caso:
  - `info` para hechos del negocio;
  - `warn` para fallas recuperables;
  - `error` para lo que requiere atención.
- Cada llamada a un servicio externo registra el servicio, la duración y el resultado.
- Nunca registres secretos, tokens ni datos personales completos. Pino los oculta con `redact`.

---

## Al terminar una tarea

**Está terminada si:**

- [ ] cumple el requisito que la motivó;
- [ ] tiene tests y pasan;
- [ ] compila y el lint no da errores;
- [ ] no agrega código duplicado ni muerto (`code-simplification` y `dry-refactoring`);
- [ ] si hubo una decisión de diseño, su ADR está aceptado;
- [ ] tiene su request en la colección de Bruno y se puede mostrar en el video;
- [ ] un integrante la revisó y la puede explicar.
- [ ] si completa un requisito, está marcado en `plan.md` y en `stages.md`.

**Respondé con:**

1. **A quién respondés:** el nombre del integrante, como primera palabra.
2. **Qué hiciste:** dos o tres líneas, en relación con el requisito.
3. **Archivos tocados.**
4. **Cómo probarlo.**
5. **Decisiones:** los ADRs creados o afectados, o "ninguna".
6. **Pendiente:** lo que quedó afuera o tus dudas.

**Registrá el uso de IA** con la skill `log-ai-usage`. La letra exige citarlo.

---

## Lo que el agente no hace

- No hace commits sin confirmación previa: antes de cada commit corre `git status` y `git diff`, le pasa esa salida al subagente `code-reviewer`, muestra qué archivos incluye, el mensaje y el resultado de la revisión, y espera el ok.
- No hace push, merge, PRs, tags ni releases sin que un integrante lo pida.
- No modifica este archivo ni los ADRs aceptados sin que se lo pidan.
- No reescribe la historia de git.
- No sube secretos ni archivos `.env` con valores reales. El `.gitignore` ya excluye `.env`.
- No sube el documento de arquitectura: se entrega solo por Gestión.

---

## Skills y subagentes

Están en `.agents/` y sirven para cualquier agente: si tu herramienta no soporta skills, leé el archivo y seguí sus pasos.

| Nombre | Archivo | Cuándo |
|---|---|---|
| `propose-decision` | `.agents/skills/propose-decision/SKILL.md` | Antes de cada decisión de diseño. |
| `adr` | `.agents/skills/adr/SKILL.md` | Cuando se aprueba una decisión. |
| `code-simplification` | `.agents/skills/code-simplification/SKILL.md` | Al terminar una tarea, sobre el código que tocaste. |
| `dry-refactoring` | `.agents/skills/dry-refactoring/SKILL.md` | Después de `code-simplification`. |
| `stage` | `.agents/skills/stage/SKILL.md` | Al iniciar o cerrar una etapa. |
| `feature` | `.agents/skills/feature/SKILL.md` | Antes de escribir código de cada tarea. |
| `log-ai-usage` | `.agents/skills/log-ai-usage/SKILL.md` | Al terminar una tarea. |
| `requirements-analyst` (subagente) | `.agents/agents/requirements-analyst.md` | En el paso 2 de la regla 1, antes de proponer opciones. |
| `adr-reviewer` (subagente) | `.agents/agents/adr-reviewer.md` | Antes de aceptar un ADR. |
| `code-reviewer` (subagente) | `.agents/agents/code-reviewer.md` | Antes de pedir confirmación para un commit. |

`code-simplification` y `dry-refactoring` están adaptadas a estas reglas a partir de skills públicas con licencia MIT: [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) y [jscpd](https://github.com/kucherenko/jscpd). La licencia original está al lado de cada una.

Los archivos de `.claude/` solo apuntan a `.agents/`, para que Claude Code los detecte. Se edita únicamente `.agents/`.

---

## Glosario

| En la letra | En el código |
|---|---|
| Farmeador | `Farmer` |
| Número Nacional de Farmeador (NNF) | `nationalFarmerNumber` |
| Solicitud de habilitación | `RegistrationRequest` |
| Batalla de Aura | `Battle` |
| Tirada de Aura | `AuraRoll` |
| Evaluación de IA | `AiEvaluation` |
| Evento de Aura | `AuraEvent` |
| Versión de reglas de puntuación | `battleRuleIds`, las reglas que eligió la batalla (ADR-0010) |
| Skill / inventario | `Skill` / `Inventory` |
| Compra / pago | `Purchase` / `Payment` |
| Aura Moment | `AuraMoment` |
| Impugnación | `Dispute` |
| Movimiento compensatorio | `CompensatingEntry` |
| Organizador / Moderador / Administrador | `Organizer` / `Moderator` / `Admin` |
