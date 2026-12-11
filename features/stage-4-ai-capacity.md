# Feature: Capacidad de la IA

- **Etapa:** 4 (continuación)
- **Responsable:** Guillermo
- **Requisitos:** R1 (200 tiradas por minuto en el registro; la evaluación sube su ritmo), R9 (se mantiene)

## Idea del equipo

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   Que la IA evalúe las tiradas al mismo ritmo que entran con la carga normal, 200 por minuto. Hoy con Ollama en CPU y un worker se evalúan unas 16 por minuto, y la cola crece sin parar.

2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   Sumar workers con PM2, que comparten la cola, y que Ollama atienda varios pedidos a la vez para que cada worker tenga su pedido en paralelo. No cambia nada de lo que se guarda.

3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Que aun con varios workers no llegue a 200 por minuto. Que con varios pedidos a la vez cada evaluación tarde más y se pase del timeout, y se abra el circuito.

4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Con k6 y la carga normal, mirando en Grafana que la cola de la IA no crezca. Con el test de consistencia, que la IA siga evaluando igual. En la demo se muestra la corrida de k6 con Grafana.

5. **¿Qué dudas o alternativas consideraron?**

   Usar la placa de video, que en principio descarto porque depende de los componentes de cada computadora. Usar un modelo más chico, pero el criterio dice que se cambia el modelo solo si no da buenos resultados, después de probarlo bien, y esto no es que no ande bien, es que no cumple con la velocidad esperada. No sé cuántos workers y pedidos a la vez hacen falta, ni si son estáticos o definimos una cantidad fija.

## Revisión del agente

Revisada contra `assignment.md`, `requirements.md` (R1, R2, R3, R4, R7, R9, F7), `criteria.md`, ADR-0003, ADR-0005, ADR-0006 y ADR-0009. La idea es la que ADR-0006 deja prevista en sus riesgos: "más workers con PM2 y pedidos en paralelo en Ollama (`OLLAMA_NUM_PARALLEL`)", medido con carga real.

### Mediciones

En esta máquina (12 núcleos para Docker, Ollama en CPU, `qwen2.5:7b`), con la cola llena de tiradas, contando las evaluaciones que guardó Postgres en 3 minutos después de cargar el modelo:

| Evaluaciones a la vez | Por minuto | Qué pasó |
|---|---|---|
| 1 (hoy) | 16 | Cada llamada tarda entre 4 y 5 s. |
| 2 | 25 | |
| 4 | 39 | Cada llamada tarda unos 6 s. |
| 8 | 0 | Cada llamada pasa los 60 s del timeout, se abre el circuito y no se evalúa nada. |

Con 4 a la vez el ritmo sube a más del doble, pero en CPU no llega a 200 por minuto: los pedidos en paralelo se reparten los mismos núcleos. Con 8 queda peor que con 1. Pasa el riesgo de la pregunta 3: con muchos pedidos a la vez, cada uno se pasa del timeout.

Con la placa de video (RTX 4060 de 8 GB, el modelo entra entero) y k6 con la carga normal durante 2,5 minutos (350 tiradas):

| Evaluaciones a la vez | Evaluadas | Pendientes al terminar |
|---|---|---|
| 1 | 234 | 116: la cola crece, unas 92 por minuto |
| 4 | 465, incluidas las 116 que habían quedado | 0: da abasto con 200 por minuto |

El registro sigue bajo 500 ms en los dos casos (p99 de 89 ms con 4 a la vez).

Con la configuración final de `.env` (4 a la vez) y k6 al mismo tiempo, en CPU se evaluaron 52 de 350 en 2,5 minutos, unas 20 por minuto: menos que las 39 con la cola llena y sin carga, porque la API, Postgres y k6 usan la misma CPU. Con la placa se evaluaron 401, incluidas 50 que esperaban, y la cola terminó en 0. En los dos casos se aceptaron las 350, con un p99 del registro de 85 ms en CPU y 25 ms con la placa.

