# Feature: Pruebas de carga con k6

- **Etapa:** 9, en parte (línea Observabilidad, `feature/line-observability`)
- **Responsable:** Federico
- **Requisitos:** R2 (parte), R1, R8. Decisión de arquitectura: ADR-0009 (k6 manda sus métricas a Prometheus). Tarea 5 de `plan.md`.

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   Quiero mostrar las cargas que pide la letra en un principio.
2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   Quiero que la carga normal se haga con rampa hasta la carga, y despues un soak. tal vez una carga normal no tan prolongada para mostrar en la demo tambien. Quiero que el pico sea envuelto en carga normal. Quiero que k6 corra con npm run k6 o algo por el estilo, tal vez especificando que tipo de test quiero. Quiero que los scripts de k6 sean entendibles, legibles, y no envueltos en abstracciones innecesarias, usando principios de la documentacion de k6 basicos dado que estos tests no son algo sumamente complejo.
3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Muchas cosas pueden salir mal, en especial con los servicios externos, pero es justamente la razon por la cual realizamos estos tests.
4. **¿Cómo se prueba y cómo se muestra en la demo?**

   En la demo quiero verificar los umbrales que se piden en la letra.
5. **¿Qué dudas o alternativas consideraron?**

   Tengo dudas sobre el tiempo muerto de la demo esperando a que corra k6, se pueden hacer cortes en la demo?

## Revisión del agente

Qué falta o choca con `requirements.md`, `criteria.md` o los ADRs, y qué cambios sugiere, cada uno con su motivo.

Revisado contra `assignment.md` (R1, R2 y R8), `criteria.md` ("Seguridad y observabilidad" y "Atributos de calidad") y el ADR-0009.

1. **Las cargas de la letra, en números.** R1: "200 Tiradas de Aura por minuto" y "el registro inicial de una tirada deberá completarse en menos de 500 ms". R2: "hasta 50 veces la carga habitual durante períodos breves", o sea 10.000 tiradas por minuto (unas 167 por segundo), y "no deberán perderse tiradas aceptadas". Como la letra habla de tiradas por minuto y no de usuarios, conviene que k6 genere **tiradas por unidad de tiempo** (los executors de "arrival rate"), no un número fijo de usuarios virtuales: así la carga es la de la letra aunque el sistema responda más lento.
2. **Escenarios, como los describiste:**
   - **normal:** rampa hasta 200 por minuto y después sostenida (soak);
   - **normal corto para la demo:** la misma forma, en un par de minutos;
   - **pico:** carga normal, un salto breve a 10.000 por minuto y vuelta a la normal.

   Un script por escenario, y `npm run k6 -- <escenario>` (o un script por escenario) para elegirlo.
3. **Los umbrales que pide la letra, para que k6 los verifique solo:**
   - R1: el tiempo del registro bajo 500 ms. La letra no dice percentil, y el criterio del equipo dice "siempre". Un umbral sobre el máximo falla con un solo pedido lento (por ejemplo, el primero, que abre conexiones). Propongo **p(99) < 500 ms** como umbral, y mostrar también el máximo. Esto lo decidís vos.
   - R2: **todas las tiradas aceptadas**: el 100 % de los pedidos responde `201` (check con umbral `rate == 1`).
   - R2, "no se pierden": que el sistema tenga tantas tiradas registradas como las que k6 vio aceptar. Se compara al final el contador de k6 con `auramax_rolls_registered_total` de Prometheus. No hace falta esperar a que la IA las evalúe: en el pico se acumulan, y eso se ve en Grafana en las tiradas pendientes y en la cola.
4. **Simple, sin abstracciones**, como pediste: cada script con sus `options` (escenario y umbrales) y su función por defecto, como en la documentación de k6. Lo único compartido sería el login y el pedido de una tirada, que usan los tres scripts (la regla de no repetir código), en un archivo chico.
5. **Datos:** el Farmeador de demo y la batalla en curso que deja `npm run db:seed`. El login se hace una vez en `setup()`. El token dura 15 minutos (`AUTH_TOKEN_TTL_SECONDS=900`), así que el soak tiene que renovarlo o durar menos.
6. **Cómo se corre:** con la imagen de k6 en Docker Compose, con versión fija y detrás de un perfil `load`, con `network_mode: host` como Prometheus. Así nadie instala k6, y llega a la API y a Prometheus por `127.0.0.1`. Manda sus métricas por remote write al Prometheus del ADR-0009, y el panel "Carga de k6" del dashboard las muestra.
7. **Lo que puede saturarse, que es lo que se quiere ver:** el pool de Postgres de la API (`DATABASE_POOL_MAX=10`), la única instancia de la API en PM2 y la IA. Con Ollama, cada evaluación tarda unos 5 s, así que en el pico la cola crece por horas. Con el simulador de IA se vacía rápido. Para mostrar R2 conviene correr el pico con el simulador, y mostrar con Ollama solo que la cola crece sin perder tiradas.
8. **Dónde viven los scripts:** k6 corre JavaScript propio, con módulos `k6/http`, y no Node. Propongo una carpeta `load/` en la raíz, fuera del lint y de los tests de Jest, como `demo/`, y anotarlo en AGENTS.md.
9. **Sobre los cortes en la demo:** la letra pide un video de hasta 30 minutos, narrado, que muestre que todo funciona, y no prohíbe editarlo. Con el escenario corto y un corte en el medio, R2 entra en sus 2,5 minutos: se muestra cómo arranca k6, se corta, y se vuelve al final con el resultado de los umbrales y las gráficas de Grafana, que guardan toda la historia del pico. Conviene avisarlo en la narración ("adelantamos tres minutos").

