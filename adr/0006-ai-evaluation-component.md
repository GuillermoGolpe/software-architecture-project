# ADR-0006 - Componente de evaluación con IA: rúbrica, puerto, mínimo de confianza y moderación

## Equipo

- Guillermo Golpe

## Fuerzas

- **Una evaluación estructurada** (F7): la IA devuelve "categoría, impacto (positivo o negativo), magnitud (Menor, Media, Alta o Épica), confianza y puntaje sugerido". El puntaje sugerido "se guarda pero no se usa". "Una descripción que no es una acción concreta puede rechazarse."
- **Baja confianza a revisión manual** (F7): "Si la confianza queda bajo el mínimo configurado, va a revisión manual." El mínimo es configuración del Administrador.
- **Moderación** (F17): "El Moderador clasifica (categoría, impacto, magnitud) o rechaza una tirada con baja confianza. Una vez clasificada, sigue el procesamiento normal."
- **Consistencia** (R9): "Un mecanismo para que el modelo evalúe de forma consistente (por ejemplo RAG, rúbricas en contexto largo o herramientas de acceso a datos, con datos sintéticos de ejemplo). Se recomiendan modelos locales con Ollama."
- **El proveedor no se controla y puede cambiar** (R3). Las demoras o fallas no hacen perder la tirada (F7).
- **Nada se duplica** (R4): un aviso repetido no reevalúa, y dos moderadores sobre la misma tirada no la clasifican dos veces.
- **Trazabilidad** (R5, R6, F19): la evaluación de la IA y la intervención del moderador se conservan, y queda quién moderó y quién cambió el mínimo.
- **Métricas y simulación** (R7, R8): tiempo de evaluación, errores de la IA, y un simulador que muestre éxito, rechazo, demora, caída y baja confianza (`AGENTS.md`).
- **ADR-0001:** la evaluación, la moderación y el umbral de confianza son de `evaluation`, y las categorías de `rules`. Cada servicio externo va detrás de un puerto del módulo que lo usa, con un adaptador real y uno simulado. El mecanismo de consistencia queda detrás del puerto.
- **ADR-0002:** la carrera entre dos moderadores se resuelve en la base. Las intervenciones del moderador son historia append-only.
- **ADR-0003:** las llamadas externas usan el componente de `platform/` con timeout, reintentos y circuit breaker. Reintenta solo cuando el servicio falla o no responde, no cuando responde.
- **ADR-0004:** acceso por rol en cada ruta, y `operations` en la misma transacción. Los cambios que hace el sistema solo no van a `operations`.
- **ADR-0005:** el worker saca la tirada de pendiente con un `UPDATE` condicional de `aura-rolls`, y publica "tirada evaluada" por el outbox. Un job que agota sus intentos se borra y el outbox lo reenvía. Deja para este ADR los intentos, el backoff y los timeouts.
- **Criterio del equipo:**
  - "en cada pedido le paso una rúbrica con las categorías, qué significa cada magnitud y algunas tiradas de ejemplo. La respuesta tiene que venir en un JSON fijo y con temperatura 0";
  - "La IA es Ollama local detrás de un puerto ... y el simulador usa el mismo puerto";
  - "Si la confianza que configura el administrador no llega al mínimo, la tirada va a revisión manual. Si la IA dice con confianza que no es una acción concreta, se rechaza sola";
  - "si dos agarran la misma gana el primero";
  - "Descarto RAG (base vectorial y embeddings) y APIs pagas";
  - "se valida la respuesta y si no sirve cuenta como falla de la IA";
  - "No quiero mandarle al moderador las que fallan por una caída".

**Requisitos relacionados:** F7, F17, F19, R3, R4, R5, R6, R7, R8, R9. Indirectamente, F8 (las categorías de `rules`), F9 y F10 (consumen la tirada evaluada), F16 (Second Chance) y F18 (impugnación).

## Decisión

Nosotros haremos lo siguiente:

1. **Rúbrica en contexto, sin RAG.** En cada pedido, `evaluation` le pasa a la IA las categorías, qué significa cada magnitud y tiradas de ejemplo sintéticas, con temperatura 0. La rúbrica va primero, como mensaje de sistema fijo, y la tirada al final, así Ollama reusa el prompt ya procesado entre pedidos. La descripción y la evidencia van como texto, separadas de las instrucciones y marcadas como datos del farmeador. La rúbrica es un archivo de `evaluation` con su versión, y cada evaluación guarda la versión de la rúbrica y las categorías que se le pasaron.
2. **Las categorías salen de un puerto de `evaluation`,** con su nombre y su descripción. En la etapa 4, un adaptador devuelve las categorías de la letra. En la etapa 7, otro adaptador las pide al `index.ts` de `rules`.
3. **Un JSON fijo.** La respuesta trae categoría, impacto, magnitud, confianza (de 0 a 1), puntaje sugerido e `isConcreteAction`. Se le pasa el esquema a Ollama (`format`) y además se valida con un esquema de Zod de `evaluation`, del que sale también ese `format` (`AGENTS.md`, "Herramientas"). Una respuesta que no cumple el esquema, o una categoría que no está en la lista, es una respuesta inválida. Si la IA rechaza el pedido con un error que no se reintenta (ADR-0003), el adaptador lo trata también como respuesta inválida. Es lo que muestra el modo "rechazo" del simulador.
4. **Un puerto de IA en `evaluation`** con tres adaptadores: Ollama, el simulador por HTTP y uno en memoria para los tests unitarios. Cuál se usa se elige por configuración. El adaptador llama a la IA a través del componente de `platform/` (ADR-0003).
5. **El mínimo de confianza es una fila de configuración de `evaluation`.** El Administrador lo cambia por un endpoint, y el cambio va a `operations`. El worker aplica el mínimo vigente al evaluar, y cada evaluación guarda el mínimo que se le aplicó.
6. **Qué pasa con cada respuesta válida:**
   - confianza bajo el mínimo: la tirada pasa a revisión manual;
   - `isConcreteAction` en falso, con confianza suficiente: se rechaza sola;
   - el resto: queda evaluada y se publica "tirada evaluada".

   En los tres casos la tirada sale de pendiente con el `UPDATE` condicional de ADR-0005, y en la misma transacción se guarda la evaluación y se cierra el aviso del outbox. Lo mismo pasa cuando llega al límite de respuestas inválidas del punto 7. Solo publica "tirada evaluada" la tirada que queda clasificada, porque las rechazadas no generan puntaje.
7. **La respuesta inválida se reintenta, con un límite chico.** Cuenta como falla de la IA y el worker la devuelve a BullMQ. Como con temperatura 0 el mismo pedido da casi siempre la misma respuesta, el reintento le agrega a la IA el error de validación de la respuesta anterior. Cada respuesta inválida se guarda como una fila append-only de `evaluation`, en su propia transacción y antes de devolverle la falla a BullMQ. La cuenta sale de esas filas, no de los intentos de BullMQ, que vuelven a cero cuando el outbox reenvía el aviso. Al llegar a un máximo configurable (en `.env`, por defecto 2), la tirada pasa a revisión manual. Las caídas y los timeouts no cuentan, así que una tirada con la IA caída nunca llega al moderador por eso.
8. **Gana el primer moderador.** El moderador ve las tiradas a revisión y las clasifica o las rechaza. La decisión cambia el estado solo si la tirada sigue a revisión, con un `UPDATE` condicional de la interfaz de `aura-rolls`. Si no cambia nada, responde `409` y no guarda nada. Si cambia, en la misma transacción guarda la intervención, la registra en `operations`, y si clasificó publica "tirada evaluada".
9. **La historia no se pisa.** Las evaluaciones de la IA y las intervenciones de los moderadores son tablas append-only de `evaluation` (ADR-0002). La tabla de evaluaciones admite más de una por tirada, para no trabar el reprocesamiento de Second Chance (etapa 8).
10. **Tres niveles de reintento, cada uno para un caso:**
    - el componente de `platform/`: un timeout por llamada, uno o dos reintentos rápidos ante un error suelto, y el circuit breaker;
    - BullMQ: pocos intentos con backoff exponencial, para las fallas sueltas que el componente no resolvió. Con el circuit breaker abierto, el consumidor frena la cola el tiempo que falta para la llamada de prueba y devuelve el job sin gastarle un intento: las caídas largas de la IA las cubre esa espera en la cola (`features/stage-9-load-tests.md`);
    - el reenvío del outbox (ADR-0005): los jobs que se pierden en Redis. Si el relay reenvía un job que sigue esperando, no se duplica, porque el id del job es el del aviso.

    Todos los tiempos van en `.env`, y el tiempo de reenvío del outbox es más largo que el ciclo completo de BullMQ.
