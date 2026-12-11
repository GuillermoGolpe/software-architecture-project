# Feature: Simulador de IA

- **Etapa:** 4
- **Responsable:** Guillermo
- **Requisitos:** R3 (parte: la IA caída o lenta) y R8 (fallas y demoras externas, y baja confianza de la IA). Cubre la tarea 4 de `plan.md`, según ADR-0006.

## Idea del equipo

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   Permite mostrar y probar cómo se comporta el sistema cuando la IA falla, sin romper Ollama. Al terminar se puede elegir que la IA responda bien, rechace, demore, esté caída o responda con baja confianza, y ver qué hace el backend en cada caso.

2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   Un proceso aparte, como el simulador de autenticación, con su propio puerto y su script de `npm`. Recibe la tirada y las categorías ofrecidas y devuelve el mismo JSON que Ollama: categoría, impacto, magnitud, confianza, puntaje sugerido e `isConcreteAction`. El modo se elige en `.env` al arrancar y se cambia en ejecución con un endpoint de control. No guarda datos. El backend lo usa detrás del mismo puerto de IA que Ollama, con su propio adaptador HTTP (tarea 7).

3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Que quede trabado en un modo de falla después de la demo. Que el pedido llegue mal armado. Que la respuesta exitosa no respete el esquema y se confunda una falla del simulador con una de la IA.

4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Tests unitarios con `supertest`, uno por modo. En Bruno, una carpeta con la evaluación y el cambio de modo. En la demo se cambia el modo y se muestra la caída, la demora y la baja confianza, mientras Ollama evalúa las tiradas normales.

5. **¿Qué dudas o alternativas consideraron?**

   Si el simulador imita la API de Ollama o tiene su propio contrato, y cómo elige la categoría cuando responde bien.

## Revisión del agente

Revisada contra `requirements.md` (R3, R8), `criteria.md`, ADR-0003, ADR-0006 y el simulador de autenticación. Son detalles de implementación dentro de ADR-0006, salvo el contrato (D1), que es la integración con un servicio externo.

### D1. Contrato del simulador

**Opciones:**
- **A. Contrato propio:** `POST /evaluations` con `{ "text", "categories": [{ "name", "description" }] }`, que devuelve el JSON de ADR-0006. Ignora la rúbrica y el mensaje de sistema, que son cosa de Ollama.
- **B. Imitar la API de Ollama** (`POST /api/chat`): un mismo adaptador serviría para los dos, pero el simulador tendría que leer el prompt para encontrar la tirada y las categorías, y ADR-0006 ya fija un adaptador para cada uno.

**Elegida: A.** Respeta ADR-0006, que fija un adaptador para Ollama y otro para el simulador, y el simulador queda chico.

### D2. Cómo elige la categoría en modo `success`

**Opciones:**
- **A. Determinista según el texto:** un hash del texto elige una de las categorías ofrecidas y la magnitud. La misma tirada da siempre el mismo resultado, como pide R9 a la IA real. Confianza alta (0,9) e `isConcreteAction: true`.
- **B. Siempre la primera categoría**, con magnitud media. Más simple, pero todas las tiradas de la demo dan lo mismo.

**Elegida: A.** La misma tirada da siempre lo mismo y las tiradas de la demo dan resultados distintos, por pocas líneas más.

### D3. Modos

Los cinco comportamientos de `AGENTS.md`:
- `success`: responde el JSON del punto D2;
- `reject`: `422` con el formato de error de la API. Es un error que no se reintenta, así que el backend lo cuenta como respuesta inválida (ADR-0006);
- `delay`: responde bien después de una demora configurable. Muestra el timeout del backend;
- `down`: corta la conexión sin responder. Muestra los reintentos, el circuit breaker y la tirada esperando en la cola. La caída real se muestra apagando el proceso;
- `low-confidence`: igual que `success` pero con confianza 0,1, debajo de cualquier mínimo razonable. Muestra la tirada yendo a revisión.

No hay `duplicate`: la IA responde en la misma llamada (`AGENTS.md`).

**Opciones para elegir el modo:**
- **A. Un modo global**, como el simulador de autenticación: un solo modo para todos los pedidos, que se cambia con el endpoint de control.
- **B. Un modo por pedido**, según una marca en el texto de la tirada (por ejemplo, `[down]`): permite mezclar resultados en una misma corrida, pero mete datos de prueba en las tiradas y el backend tendría que dejarlos pasar.
- **C. Una secuencia de modos** que se consume pedido a pedido (por ejemplo, `down`, `down`, `success`): muestra un reintento que termina bien, pero es más difícil de seguir en la demo y nadie más en el repo lo usa.

