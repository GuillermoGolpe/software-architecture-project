# ADR-0005 - Outbox genérico en Postgres y cola en Redis con BullMQ

## Equipo

- Guillermo Golpe

## Fuerzas

- **Registrar sin esperar a la IA** (F6): "La recepción no depende de que la IA esté disponible." El registro inicial responde en menos de 500 ms, sin contar el procesamiento (R1).
- **No perder tiradas aceptadas** (R2), con picos breves de hasta 50 veces la carga normal, unas 167 tiradas por segundo. ADR-0002 fijó que una tirada se acepta recién después del commit.
- **Las demoras o fallas de la IA no hacen perder la tirada** (F7). Si la IA, Redis o un worker se caen, lo que no depende de ellos sigue funcionando (R3).
- **Un aviso repetido no duplica nada** (R4). El aviso de la cola puede llegar dos veces si se cae el relay o un worker a la mitad.
- **La tirada evaluada sigue el procesamiento** (F17, F9). La etapa 5 genera un solo evento por tirada, salvo el reprocesamiento de Second Chance (F9, F16), y conserva si la evaluación fue de la IA o de un moderador (R5).
- **Quién registró cada tirada** queda en `operations` (R6, ADR-0004).
- **Las métricas** de tiradas pendientes y tiempo de evaluación (R7).
- **ADR-0001:** la comunicación asincrónica entre módulos es "por eventos que se guardan de forma persistente", y el mecanismo se decide en la etapa 4. `platform/` guarda lo que no tiene reglas de negocio y no depende de los módulos. Cada tabla tiene un único dueño, las interfaces públicas pueden recibir la transacción en curso, y si la cola pasa a Redis este ADR tiene que resolver la atomicidad entre aceptar la tirada y encolarla.
- **ADR-0002:** las garantías contra duplicados las da Postgres, con actualizaciones condicionales. Queda abierto el riesgo de agotar las conexiones si cada proceso de PM2 abre su pool.
- **Criterio del equipo:**
  - "Para la cola prefiero Redis con BullMQ, porque ya trae los reintentos y el reparto entre workers, y le saca carga a Postgres";
  - "Para no perder tiradas si se cae Redis, la tirada y su aviso se guardan juntos en Postgres (outbox) y otro proceso los pasa a Redis";
  - "si hace falta se suman workers con PM2";
  - "Si está caída mucho tiempo las tiradas esperan en la cola hasta que vuelva";
  - "Si la tirada ya fue procesada, el segundo aviso se ignora".

**Requisitos relacionados:** F6, F7, F9, F17, R1, R2, R3, R4, R6, R7. Indirectamente, F10, F16 y R5, que consumen o reprocesan lo que publica esta pieza.

## Decisión

Nosotros haremos lo siguiente:

1. **Outbox genérico en `platform/`.** Una tabla `outbox`, de la que es dueño `platform/`, guarda cada aviso con su tipo, su contenido, cuándo se envió y cuándo se cerró. `platform/queue/` expone una función para publicar un aviso, que cada módulo llama dentro de su propia transacción. `platform/` mueve avisos pero no sabe qué significan: los tipos y su contenido los define cada módulo. Ningún módulo importa BullMQ, y `dependency-cruiser` lo verifica, como hace con el ORM (ADR-0002).
2. **Registrar una tirada es una sola transacción** que guarda la tirada como pendiente, su aviso en el outbox y la entrada de `operations` (ADR-0004). Se responde con el id después del commit, sin tocar Redis ni la IA.
3. **Un relay pasa los avisos a Redis.** Es un proceso aparte que consulta cada poco tiempo los avisos sin enviar con `FOR UPDATE SKIP LOCKED`, los agrega a BullMQ y los marca como enviados. Hay una cola de BullMQ por tipo de aviso, y el relay elige la cola según el tipo, así cada proceso recibe solo los avisos que atiende. El id del job es el id del aviso, que es un UUID como el resto de las tablas (BullMQ no acepta ids propios enteros). Un aviso que todavía no tiene consumidor, como "tirada evaluada" durante la etapa 4, espera en su cola hasta que exista, y los reenvíos no tienen efecto por el id del job.
4. **Un aviso lo cierra quien lo consume,** en la misma transacción en la que guarda su resultado. Si un aviso enviado sigue abierto después de un tiempo configurable, el relay lo vuelve a mandar. Un aviso cerrado no se reenvía nunca.
5. **Un job que agota sus intentos se borra de Redis** (`removeOnFail`), igual que un job completado (`removeOnComplete`), para que no se acumulen. Su aviso sigue abierto, así que el relay lo vuelve a mandar cuando vence el tiempo, como un job nuevo. Con la IA caída, la tirada sigue esperando y reintentando hasta que vuelva.
6. **Dos barreras contra un aviso repetido.**
   - BullMQ no agrega un job con un id que ya tiene, así que un reenvío no vuelve a llamar a la IA mientras el job esté en la cola.
   - La garantía es de Postgres. El estado de la tirada es de `aura-rolls`, y su interfaz pública ofrece sacarla de pendiente, con cualquier resultado (evaluada, a revisión o rechazada), solo si sigue pendiente. Es un `UPDATE` condicional que recibe la transacción en curso y devuelve si cambió algo. El worker de `evaluation` la llama primero, en la transacción en la que guarda la evaluación. Si no cambió nada, no guarda la evaluación ni publica "tirada evaluada", y cierra el aviso igual. Así la etapa 5 no recibe dos avisos de la misma tirada.
7. **La tirada evaluada se publica por el mismo outbox.** Al guardar la evaluación, sea de la IA o de un moderador, en la misma transacción se publica el aviso "tirada evaluada" con la tirada, la evaluación y quién la hizo. Quién lo consume y cómo lo deduplica lo decide la etapa 5.
8. **Tres procesos con PM2:** `api`, `outbox-relay` y `evaluation-worker`, cada uno con su punto de entrada en `src/`. Cada punto de entrada le registra a `platform/queue/` qué función de qué módulo atiende cada tipo de aviso, así `platform/` no depende de ningún módulo. La API puede correr en modo cluster, y se suman workers sin sumar servidores. El tamaño del pool de conexiones de cada proceso se configura en `.env`.
9. **Redis en Docker Compose,** con una versión fija de la imagen y persistencia AOF (`appendfsync everysec`) y `maxmemory-policy noeviction`, que pide BullMQ para que Redis no borre jobs por falta de memoria.

Cuántos intentos hace BullMQ, cada cuánto, y los timeouts y el circuit breaker de la llamada a la IA los decide ADR-0006, junto con la tolerancia a fallos del proveedor.

## Justificación

Elegimos Redis con BullMQ porque es lo que pide el criterio del equipo: trae los reintentos con backoff, los jobs demorados y el reparto entre workers, que con una cola en Postgres habría que escribir a mano. Postgres no se libra de la cola: cada aviso le cuesta un insert, la consulta y la marca del relay, y el cierre. Lo que se le saca son los bloqueos de los workers compitiendo por los jobs y la lógica de reintentos.

El outbox resuelve lo que ADR-0001 dejó para este ADR. Si la tirada se guardara en Postgres y después se encolara en Redis, una caída entre las dos cosas dejaría una tirada aceptada sin aviso, o un aviso de una tirada que no existe. Guardándolos en la misma transacción, la tirada y su aviso existen los dos o ninguno, y el registro no depende de que Redis esté levantado (F6, R3). Además, el registro solo hace inserts en Postgres, lo que lo mantiene dentro de los 500 ms (R1). El outbox y la cola van en `platform/` porque solo mueven avisos, sin reglas de negocio, que es lo que la regla 2 de ADR-0001 pone ahí. Es el mismo razonamiento que llevó `operations` a `platform/` en ADR-0004.

