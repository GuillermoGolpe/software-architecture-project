# Feature: Registrar y consultar una tirada

- **Etapa:** 4
- **Responsable:** Guillermo
- **Requisitos:** F6, R1 (el registro en menos de 500 ms), R4 (un pedido repetido no duplica la tirada) y R6 (quién registró). Cubre la tarea 5 de `plan.md`, según ADR-0001, ADR-0004 y ADR-0005.

## Idea del equipo

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   El farmeador registra una tirada durante una batalla activa, con su descripción y evidencia opcional, y recibe enseguida el id, aunque la IA esté caída. Después consulta la tirada para ver en qué estado está.

2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   Primero se revisa todo lo que no necesita a la IA: que la tirada esté bien escrita, que la batalla esté en curso y que el farmeador juegue en ella y esté habilitado. Si está todo bien, se guardan juntas tres cosas: la tirada como pendiente, el aviso para que la evalúen y el registro de quién la hizo. Ahí se le devuelve el id al farmeador, sin esperar a la IA, la evaluación pasa después por la cola. Las batallas las está haciendo otra línea así que mientras tanto se simulan.

3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Que el farmeador mande dos veces la misma tirada (doble click o reintento) y quede duplicada. Que registre fuera del período de la batalla, en una batalla en la que no participa o estando suspendido. Que algo este caído ,Redis, IA, etc. Que el registro tarde más de 500 ms en un pico.

4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Tests unitarios del caso de uso con adaptadores en memoria. Tests de integración contra Postgres que verifican que la tirada, el aviso y la operación se guardan juntos o ninguno, y un test de los 500 ms. En Bruno, el registro, la consulta y los rechazos. En la demo se registra una tirada con Redis apagado.

5. **¿Qué dudas o alternativas consideraron?**

   Cómo evitar las tiradas duplicadas, cómo es la evidencia, y cómo se valida la batalla mientras `battles` no existe.

## Revisión del agente

Revisada contra `requirements.md` (F3, F5, F6, R1, R4, R6), `criteria.md`, ADR-0001, ADR-0004, ADR-0005 y ADR-0006. Todo es implementación dentro de esos ADRs, salvo el contrato de la API (D4), que es una decisión de diseño.

### D1. La evidencia

La letra dice "evidencia opcional" sin formato. ADR-0006 ya dice que la descripción y la evidencia le llegan a la IA como texto.

**Opciones:**
- **A. Texto libre opcional**, con un largo máximo, donde el farmeador puede poner un link o una explicación.
- **B. Una lista de URLs** (fotos o videos en otro lado), validadas como `http` o `https`.
- **C. Subir archivos:** necesita almacenamiento y una librería para recibirlos, y la IA local no los puede leer.

**Elegida: A.** Coincide con ADR-0006, la IA lo lee igual que la descripción, y no suma dependencias. Una URL entra como texto.

### D2. Batalla activa y habilitación

`battles` y `farmers` los hace la línea Núcleo (etapas 2 y 3).

**Opciones para la batalla:**
- **A. Un puerto de `aura-rolls`** que pregunta si la batalla está en curso y si el farmeador participa, con un adaptador en memoria ahora y uno que llama al `index.ts` de `battles` en la convergencia. Recibe la transacción en curso (regla 6 de ADR-0001), así `battles` puede bloquear la batalla mientras se registra.
- **B. Esperar a que exista `battles`:** bloquea la línea IA.
- **C. Una tabla de batallas propia en `aura-rolls`:** rompe la regla 3 de ADR-0001 (cada tabla tiene un solo dueño) y habría que tirarla.

**Elegida: A.** Es lo que dice el plan, y no se tira nada en la convergencia.

**Opciones para la habilitación:**
- **A. Por el rol de Farmeador:** ADR-0004 hace que `farmers` agregue o quite el rol en la misma transacción que la aprobación, la suspensión o la revocación, y el rol se lee de la base en cada pedido. La ruta pide el rol Farmeador (`requireRole('FARMER')`), y un suspendido recibe `403` desde ese momento (F3).
- **B. Un segundo puerto hacia `farmers`:** repite lo que ya garantiza el rol.

**Elegida: A.** El rol ya es la habilitación, así que no hace falta un puerto ni un adaptador en memoria para eso. Se aparta del plan, que pedía también un adaptador en memoria de habilitación, porque sería código que no agrega nada.

### D3. Tiradas repetidas (R4)

Un doble click o un reintento del cliente después de un timeout manda el mismo pedido dos veces.