**Elegida: A.** Los dos simuladores se usan igual, y los tests y la demo cambian el modo cuando lo necesitan.

**Opciones para la baja confianza:**
- **A. Un valor fijo de 0,1**, debajo de cualquier mínimo razonable.
- **B. Un valor configurable** en el endpoint de control: permite probar justo el borde del mínimo, pero suma un campo que solo usa un modo.

**Elegida: A.** El borde del mínimo se prueba con el adaptador en memoria, en los tests del worker.

### D4. Configuración, carpeta y control

**Opciones:**
- **A. Igual que el simulador de autenticación:** un proceso aparte en `src/simulators/ai/`, con su script de `npm`, su puerto y su modo inicial en `.env`, y el endpoint de control.
- **B. Dentro del proceso del backend**, en una ruta propia: no hay que levantar otro proceso, pero no se puede mostrar la caída apagándolo, y ADR-0003 pide que el backend hable con un simulador solo por HTTP.
- **C. Un solo proceso para todos los simuladores**: menos procesos que levantar, pero apagar uno apaga todos, y la demo de la caída de la IA tumbaría también la autenticación.

**Elegida: A.** Respeta ADR-0003 y ADR-0006, la caída se muestra de verdad, y todo el repo se usa igual. Queda así:

- Carpeta `src/simulators/ai/`, con las mismas reglas de `dependency-cruiser` que el de autenticación.
- `npm run ai-simulator`. Variables `AI_SIMULATOR_PORT` (3002), `AI_SIMULATOR_MODE` y `AI_SIMULATOR_DELAY_MS` en `.env.example`.
- `GET /health`, y `GET` y `PUT /control/mode` con `{ mode, delayMs }`, como el de autenticación. Al reiniciar vuelve al modo de `.env`, y la colección de la demo termina en `success`.
- Lo que comparten los dos simuladores (la lectura del modo, el endpoint de control, la demora y la caída) se extrae a un archivo común en `src/simulators/`, para no duplicarlo.

### D5. Qué puede salir mal, además de lo que anotaste

| Caso | Qué pasa |
|---|---|
| Pedido sin texto o sin categorías | `400`. No es un modo de falla, es un error del cliente |
| Modo o demora inválidos en el control | `400` |
| La respuesta de `success` no cumple el esquema | Un test verifica cada campo y que la categoría sea una de las ofrecidas |
| El texto de la tirada en los logs | No se registra: puede traer datos del farmeador |

## Acuerdo

Guillermo aprobó D1 a D5. Son detalles de implementación dentro de ADR-0006. Se implementa:

- **Proceso:** `src/simulators/ai/`, con `npm run ai-simulator` y las variables `AI_SIMULATOR_PORT`, `AI_SIMULATOR_MODE` y `AI_SIMULATOR_DELAY_MS`. No guarda datos.
- **Endpoints:**
  - `POST /evaluations` con `{ text, categories: [{ name, description }] }`;
  - `GET /health`;
  - `GET` y `PUT /control/mode` con `{ mode, delayMs }`.
- **Respuesta:** `{ category, impact, magnitude, confidence, suggestedScore, isConcreteAction }`, con `impact` en `positive` o `negative` y `magnitude` en `minor`, `medium`, `high` o `epic`. El adaptador de Ollama de la tarea 7 usa los mismos nombres.
- **En `success`:** un hash del texto elige la categoría entre las ofrecidas, el impacto y la magnitud. El puntaje sugerido sale de la magnitud y el impacto. Confianza 0,9 e `isConcreteAction: true`.
- **Modos:** `success`, `reject` (`422`), `delay`, `down` y `low-confidence` (confianza 0,1). El modo inicial sale de `.env`, y al reiniciar vuelve a él.
- **Código común:** la lectura del modo, el endpoint de control, la demora y la caída pasan a `src/simulators/` y los usan los dos simuladores.
- **Pruebas:** tests unitarios por modo, del esquema de la respuesta y de los pedidos inválidos. En Bruno, la carpeta `bruno/simulators/ai/`.