Con un modelo más chico, `qwen2.5:3b` (1,9 GB), en CPU con 4 a la vez y la misma carga: evaluó 189 en casi 3 minutos, unas 66 por minuto, y la cola siguió creciendo. Además falla el test de consistencia: a "Llegué a diamante en el ranking de Valorant" le responde siempre "Competitiva, épica" en lugar de Gaming. Es el mismo error que se vio al elegir el modelo en la etapa 4 (D7 de `features/stage-4-ai-evaluation.md`), aun con la rúbrica nueva.

### El "decision model" de Federico

Federico probó otra forma de preguntar (rama `feature/spike-ai-decision-model`): en lugar de escribir un JSON, el modelo elige cuatro opciones de un símbolo cada una (por ejemplo `B 3 + Y`: categoría, magnitud, impacto y acción concreta), y la confianza sale de la probabilidad que el modelo le dio a cada opción, no de un número que escribe. Con sus tiradas de prueba midió unas 30 por minuto en CPU y unas 487 con la placa de video, de a una. Con varias a la vez no mejora, porque la respuesta es tan corta que casi todo el tiempo es leer el pedido, que ya usa la máquina entera.

Cambia el formato de la respuesta y cómo se calcula la confianza (ADR-0006, puntos 3 y 5), así que es una decisión aparte, con su ADR y el test de consistencia de nuevo.

### Lo que pide la letra

R1 dice: "Bajo carga normal se esperan 200 Tiradas de Aura por minuto. El registro inicial de una tirada deberá completarse en menos de 500 ms, sin incluir su procesamiento posterior." Las 200 por minuto son las que el sistema recibe: la cola es la táctica para que queden procesadas sin depender del tiempo de la IA.

Entonces R1 se cumple con el registro (p99 de 23 ms con k6, ninguna tirada perdida), y la evaluación no tiene que ir a 200 por minuto. Lo que sigue sube el ritmo de la evaluación con lo que ya se midió, sin cambiar la cola ni el modelo.

### D1. Dónde corre Ollama

**Opciones:**
- **A. En CPU, con 4 a la vez.** Unas 39 por minuto, y con la carga normal sostenida la cola crece sin perder tiradas (R2, ADR-0005). Anda en cualquier máquina.
- **B. En la placa de video, con 4 a la vez.** Da abasto con las 200 por minuto (medido: la cola queda en 0), pero necesita una placa NVIDIA en cada máquina que levanta el sistema.
- **C. El decision model de Federico.** Más rápido en CPU (unas 30 por minuto) y mucho más con la placa (unas 487), y la confianza deja de ser un número que inventa el modelo. Pero cambia los puntos 3 y 5 del ADR-0006, el adaptador, la rúbrica y el test de consistencia.

**Elegida: ninguna.** Guillermo propuso combinar A y B: CPU por defecto, y la placa de video si la máquina la tiene y se activa. Ollama usa la placa solo si el contenedor tiene acceso a ella. Un archivo de Compose aparte (`docker-compose.gpu.yml`) se la da, y cada uno lo activa una vez en su `.env` con `COMPOSE_FILE`. Sin activarlo, todo funciona como en A; con la placa, como en B. El decision model se descarta: cambia ADR-0006 y no hace falta para R1. El modelo más chico se descarta: no pasa el test de consistencia (R9).

### D2. Cómo se mandan varias evaluaciones a la vez

**Opciones:**
- **A. Más procesos del worker con PM2**, como dice la idea. Cada proceso tiene su circuit breaker, su pool de Postgres (ADR-0005) y su puerto de métricas, que hay que agregar a `prometheus.yml` o no se ve (ADR-0009).
- **B. Un worker que toma varias tiradas a la vez** (`EVALUATION_CONCURRENCY`, que ya existe en `.env`). El worker casi no usa CPU: espera la respuesta de Ollama. Un solo circuit breaker ve todas las fallas, y no hay puertos nuevos.

**Elegida: B.** Para Ollama es la misma carga, y es como se midió. Sumar procesos con PM2 sigue disponible para otra máquina, como dice el criterio, y no cambia nada del código.

### D3. Cuántas a la vez