**Opciones:**
- **A. Header `Idempotency-Key` obligatorio:** el cliente genera un UUID por tirada. Se guarda con una restricción única (farmeador, clave) y se inserta con `ON CONFLICT DO NOTHING`. Un pedido repetido devuelve la misma tirada con `200` en vez de `201`, sin otro aviso ni otra operación. La misma clave con otro contenido da `409`.
- **B. El cliente genera el id de la tirada** (`PUT /rolls/{id}`): el mismo efecto sin una columna más, pero el id lo decide el cliente, y otro farmeador podría ocupar un id ajeno.
- **C. Sin protección:** cada pedido crea una tirada, y R4 queda sin cumplir para el registro.

**Elegida: A.** Es la forma habitual en una API REST, el id sigue siendo del servidor, y la garantía la da Postgres, como pide ADR-0002.

### D4. Endpoints y estados

**Opciones para registrar:**
- **A. `POST /battles/{battleId}/rolls`:** la tirada cuelga de su batalla en la URL.
- **B. `POST /rolls`** con `battleId` en el cuerpo.

**Elegida: A.** Se lee como lo que es, una tirada de una batalla, y en la etapa 6 encaja `GET /battles/{battleId}/rolls`.

**Consulta:** `GET /rolls/{rollId}` devuelve la tirada con su estado. La ven su autor, los Moderadores y los Administradores; para los demás responde `404`, para no revelar que existe.

La evaluación no viene en esta respuesta: `evaluation` depende de `aura-rolls` (para sacar la tirada de pendiente), así que `aura-rolls` no puede leer `evaluation` sin un ciclo. La evaluación se consulta por un endpoint de `evaluation` en la tarea 8.

**Estados:** `PENDING`, `EVALUATED`, `IN_REVIEW` y `REJECTED`, con un `CHECK` en la tabla, como los roles. En esta tarea solo se crea `PENDING`; los otros los usa el `UPDATE` condicional de ADR-0005 en la tarea 8.

### D5. El aviso en el outbox

Esta tarea crea la tabla `outbox` y la función para publicar de `platform/queue/` (ADR-0005). El relay es la tarea 6.

**Opciones para el contenido del aviso `roll-registered`:**
- **A. Solo el id de la tirada:** el worker lee el texto por la interfaz pública de `aura-rolls`.
- **B. La tirada completa:** el worker no consulta nada, pero el texto del farmeador se copia en el outbox y en Redis.

**Elegida: A.** El texto queda en un solo lugar, Redis no guarda datos del farmeador, y el worker igual tiene que pasar por `aura-rolls` para el `UPDATE` condicional.

### D6. El test de los 500 ms (R1)

**Opciones:**
- **A. Un test de integración** que registra 200 tiradas contra Postgres real, en tandas concurrentes, y verifica que cada una tarda menos de 500 ms. Sin dependencias nuevas.
- **B. Una prueba de carga con una herramienta** como `autocannon`: más realista, pero es una dependencia nueva y no corre con `npm test`.

**Elegida: A.** Corre con el resto de los tests y alcanza para 200 por minuto. La prueba de picos (R2) se puede sumar en la etapa de convergencia.

### D7. Validaciones y registro

| Caso | Qué pasa |
|---|---|
| Descripción vacía o de más de 2000 caracteres, evidencia de más de 2000 | `400 INVALID_ROLL` |
| Sin `Idempotency-Key` o con una clave que no es un UUID | `400 INVALID_IDEMPOTENCY_KEY` |
| Sin el rol Farmeador (no habilitado, suspendido o revocado) | `403 FORBIDDEN` |
| La batalla no existe | `404 BATTLE_NOT_FOUND` |
| La batalla no está en curso | `409 BATTLE_NOT_ACTIVE` |
| El farmeador no participa en la batalla | `403 NOT_A_PARTICIPANT` |
| La misma `Idempotency-Key` con otro contenido | `409 IDEMPOTENCY_KEY_REUSED` |
| Redis o la IA caídos | Se registra igual: el registro solo escribe en Postgres |
| Registro correcto | Una entrada `ROLL_REGISTERED` en `operations`, con el farmeador y el `requestId`. Un pedido repetido no escribe otra |
| La descripción en los logs | No se registra: puede traer datos personales |

## Acuerdo

Guillermo eligió A en D1 a D6 y aprobó D7. Son detalles de implementación dentro de ADR-0001, ADR-0004 y ADR-0005, salvo el contrato de la API, que queda en esta feature. Se implementa:

- **Tabla `outbox`** y la función para publicar un aviso en `src/platform/queue/`, que se llama dentro de la transacción del módulo (ADR-0005).
- **Módulo `aura-rolls`** con su tabla `aura_rolls`: descripción, evidencia opcional como texto, estado (`PENDING`, `EVALUATED`, `IN_REVIEW`, `REJECTED`), farmeador, batalla, `Idempotency-Key` y fecha. Única por farmeador y clave. Sin claves foráneas hacia tablas de otros módulos.
- **`POST /battles/{battleId}/rolls`**, solo para el rol Farmeador, con el header `Idempotency-Key`. En una transacción: busca la clave, valida la batalla por el puerto, guarda la tirada, publica `roll-registered` con el id y registra `ROLL_REGISTERED`. Responde `201` con la tirada, o `200` con la misma si se repite.
- **`GET /rolls/{rollId}`** para su autor, los Moderadores y los Administradores. Para los demás, `404`.
- **Batallas simuladas:** el puerto de batallas tiene un adaptador en memoria con batallas de demo (una en curso y una finalizada) hasta que exista `battles`. Un seeder crea un farmeador de demo con el rol Farmeador, como lo haría `farmers`, para la colección de Bruno.
- **Pruebas:** tests unitarios del caso de uso y de la ruta con adaptadores en memoria; tests de integración del repositorio (tirada, aviso y operación juntos, y el pedido repetido) y el test de las 200 tiradas en menos de 500 ms cada una. En Bruno, la carpeta `bruno/aura-rolls/`.

## Tarea 11: datos de la demo y Bruno

La colección tiene que correr de punta a punta con los datos de la demo precargados (AGENTS.md, "Colección de API"), y la demo usa las dos IAs, cada una para lo suyo: Ollama evalúa las tiradas y el simulador muestra las fallas (`plan.md`, idea del equipo de `stage-4-ai-evaluation`). El worker usa una sola IA a la vez (`AI_PROVIDER`), y de ahí salen las dudas.

### D8. Cómo muestra la demo las fallas de la IA

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. El worker pasa al simulador para el tramo de las fallas | Un script de `npm` reinicia el worker de PM2 con `AI_PROVIDER=simulator`, y otro lo vuelve a Ollama. Con el simulador en cada modo se registra una tirada y se ve qué le pasa | Se ve el sistema reaccionando a cada falla: con la IA caída la tirada espera y se evalúa cuando vuelve, con baja confianza va a revisión (R8, F7) | El worker se reinicia en medio de la demo |
| B. El simulador solo por su API | Los requests de `bruno/simulators/ai/` muestran cada modo, y la caída de Ollama se muestra apagando su contenedor | No toca el worker | Las fallas del simulador no pasan por ninguna tirada: se ve que el simulador falla, no que el sistema lo aguanta |
| C. Dos workers, uno con cada IA | Un worker de Ollama y otro del simulador, levantados a la vez | No hay que reiniciar nada | Los dos consumen la misma cola y no se sabe cuál evalúa cada tirada. Separarlos pide otra cola solo para la demo |

**Elegida: A.** El simulador está para mostrar cómo responde el sistema a cada falla, y eso solo se ve si las tiradas pasan por él. El reinicio del worker es parte de la demo de R3: las tiradas no se pierden mientras tanto.

### D9. Cómo corre Bruno de punta a punta con las dos IAs

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Dos tramos en un solo comando | `npm run api-test` corre primero las carpetas con Ollama, después pasa el worker al simulador, corre la carpeta de las fallas y la moderación, y lo vuelve a Ollama | Un comando prueba todo, y el orden es el mismo que el del video | El script de `npm` maneja PM2, no solo Bruno |
| B. Dos comandos | `npm run api-test` corre lo de Ollama, y `npm run api-test:ai-failures` lo del simulador, que pide cambiar el worker a mano antes | Cada comando hace una sola cosa | Para probar todo hay que acordarse de tres pasos en orden |
| C. Todo con el simulador | Bruno corre siempre con el simulador, y Ollama se ve solo en vivo en el video | La colección corre rápido y sin la imagen de Ollama | La colección no prueba la IA de verdad |

**Elegida: A.** Es la forma de que "corre de punta a punta" sea un comando. El cambio de IA queda en un script con nombre, así se ve en el video igual que en la prueba.

### D10. De dónde salen las tiradas en revisión para la moderación

Hoy `bruno/moderation/` pone el mínimo de confianza en 1 para que Ollama mande dos tiradas a revisión, y después lo vuelve a su valor.

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Del simulador en baja confianza | La moderación pasa al tramo del simulador: se registran tiradas con el simulador en baja confianza, van a revisión y el moderador las clasifica y rechaza | Es el camino real de una tirada dudosa (F7, F17), y no toca el mínimo | La moderación depende del tramo del simulador |
| B. El mínimo en 1, como hoy | Sigue igual, con Ollama | Ya funciona | Si la corrida se corta en el medio, el mínimo queda en 1, y mezcla la demo del mínimo con la de la moderación |
| C. Precargadas por un seeder | Un seeder deja tiradas en revisión | No depende de ninguna IA | La colección no se puede correr dos veces, porque la primera corrida las modera. Además las tiradas nunca pasaron por la IA |