11. **Endpoints:**
    - `PUT /evaluation/confidence-threshold`, para el Administrador;
    - `GET /moderation/rolls`, la lista de tiradas a revisión, para el Moderador. La descripción y la evidencia las pide `evaluation` por la interfaz de `aura-rolls`, sin leer su tabla (ADR-0001);
    - `POST /moderation/rolls/{id}/classification` y `POST /moderation/rolls/{id}/rejection`, para el Moderador.

## Justificación

Elegimos la rúbrica en contexto porque es una de las opciones que da R9 y no suma infraestructura: RAG necesitaría una base vectorial y embeddings, que el criterio descarta. Con pocas categorías y pocos ejemplos, la rúbrica entra entera en el pedido. Temperatura 0 y un esquema fijo reducen la variación entre corridas, que es lo que pide R9. Guardar la versión de la rúbrica permite explicar después con qué reglas se evaluó cada tirada (F19).

Las categorías salen por un puerto porque son de `rules` (ADR-0001) y las gestiona el Administrador, pero `rules` llega en la etapa 7. Con el puerto, la etapa 4 funciona con las categorías de la letra y en la etapa 7 se cambia solo el adaptador, sin tirar nada (regla 4).

Un campo propio para "no es una acción concreta" separa qué es la tirada de si cuenta. Si fuera una categoría, se mezclaría una regla del sistema con las categorías que gestiona el Administrador. Validamos la respuesta aunque Ollama ya limite el formato, porque un modelo chico puede igual devolver valores fuera de rango o una categoría que no existe, y porque el simulador y un proveedor futuro no tienen por qué respetar el esquema. Se valida con Zod, la misma librería que valida todas las entradas del sistema (`features/stage-9-zod.md`), así la respuesta de la IA se valida igual que el resto.

El puerto de IA con el adaptador de Ollama y el del simulador permite cambiar de proveedor escribiendo otro adaptador (R3) y mostrar las fallas sin romper Ollama (R8). Es lo que ADR-0001 y ADR-0003 hicieron con la autenticación.

El mínimo de confianza es una sola fila porque la letra pide que se configure, no que se versione. El historial de cambios queda en `operations`, y cada evaluación guarda el mínimo que usó, que es lo que hace falta para explicarla (F19).

El límite de respuestas inválidas se aparta del criterio en un solo punto. El criterio dice que una respuesta inválida cuenta como falla, y con ADR-0005 eso es reintentar para siempre: una tirada que el modelo nunca contesta bien quedaría en un bucle, gastando llamadas, y nadie la vería. Una respuesta inválida no es una caída, porque esperar no la arregla. Con temperatura 0, repetir el mismo pedido tampoco la arregla, por eso el reintento le pasa a la IA qué estuvo mal, y el límite es chico. Después, la tirada va al moderador. Las caídas siguen sin ir al moderador, como pide el criterio. La cuenta va en Postgres porque es lo único que sobrevive al reenvío del outbox.

Para el primer moderador usamos la misma barrera que el worker: un `UPDATE` condicional en Postgres, como decidió ADR-0002. Es una sola forma de resolver la misma carrera, y no hace falta reservar tiradas ni liberar reservas colgadas.

Los tres niveles de reintento reusan lo que ya existe. El componente de `platform/` (ADR-0003) cubre los errores sueltos sin esperar a BullMQ. Una respuesta inválida no la reintenta el componente, porque la IA sí respondió: la reintenta BullMQ, más tarde. BullMQ cubre las fallas sueltas con un backoff que crece, sin intentos infinitos. Con el circuit abierto, cada intento fallaría al instante: la primera versión de este ADR suponía que el backoff de BullMQ los espaciaba y que el reenvío del outbox cubría las caídas largas. La prueba de carga de la etapa 9 lo desmintió: en el pico, con la IA sobrecargada y el circuit abierto, los jobs agotaron sus intentos en unos 30 s, sus tiradas esperaron 15 minutos al reenvío y el giro de la cola llevó el p99 del registro a 8 s. Por eso, con el circuit abierto, la cola espera sin gastar intentos, y las tiradas vuelven a evaluarse apenas la IA responde. El reenvío del outbox queda para los jobs que Redis pierde.