**Opciones:**
- **A. Un número fijo en la configuración, 4**, el mismo en `EVALUATION_CONCURRENCY` y en `OLLAMA_NUM_PARALLEL`, con lo medido escrito en `.env.example` para ajustarlo en otra máquina.
- **B. Que el sistema lo ajuste solo** según cuánto tarda Ollama. No lo pide la letra, no está en `patterns.md` y es código nuevo que probar.

**Elegida: A.** 4 es lo que más rindió en CPU con margen sobre el timeout (con 8 se pasa), y con la placa es lo que da abasto. Los dos valores tienen que ir juntos: si el worker manda más pedidos de los que Ollama atiende a la vez, el resto espera en Ollama y puede pasarse del timeout.

### D4. Si lleva ADR

**Opciones:**
- **A. Un ADR nuevo que complementa al ADR-0006**, como decía `plan.md`. Registra cuánto da en CPU y con la placa, y la configuración elegida.
- **B. Sin ADR, como detalle dentro de ADR-0006.** Su riesgo de R1 ya dice que si la evaluación no da abasto "se ajusta sin cambiar esta decisión: más workers con PM2 y pedidos en paralelo en Ollama (`OLLAMA_NUM_PARALLEL`)". No cambia módulos, patrones, datos ni la integración con la IA: es un valor de `.env` y un archivo de Compose opcional. El archivo de la placa es una herramienta, que va en "Cómo trabajamos" de `AGENTS.md`.

**Elegida: B.** Es el ajuste que ADR-0006 ya previó, y no toma ninguna decisión de arquitectura nueva.

### Otros puntos

- **Consistencia (R9).** Con pedidos en paralelo, Ollama puede dar respuestas algo distintas para la misma tirada. Se corre el test de consistencia con 4 a la vez antes de cerrar.
- **Repetidos (R4).** Varias evaluaciones a la vez no duplican nada: el `UPDATE` condicional de ADR-0005 ya cubre que dos tomen la misma tirada.
- **`docker-compose.yml`.** Pasa `OLLAMA_NUM_PARALLEL` desde `.env`. El archivo de la placa (`docker-compose.gpu.yml`) solo le agrega la placa a Ollama, y se activa en `.env` con `COMPOSE_FILE=docker-compose.yml:docker-compose.gpu.yml`.
- **Docker Desktop en Windows** le pasa la placa NVIDIA al contenedor sin instalar nada más (probado en esta máquina).
- **Pruebas.** k6 con la carga normal y Grafana, con 4 a la vez: el registro sigue bajo 500 ms y el ritmo de evaluación sube. Un test de la configuración si cambia algún valor. En la demo se muestra la corrida de k6 con Grafana.

## Acuerdo

Guillermo no eligió ninguna opción de D1 y propuso combinar A y B. Eligió D2.B, D3.A y D4.B. Es un detalle de implementación dentro de ADR-0006, sin ADR nuevo. Se implementa:

- **Ollama en CPU por defecto, con la placa de video opcional:** `docker-compose.gpu.yml` le da la placa NVIDIA a Ollama, y cada uno lo activa una vez en su `.env` con `COMPOSE_FILE`. Sin activarlo, todo sigue en CPU.
- **4 evaluaciones a la vez:** `EVALUATION_CONCURRENCY=4` en el worker y `OLLAMA_NUM_PARALLEL=4` en Ollama, que `docker-compose.yml` toma de `.env`. `.env.example` explica que van juntos y cuánto rindió cada valor.
- **Un solo worker:** sin procesos nuevos en PM2 ni puertos nuevos en Prometheus.
- **Pruebas:** el test de consistencia con 4 a la vez (R9) y k6 con la carga normal en CPU y con la placa, mirando Grafana: el registro bajo 500 ms, ninguna tirada perdida y, con la placa, la cola en 0. Si cambia la validación de la configuración, su test.
- **Documentación:** una línea en "Cómo trabajamos" de `AGENTS.md` sobre la placa opcional y las 4 a la vez. `plan.md` y `stages.md` quedan con R1 cumplido por el registro.