**Elegida: A.** Muestra en orden lo que pide F17: la IA duda y el moderador decide. El pendiente de dejar el mínimo en 1 desaparece.

### D11. Cómo se muestra el moderador que juega la batalla (D3 de `stage-4-moderation`)

Las batallas simuladas solo tienen al farmeador de demo.

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. El farmeador de demo también es moderador | En Bruno, el Administrador le asigna el rol Moderador al farmeador de demo (los roles se combinan, ADR-0004), y el farmeador intenta clasificar su propia tirada | El caso más claro de conflicto, sin cuentas nuevas | El farmeador de demo queda con un rol más en la base de desarrollo |
| B. Un moderador de demo que juega la batalla | Un seeder nuevo crea una cuenta con los roles Farmeador y Moderador, y se suma a la batalla en curso | Separa los papeles de cada cuenta | Una cuenta y un seeder más para un solo request |
| C. Solo con los tests | No se muestra en Bruno | Nada que agregar | No se ve en el video |

**Elegida: A.** Con un request se ve la regla en su caso más obvio: nadie modera su propia batalla. Asignar el rol dos veces no falla, así que la colección se puede volver a correr.

### Otros puntos

- **`get-roll` en `PENDING`:** con el worker andando, la tirada puede evaluarse antes de que llegue la consulta. La consulta acepta cualquier estado, y que el registro deja la tirada pendiente ya lo muestra `register-roll`.
- **Redis y el worker caídos:** Bruno no apaga contenedores ni procesos, así que esa parte se muestra en vivo en el video (ADR-0005, idea del equipo de `stage-4-roll-queue`). Queda escrita, paso a paso, en la documentación de la carpeta del tramo de fallas.
- **Orden de las carpetas:** primero lo que no depende de la IA (salud, simuladores, usuarios, roles), después las tiradas con Ollama y el mínimo de confianza, y al final el tramo del simulador con las fallas y la moderación.

### Acuerdo de la tarea 11

Guillermo eligió D8.A, D9.A, D10.A y D11.A.

- **Cambiar de IA (D8.A):** scripts de `npm` que reinician el worker de PM2 con el simulador y que lo vuelven a Ollama.
- **Un comando (D9.A):** `npm run api-test` corre las carpetas con Ollama, pasa el worker al simulador, corre el tramo de fallas y la moderación, y lo vuelve a Ollama, aunque algo falle en el medio.
- **Tramo de fallas:** una carpeta nueva de Bruno registra tiradas con el simulador en cada modo:
  - caído: la tirada queda pendiente y se evalúa al volver;
  - con demora: se evalúa igual;
  - con baja confianza: va a revisión;
  - rechazando: después de las respuestas inválidas va a revisión.
- **Moderación (D10.A):** `bruno/moderation/` pasa al tramo del simulador. Sus tiradas llegan a revisión por baja confianza, y deja de tocar el mínimo.
- **Su propia batalla (D11.A):** el Administrador le da el rol Moderador al farmeador de demo, y su intento de clasificar su tirada responde `403`.
- **`get-roll`:** acepta cualquier estado.

## Cambio (revisión de la entrega): cualquiera con login ve una tirada

La consulta de arriba ocultaba la tirada a quien no fuera su autor, un Moderador o un Administrador, pero el historial de F19 se la mostraba a cualquiera, con el motivo de sus impugnaciones, y el rival que impugna (F18) no podía leer la tirada. La letra no dice quién ve una tirada. Federico dio su criterio ("A menos que lo pida la letra, me parece bien que las tiradas las pueda ver cualquiera con login. lo mismo con las impugnacioknes", `criteria.md`, "Consultas y rankings") y eligió la opción A, sin ADR:

- `GET /rolls/{rollId}` responde la tirada a cualquiera con login, y `404` solo si no existe. Se van `canView` y `find-roll.ts`: la consulta es la lectura del repositorio.
- Las impugnaciones se ven en el historial de F19, con su motivo y su resolución. `GET /disputes` sigue siendo la bandeja del Moderador (opción B, descartada: abrirla mezcla una herramienta de trabajo con una consulta). La opción C, ocultar la descripción en el historial, iba contra el criterio y dejaba al rival sin leer lo que impugna.
- Bruno: el rival lee la tirada del farmeador de demo (`bruno/aura-rolls/get-roll-as-rival.bru`).