Cerramos el aviso cuando lo consume quien lo procesa, y no cuando llega a Redis, porque Redis no es la garantía. Con AOF cada segundo, una caída puede perder hasta un segundo de jobs ya marcados como enviados, y esas tiradas quedarían pendientes para siempre (R2). Con el cierre en la transacción del consumidor, un aviso que se perdió en Redis se reenvía. Es la táctica Event Forwarding de `patterns.md`: el mensaje se confirma después de procesarlo.

Borramos el job que agota sus intentos para que el reenvío use el mismo camino. Si BullMQ lo guardara, el relay lo agregaría de nuevo y BullMQ lo ignoraría por tener el mismo id, y la tirada no se evaluaría nunca. Así, un solo mecanismo cubre a Redis perdiendo datos y a la IA caída mucho tiempo, que es lo que pide el criterio: que las tiradas esperen hasta que vuelva y no vayan al moderador.

Reenviar avisos abiertos multiplicaría los jobs mientras la IA falla. Usar el id del aviso como id del job lo evita, porque BullMQ ignora el segundo. Esa barrera ahorra trabajo, pero no es la garantía: un job que ya terminó o que se borró no está en Redis. La garantía es el `UPDATE` condicional en Postgres, como decidió ADR-0002. El estado lo cambia `aura-rolls`, su dueño, por su interfaz pública y en la misma transacción que la evaluación (reglas 3 y 6 de ADR-0001). Cerramos el aviso aunque el `UPDATE` no cambie nada, porque si no se reenviaría para siempre.

Usamos el id del aviso y no el de la tirada porque el outbox es genérico: la etapa 5 también publica avisos, y no todos son de una tirada.

Publicamos la tirada evaluada por el mismo outbox para tener una sola forma de comunicar los módulos de manera asincrónica (regla 5 de ADR-0001). Si el puntaje falla, la evaluación ya quedó guardada y no se vuelve a llamar a la IA. La moderación publica igual que el worker, así que la etapa 5 recibe un solo tipo de aviso (F17).

`FOR UPDATE SKIP LOCKED` permite que corran dos relays sin mandar el mismo aviso a la vez, por ejemplo durante un reinicio de PM2.

Separamos los procesos para que la caída de uno no tire a los otros: si se cae el worker se siguen registrando tiradas, y si se cae el relay los avisos esperan en el outbox. Escalar los workers no suma relays ni instancias de la API.

Suposiciones:

- La etapa 5 consume el aviso "tirada evaluada" y lo cierra en su propia transacción. Si la etapa 5 lo resuelve distinto, se registra en un ADR nuevo que reemplaza esta parte.
- La letra no dice si el reprocesamiento de Second Chance vuelve a llamar a la IA o solo rehace el evento (F9, F16). Lo decide la etapa 8. Este ADR solo deja que se publique un aviso nuevo para la misma tirada. Como la tirada ya no está pendiente, el `UPDATE` condicional lo ignoraría: si la etapa 8 vuelve a llamar a la IA, necesita su propio cambio de estado.

### Impacto en los atributos de calidad (ISO/IEC 25010:2023)