## Acuerdo

Lo que se implementa, después de revisar la idea entre los dos. Si incluye una decisión de arquitectura, va el ADR.

Federico estuvo de acuerdo con la revisión. Se implementa:

1. **Scripts en `load/`**, fuera del lint y de Jest, como `demo/`: uno por escenario, legibles, con sus `options` y su función por defecto, como en la documentación de k6. Lo único compartido es el login y el pedido de una tirada, en `load/rolls.js`.
2. **Escenarios, que generan tiradas por minuto** (executor `ramping-arrival-rate`), sobre el registro de tiradas del Farmeador de demo en la batalla en curso del seed:
   - `normal`: rampa hasta 200 por minuto (R1) y después sostenida (soak);
   - `demo`: la misma forma, corta, para el video;
   - `spike`: carga normal, un salto breve a 10.000 por minuto (R2) y vuelta a la normal.
3. **Umbrales que verifica k6:**
   - R1: p99 del registro bajo 500 ms (decisión de Federico), mostrando también el máximo;
   - R2: el 100 % de los registros responde `201`;
   - R2, "no se pierden tiradas aceptadas": al final, las tiradas que k6 vio aceptar se comparan con el aumento de `auramax_rolls_registered_total` en Prometheus.
4. **Cómo se corre:** con `npm run k6 -- <escenario>`, usando la imagen de k6 en Docker Compose con versión fija, detrás del perfil `load` y con `network_mode: host`. Manda sus métricas a Prometheus por remote write, y el dashboard las muestra.
5. **Con Ollama, no con el simulador** (decisión de Federico): se quiere ver si las llamadas a la IA se acumulan. La cola y las tiradas pendientes de Grafana muestran cuánto. El simulador queda para comparar.
6. **El token** dura 15 minutos: cada usuario virtual de k6 vuelve a ingresar antes de que venza, así el soak puede durar más.

### Segunda parte: el pico sobre el flujo completo

Con las etapas 8 y 6 en `develop`, el pico mide el flujo completo, no solo el registro (`TODO.md`, etapa 9). Federico estuvo de acuerdo:

1. **"Termina en su evento".** Una tirada aceptada termina cuando la IA la resuelve: evaluada, a revisión o rechazada. Las evaluadas, además, terminan con su evento. Al final del pico, k6 espera hasta que no quede ninguna tirada esperando a la IA ni ningún aviso "tirada evaluada" esperando su evento. Después comprueba, con las métricas de R7 en Prometheus, dos cosas: que lo que resolvió la IA es al menos lo que k6 vio aceptar, y que los eventos creados son al menos las tiradas evaluadas. No hace falta tocar el backend.
2. **`WAIT_FOR_EVENTS_MINUTES`.** Los minutos que el final de la corrida espera a que se vacíe la cola, 0 por defecto. Con el simulador de IA, la cola se vacía en pocos minutos: `WAIT_FOR_EVENTS_MINUTES=15 npm run k6 -- spike.js` comprueba todo el flujo. Con Ollama en CPU, que evalúa unas pocas tiradas por minuto, vaciarla llevaría horas: se corre con 0, comprueba solo el registro, y Grafana muestra cómo crece la cola. Los umbrales del flujo completo solo se agregan cuando la variable es mayor que 0, y el límite del final de k6 (`teardownTimeout`) sale de la misma variable.
3. **Consultas durante el pico.** Un segundo escenario de `spike.js` consulta la batalla (`/ranking`, `/changes` y `/aura-moments`) diez veces por segundo mientras dura el pico. El umbral de R1 del registro se mantiene, así se ve si las consultas lo afectan. La letra no fija un tiempo para las consultas, así que solo se exige que respondan.

### Tercera parte: el worker espera al circuit breaker en lugar de gastar sus intentos

**El problema, medido.** En el pico con Ollama, la IA sobrecargada tardó más de 60 s en algunas llamadas, y con 3 fallas seguidas el circuit breaker de la IA se abrió por 30 s (`AI_OPEN_MS`). Con el breaker abierto, cada intento falla al instante. Los 5 intentos de BullMQ, con esperas de 2, 4, 8 y 16 s, se gastaron en unos 30 s, dentro de la ventana abierta: BullMQ sacó 7.275 jobs, y sus tiradas quedaron `PENDING` hasta el reenvío del relay, 15 minutos después (`OUTBOX_RESEND_AFTER_MS`). No se perdió ninguna (R2, F7), pero cualquier caída corta de la IA frenaba todo un cuarto de hora. Además, los jobs que giraban contra el breaker (unos 34.000 intentos en 5 minutos) cargaban Redis y Postgres, que comparten la máquina con la API: el registro de una tirada llegó a un p99 de 8 s (R1). El ADR-0006 suponía que "con el circuit abierto cada intento falla al instante, pero el backoff de BullMQ los espacia", y la medición lo contradice.