### Impacto en los atributos de calidad (ISO/IEC 25010:2023)

| Característica | Efecto | Justificación |
|---|---|---|
| Adecuación funcional | + | Evaluación estructurada, revisión manual con baja confianza, rechazo automático y moderación (F7, F17), y evaluaciones consistentes con la rúbrica, los ejemplos y la temperatura 0 (R9). |
| Eficiencia de desempeño | − | Cada pedido lleva la rúbrica entera, que alarga la llamada a la IA, aunque Ollama reusa la parte fija. Con Ollama local quizás no se llegue a 200 evaluaciones por minuto (R1). El registro no se ve afectado (ADR-0005). |
| Compatibilidad | = | Se integra con la API HTTP de Ollama. Sin otras integraciones. |
| Capacidad de interacción | + | El moderador ve solo las de baja confianza o las que el modelo no pudo responder, y un `409` claro si otro ganó. |
| Fiabilidad | + | Las fallas de la IA no pierden la tirada, y una respuesta inválida no deja un bucle eterno (F7, R3). |
| Seguridad | = | Acceso por rol, quién moderó y quién cambió el mínimo en `operations` (R6), y la historia no se modifica (R5). En contra, el texto del farmeador llega al modelo y puede intentar manipular la evaluación. Se mitiga, pero no se elimina. |
| Mantenibilidad | + | La rúbrica es un archivo con versión, y los tres adaptadores permiten probar sin Ollama. A cambio, hay tres niveles de reintento que configurar juntos. |
| Flexibilidad | + | El proveedor de IA se cambia escribiendo otro adaptador (R3), y las categorías pasan a `rules` en la etapa 7 cambiando solo un adaptador. |
| Protección (safety) | = | Sin impacto. |

Se sacrifica algo de desempeño en la evaluación, por la rúbrica en cada pedido, a cambio de consistencia sin infraestructura nueva.

## Estado

Aceptada

## Consecuencias

- Se adoptó por: la IA evalúa siempre con las mismas reglas, y cada evaluación dice con qué rúbrica y qué mínimo se hizo (R9, F19).
- Se adoptó por: cambiar de proveedor es escribir otro adaptador (R3).
- Se adoptó por: las caídas de la IA no llegan al moderador, y las respuestas que el modelo nunca arma bien sí.
- Se adoptó por: dos moderadores no clasifican la misma tirada, con la misma barrera que el worker (R4).
- Se adoptó a pesar de: la rúbrica en cada pedido alarga cada llamada.
- Se adoptó a pesar de: el límite de respuestas inválidas se aparta del criterio, que decía que siempre cuentan como falla.
- Se adoptó a pesar de: la consistencia depende del modelo. Si un modelo chico no la logra, hay que cambiar de modelo o ajustar la rúbrica.
- Riesgo: si el mínimo es muy alto, a los moderadores les llegan demasiadas tiradas. Se prueba con el test de consistencia y en la demo.
- Riesgo: con Ollama local, las evaluaciones pueden ir más lento que las 200 tiradas por minuto, y el atraso crece aun sin picos. Se ajusta sin cambiar esta decisión: más workers con PM2 y pedidos en paralelo en Ollama (`OLLAMA_NUM_PARALLEL`), o un modelo más chico. Se mide en la etapa 9.
- Riesgo: la descripción del farmeador puede intentar manipular al modelo, por ejemplo pidiéndole una magnitud Épica. Se mitiga separando el texto del farmeador de las instrucciones y avisándole al modelo que es un dato, y el esquema limita los valores posibles. No se puede eliminar del todo: una tirada sospechosa se puede impugnar (F18).
- Riesgo: la confianza la informa el propio modelo, sin calibrar. Un modelo chico puede devolver siempre valores altos, y entonces el mínimo no filtra nada. Se prueba con las tiradas de ejemplo antes de fijar el mínimo.
- Riesgo: la primera llamada a Ollama carga el modelo y puede tardar mucho. El timeout por llamada lo tiene en cuenta, o Ollama mantiene el modelo cargado (`keep_alive`), para que el circuito no se abra al arrancar.
- Riesgo: el circuit breaker está en memoria de cada proceso, así que con varios workers cada uno abre su circuito por separado. Alcanza para no saturar a la IA, porque cada worker deja de llamar al abrirse el suyo.
- Contempla a futuro: el adaptador de categorías de `rules` (etapa 7). Varias evaluaciones por tirada para Second Chance (etapa 8). La etapa 5 consume "tirada evaluada" con la evaluación o la intervención del moderador (F9, R5).
- Se implementa ahora (etapa 4): el puerto de IA con sus tres adaptadores, la rúbrica y el esquema (tarea 7), el worker con la validación, el límite y los resultados (tarea 8), el mínimo de confianza (tarea 9), la moderación (tarea 10) y el simulador (tarea 4). El test de consistencia manda la misma tirada varias veces a Ollama y verifica que da la misma categoría y magnitud.