| Característica | Efecto | Justificación |
|---|---|---|
| Adecuación funcional | + | Se registra sin depender de la IA (F6), y la tirada evaluada por la IA o por un moderador sigue el mismo camino (F7, F17). |
| Eficiencia de desempeño | + | El registro son solo inserts en Postgres, dentro de los 500 ms (R1). Los picos esperan en la cola y se suman workers (R2). Cuesta un proceso más, las consultas periódicas del relay y tres escrituras por aviso en Postgres (alta, marca de enviado y cierre). |
| Compatibilidad | = | Redis convive con Postgres en Docker Compose. Sin integraciones externas nuevas. |
| Capacidad de interacción | = | El farmeador recibe el id al instante y consulta el resultado después. Sin cambios para los demás roles. |
| Fiabilidad | + | No se pierden tiradas aunque se caigan Redis, el relay, un worker o la IA por mucho tiempo (R2, R3). Un aviso repetido no duplica la evaluación (R4). |
| Seguridad | − | Leve. BullMQ, PM2 y Redis suman superficie de ataque: dependencias de producción que pueden tener vulnerabilidades y un servicio más. Redis queda solo en la red local, y quién registró sigue en `operations`, en la misma transacción (R6). |
| Mantenibilidad | − | Suma Redis, BullMQ, PM2, el relay y dos barreras contra duplicados que hay que explicar. A cambio, una sola forma de publicar para todos los módulos. |
| Flexibilidad | + | Se escala sumando workers. Los módulos no conocen BullMQ, así que la cola se puede cambiar tocando solo `platform/queue/`. |
| Protección (safety) | = | Sin impacto. |

Se sacrifica algo de mantenibilidad y de seguridad, por las piezas nuevas, a cambio de fiabilidad y desempeño en el registro.

## Estado

Aceptada

## Consecuencias

- Se adoptó por: una tirada aceptada nunca se pierde, aunque Redis pierda datos (R2).
- Se adoptó por: el registro no depende de Redis ni de la IA (F6, R3).
- Se adoptó por: una sola forma de publicar avisos, que reusan la etapa 5 y las siguientes.
- Se adoptó por: con la IA caída las tiradas esperan y se reintentan solas, sin ir al moderador (criterio del equipo).
- Se adoptó a pesar de: la evaluación queda atrasada mientras la IA esté caída o en un pico. La letra no fija un atraso máximo.
- Se adoptó a pesar de: suma tres piezas de infraestructura (Redis, BullMQ y PM2) y un proceso más que mantener. BullMQ y PM2 están en las herramientas de `AGENTS.md`.
- Se adoptó a pesar de: `platform/` es dueño de otra tabla además de `operations` (ADR-0004). Tiene que seguir sin depender de los módulos.
- Se adoptó a pesar de: la tabla `outbox` crece con cada aviso. Se pueden borrar los avisos cerrados viejos, porque no son historia; si hace falta, se decide en la etapa 9.
- Riesgo: con Redis caído en un pico, el outbox crece en Postgres. Se mide en la etapa 9.
- Riesgo: tres procesos con su pool pueden agotar las conexiones de Postgres (ADR-0002). Se configura el tamaño de cada pool en `.env`.
- Riesgo: BullMQ y PM2 son dependencias de producción, y una vulnerabilidad en ellas o en lo que traen afecta al sistema. Se revisan con `npm audit --omit=dev`, y si no hay arreglo compatible se fuerza una versión segura con `overrides`, como dice `AGENTS.md`. PM2 corre sin root y sin el monitoreo remoto de pm2.io.
- Riesgo: si el tiempo para reenviar un aviso abierto es más corto que el ciclo completo de intentos de BullMQ, se reenvían avisos que se están procesando. No duplica nada, porque BullMQ ignora el id repetido, pero suma llamadas a Redis. Se configura más largo que ese ciclo. También marca cuánto espera una tirada después de que se borra su job.
- Riesgo: un aviso que no se puede procesar nunca, por un error en su handler o porque el modelo nunca contesta bien esa tirada, vuelve a la cola para siempre. Cada falla se registra con un log `error` con el id del aviso y la cantidad de intentos (R7). El caso de la respuesta inválida repetida lo trata ADR-0006.
- Contempla a futuro: la etapa 5 consume el aviso "tirada evaluada" (F9, F10). El reprocesamiento de Second Chance puede publicar un aviso nuevo (F16), y cómo se procesa lo decide la etapa 8. Las tiradas pendientes de R7 se cuentan por el estado de la tirada, y el tiempo de evaluación sale del `durationMs` del log del worker.
- Se implementa ahora (etapa 4): la tabla `outbox`, `platform/queue/`, el relay, la regla de `dependency-cruiser` para BullMQ, Redis en Docker Compose y los procesos de PM2 (tareas 3 y 6). El registro de tiradas publica su aviso (tarea 5). El worker marca la tirada con el `UPDATE` condicional y publica la tirada evaluada (tarea 8), y la moderación también la publica (tarea 10).