**Opciones** (`propose-decision`, con el `requirements-analyst`: F7, R2, R3, R4, R7, R8 y Second Chance, que usa el mismo worker):

- **A. Pausar el worker mientras el breaker está abierto.** El componente común de `platform/` dice cuánto le falta al breaker para volver a probar, y el consumidor de `platform/queue/` frena la cola ese tiempo (rate limit manual de BullMQ): el job vuelve a la cola sin gastar un intento. El breaker ya deja pasar una sola llamada de prueba, así que la IA no se satura al volver. Los 5 intentos quedan para las fallas reales, y el reenvío del relay, para los jobs que se pierdan en Redis.
- **B. Alargar el backoff para que supere `AI_OPEN_MS`.** Es solo configuración, pero sigue gastando intentos contra el breaker: en una caída de más de un minuto y poco, vuelve el reenvío de 15 minutos.
- **C. Demorar cada job por separado sin gastar intentos (`DelayedError`).** Las miles de tiradas se despiertan juntas cuando vence la espera, y vuelven a demorarse si el breaker sigue abierto.

Los intentos casi infinitos de BullMQ ya los rechazó el ADR-0005.

| Característica | A. Pausar el worker | B. Backoff más largo | C. Demorar cada job |
|---|---|---|---|
| Adecuación funcional | `+` La tirada se evalúa unos 30 s después de que vuelve la IA (F7) | `=` Sirve para caídas cortas; en las largas, 15 min | `+` Igual que A |
| Eficiencia de desempeño | `+` El worker no gira contra un breaker abierto, y el registro no compite con él (R1) | `=` Menos intentos inútiles, pero los hay | `−` Miles de jobs que se despiertan juntos |
| Compatibilidad | `=` Sin integraciones nuevas | `=` Sin integraciones nuevas | `=` Sin integraciones nuevas |
| Capacidad de interacción | `+` La demo de la IA caída se reanuda enseguida | `−` La demo sigue esperando 15 min en una caída larga | `+` Igual que A |
| Fiabilidad | `+` Los intentos quedan para las fallas reales; nada se pierde (R2) | `=` Nada se pierde, pero se recupera tarde | `+` Nada se pierde |
| Seguridad | `=` Sin cambios | `=` Sin cambios | `=` Sin cambios |
| Mantenibilidad | `−` Un mecanismo más en `platform/queue/`, con su test | `+` Solo un número en `.env` | `−` Un mecanismo más y más difícil de seguir |
| Flexibilidad | `+` Sirve para cualquier consumidor con breaker (R3) | `=` Ata el backoff al tiempo de la IA | `=` Igual que A, pero con más ruido |
| Protección (safety) | `=` Sin impacto | `=` Sin impacto | `=` Sin impacto |

**Elegida: A** (Federico). Es lo que pide el criterio, "las tiradas esperan en la cola hasta que vuelva", y gana fiabilidad y adecuación funcional a cambio de un poco de mantenibilidad. No lleva ADR, a decisión de Federico: siguen los tres niveles de reintento del ADR-0006 (punto 10) y no se tocan los módulos ni los contratos, pero cambia el reparto de casos entre el segundo y el tercero. Las caídas largas de la IA ya no las cubre el reenvío del outbox: las cubre la espera en la cola, y el reenvío queda para los jobs que se pierden en Redis. Un job frenado puede quedar en la cola más que `OUTBOX_RESEND_AFTER_MS`; si el relay lo reenvía, no se duplica, porque el id del job es el del aviso y BullMQ ignora el repetido (ADR-0005). Quedan desactualizadas dos cosas del ADR-0006 aceptado: que el reenvío cubre las caídas largas, y la frase de que con el breaker abierto el backoff de BullMQ espacia los intentos. Se explican en el documento de arquitectura. En la revisión de la entrega, Federico pidió además corregir el ADR-0006 para que describa la espera. La decisión no cambia: siguen los tres niveles de reintento.

**Cómo quedó.** `ExternalServiceUnavailableError` lleva `retryAfterMs` cuando el breaker está abierto (al menos 1 s, mientras corre la llamada de prueba). El consumidor de `platform/queue/consumer.ts`, ante ese error, llama a `queue.rateLimit` con ese tiempo y lanza `Worker.RateLimitError()`: BullMQ devuelve el job a la cola sin sumarle un intento. Deja un log `warn` con `circuitOpen`. Cualquier otro error sigue usando los intentos de BullMQ.

**Un intento descartado.** Antes de encontrar esta causa se probó limitar los hilos de CPU de Ollama (`num_thread`), con la mitad y con un cuarto de los hilos de la máquina, porque Ollama usaba 8 núcleos mientras la API estaba al 100 % de uno. El p99 del registro no mejoró (7,7 s y 8 s), así que no se agregó.