### Opción rechazada: RAG

Una base vectorial con tiradas de ejemplo y embeddings, para pasarle a la IA solo las más parecidas. Escala a muchos ejemplos, pero suma infraestructura que el criterio descarta, y con pocas categorías la rúbrica entra entera en el pedido.

### Opción rechazada: "no concreta" como categoría

Sin campos nuevos, pero mezcla una regla del sistema con las categorías que gestiona el Administrador en `rules`.

### Opción rechazada: sin rechazo automático

Todo lo dudoso iría al moderador. Era más simple, pero el criterio pide que lo que no es una acción concreta se rechace solo.

### Opción rechazada: categorías fijas en el código

Lo más simple en la etapa 4, pero choca con ADR-0001 y con que el Administrador las gestione, y habría que reescribirlo en la etapa 7.

### Opción rechazada: `evaluation` dueño de las categorías

Evitaba depender de `rules`, pero cambiaba la tabla de módulos de ADR-0001 y le sacaba una pieza a la etapa 7.

### Opción rechazada: el mínimo de confianza versionado

Cada cambio sería una fila nueva. Daba el historial en la tabla, pero es más de lo que pide la letra: el historial ya está en `operations` y cada evaluación guarda su mínimo.

### Opción rechazada: el mínimo de confianza en `.env`

Lo más simple, pero el Administrador no lo podría cambiar (F7).

### Opción rechazada: reintentar la respuesta inválida para siempre

Era lo que dice el criterio al pie de la letra, pero una tirada que el modelo nunca contesta bien no se evaluaría nunca.

### Opción rechazada: rechazar después de varias respuestas inválidas

Cortaba el bucle sin cargar al moderador, pero rechazaba una tirada que quizás era válida, por culpa del modelo.

### Opción rechazada: reservar la tirada antes de moderar

Evitaba que dos moderadores trabajen sobre la misma, pero sumaba estados y había que liberar las reservas colgadas.

### Opción rechazada: solo BullMQ para los reintentos

Un nivel menos, pero no reusaba los reintentos del componente, como piden ADR-0003 y el criterio.

### Opción rechazada: BullMQ con intentos casi infinitos

Las caídas largas las manejaría BullMQ gastando intentos contra el circuit abierto. Con el circuit abierto, la cola espera sin gastarlos (punto 10), y el reenvío del outbox cubre los jobs que se pierden, así que no hace falta.

## Material de referencia

- `features/stage-4-ai-evaluation.md`: la idea de Guillermo y la revisión del agente.
- `patterns.md`: Hexagonal, Circuit breaker y Forward Error Recovery.
- [Ollama: structured outputs](https://ollama.com/blog/structured-outputs) y [API, parámetro `format`](https://github.com/ollama/ollama/blob/main/docs/api.md).
- Documentación de BullMQ: [retrying failing jobs](https://docs.bullmq.io/guide/retrying-failing-jobs).
- [OWASP: LLM01 Prompt Injection](https://genai.owasp.org/llmrisk/llm01-prompt-injection/).
- Michael T. Nygard, *Release It!*, 2.ª ed., capítulo 5 ("Stability Patterns").
- Plantilla basada en [ADR-template de Paulo Merson](https://github.com/pmerson/ADR-template/blob/master/ADR-template_es-ES.md).