### Opción rechazada: cada módulo con su outbox

`aura-rolls` tendría su propia tabla de avisos y su relay. Cada módulo sería dueño de todo lo suyo, pero el mismo mecanismo se repetiría en cada módulo que publique, empezando por la etapa 5. Va contra "un problema, una forma de resolverlo".

### Opción rechazada: el estado de la tirada como outbox

Sin tabla aparte: el relay buscaría tiradas pendientes sin encolar. Ahorraba una tabla, pero solo servía para tiradas, y la etapa 5 necesitaría otro mecanismo.

### Opción rechazada: cerrar el aviso al pasarlo a Redis

Era lo más simple, pero dejaba la garantía en Redis. Con AOF cada segundo, una caída puede perder hasta un segundo de avisos ya marcados como enviados, y esas tiradas no se evaluarían nunca (R2).

### Opción rechazada: `LISTEN/NOTIFY` de Postgres

Postgres despertaría al relay en vez de que consulte cada tanto. Bajaba la latencia, pero si el relay está caído la notificación se pierde y hay que consultar igual. Sumaba un mecanismo sin sacar el otro.

### Opción rechazada: reintentar el job fallido desde el relay

En vez de borrar el job que agota sus intentos, el relay lo encontraría y le pediría a BullMQ que lo reintente. Funcionaba, pero sumaba un segundo camino para lo mismo que ya hace el reenvío del aviso.

### Opción rechazada: solo el `UPDATE` condicional

Una sola barrera, en Postgres. Pero al reenviar los avisos abiertos con la IA caída, se juntarían copias del mismo aviso en la cola y cada una llamaría a la IA.

### Opción rechazada: el id de la tirada como id del job

Frenaba los repetidos igual que el id del aviso, pero solo sirve para avisos de tiradas, y el outbox es genérico.

### Opción rechazada: la etapa 5 busca las tiradas evaluadas

Un proceso de `scoring` consultaría las tiradas evaluadas sin evento. No sumaba nada a la etapa 4, pero `scoring` leería una tabla de `aura-rolls`, y eso rompe la propiedad de tablas de ADR-0001.

### Opción rechazada: llamada directa a la etapa 5

El worker llamaría a la interfaz pública de `scoring` antes de confirmar. El evento quedaba en el mismo commit que la evaluación, pero si fallaba el puntaje se perdía la evaluación y se volvía a llamar a la IA, y ataba la etapa 4 a la 5.

### Opción rechazada: el relay dentro de la API o del worker

Ahorraba un proceso, pero sumar instancias de la API o workers sumaría relays, y la caída del relay tiraría al proceso que lo contiene.

## Material de referencia

- `features/stage-4-roll-queue.md`: la idea de Guillermo y la revisión del agente.
- `patterns.md`: Event-driven y Event Forwarding. Cada tipo de aviso va a una cola punto a punto, con consumidores que compiten por los jobs: no es publicador-suscriptor, porque ningún aviso se difunde a varios consumidores.
- Chris Richardson, [Pattern: Transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html).
- Documentación de BullMQ: [job ids](https://docs.bullmq.io/guide/jobs/job-ids) y [auto-removal of jobs](https://docs.bullmq.io/guide/queues/auto-removal-of-jobs).
- [Postgres: `SELECT ... FOR UPDATE SKIP LOCKED`](https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE).
- [Redis: persistencia AOF](https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/).
- Plantilla basada en [ADR-template de Paulo Merson](https://github.com/pmerson/ADR-template/blob/master/ADR-template_es-ES.md).
