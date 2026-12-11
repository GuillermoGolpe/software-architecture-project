# ADR-0009 - Métricas con Prometheus y Grafana: hechos en memoria de cada proceso y estados contados en Postgres

## Equipo

- Federico Vareika

## Fuerzas

- **R7** pide que haya "un dashboard o endpoint de métricas". Como mínimo tiene que mostrar: tiradas por minuto, tiempo de evaluación, tiradas pendientes, errores por servicio externo, eventos procesados, pagos pendientes y atraso de rankings.
- **El criterio del equipo** ("Seguridad y observabilidad", `criteria.md`) dice:
  - *"Quiero ver las metricas en grafana, consultando a prometheus"*, *"Sin login, solo monitoreo"* y *"Quiero que se puedan ver graficas en el tiempo"*.
  - Cada métrica se separa por tipo para poder graficar la diferencia entre ellos: *"que se registre en Prometheus cosas como 'tirada registrada', 'tirada aceptada', de tal manera que se pueda visualizar en la gráfica estos 'tipos' de forma separada, se pueda visualizar 'tiradas registradas - tiradas aceptadas'"*.
  - Las pruebas de carga se hacen con k6: *"quiero usar k6 para simular y testear distintos tipos de cargas"*.
- **R1:** registrar una tirada tarda menos de 500 ms, siempre según el criterio. Medir no puede sumar una escritura a ese camino.
- **R2:** en los picos de hasta 50 veces la carga normal, las tiradas pendientes y el atraso se tienen que ver mientras pasan, y la medición no puede convertirse en un cuello de botella.
- **R8:** las métricas son la evidencia de la demo de picos y fallas, y cada métrica necesita un test.
- **R3:** los errores por servicio externo (`ai`, `cna`, `auth` y `payments`) salen del componente de llamadas externas del ADR-0003, que ya registra el servicio, la duración y el resultado de cada llamada.
- **Varios procesos (ADR-0005):** el backend corre en tres procesos con PM2: `api` en modo cluster, `outbox-relay` y `evaluation-worker`. Una métrica en memoria de un proceso no ve la de los otros, y se pierde cuando el proceso se reinicia.
- **ADR-0001:** las métricas son de `platform/`, que no depende de ningún módulo. Lo que es del negocio (tiradas pendientes, pagos y rankings) lo aporta cada módulo.
- **ADR-0005** ya anticipaba que las tiradas pendientes se cuentan por el estado de la tirada, y que el tiempo de evaluación sale del `durationMs` del log del worker. Como Prometheus no lee logs, el tiempo se mide además con un histograma en el worker. El log sigue igual.
- **R6:** el acceso es por roles. Grafana sin login no lo rompe, porque solo lee métricas y no ejecuta ninguna operación del negocio.

**Requisitos relacionados:** R7, R1, R2, R3, R4, R6, R8, F6, F7, F17, F9, F10, F11, F12, F14, F15.

## Decisión

Nosotros haremos lo siguiente:

1. **Prometheus consulta las métricas y Grafana las grafica.** Los dos corren en Docker Compose con una versión fija de la imagen. La fuente de datos y el dashboard de Grafana viven en el repo como archivos y se cargan solos al levantar Grafana, así nada se configura a mano. Grafana entra sin login y en modo de solo lectura, porque es solo para monitoreo, y los puertos quedan en la máquina local.
2. **Una interfaz de métricas en `src/platform/metrics/`,** con dos adaptadores: uno con `prom-client` y otro en memoria para los tests unitarios, que así comprueban cada métrica sin Prometheus (R8). `platform/metrics/` es el único lugar que importa `prom-client`, y `dependency-cruiser` lo verifica, como hace con BullMQ y el ORM. Los módulos y los procesos solo usan la interfaz.
3. **Lo que pasa se mide en memoria del proceso donde pasa.** Cada métrica lleva una etiqueta de tipo, para que Grafana muestre cada tipo por separado y grafique la diferencia entre ellos:
   - las tiradas, con un contador por tipo: registrada (F6), evaluada y a revisión (F7), y moderada o rechazada por el Moderador (F17);
   - el tiempo de evaluación, con un histograma por tipo: la llamada a la IA, y el total desde el registro hasta el resultado de la IA. El total sale de la hora de registro que guarda la tirada, y no incluye la espera del Moderador. Esa espera tiene su propio tipo, desde que la tirada pasa a revisión hasta que se modera (F17);
   - las llamadas a servicios externos, con un contador por servicio y resultado, y un histograma de su duración. Lo registra el componente del ADR-0003, sin contar en cada adaptador.
4. **Lo que es un estado se cuenta en Postgres en el momento en que Prometheus consulta.** Las tiradas pendientes se separan entre las que esperan a la IA y las que esperan al Moderador. Cada módulo aporta su consulta por la interfaz de `platform/`, y el punto de entrada del proceso la registra, como ya hace con los avisos de la cola (ADR-0005). Un solo proceso expone los estados, para no contarlos dos veces: el `outbox-relay`, que corre una sola instancia.
5. **Cada proceso expone su `/metrics` en su propio puerto,** que Prometheus consulta. Cada instancia de la API en cluster, y cada worker que se sume (ADR-0005), usa el puerto base de su proceso más su número de instancia de PM2, y la configuración de Prometheus las lista.
6. **k6 genera la carga de las pruebas y de la demo,** con escenarios en el repo. Manda sus propias métricas al mismo Prometheus, así Grafana muestra en un solo dashboard la carga que entra y cómo responde el sistema.

## Justificación

Elegimos Prometheus y Grafana porque es lo que pide el criterio del equipo, y porque guardan la historia de cada métrica, así que las gráficas en el tiempo no hay que programarlas. El formato de Prometheus es un estándar: cualquier herramienta de monitoreo lo lee.

Separamos lo que pasa de lo que es un estado porque cada uno tiene una fuente natural distinta.
- **Lo que pasa** (una tirada registrada o una llamada a la IA) ocurre dentro de un proceso. Contarlo ahí cuesta sumar uno en memoria, que no agrega tiempo al registro de la tirada (R1) ni carga en el pico (R2). Si el proceso se reinicia, el contador vuelve a cero, pero las funciones de Prometheus para calcular tasas (como `rate`) detectan ese reinicio y la gráfica no se rompe.
- **Lo que es un estado** (cuántas tiradas esperan) ya está en Postgres, que es la garantía de los datos (ADR-0002). Contarlo en la base da el número exacto aunque un proceso se haya caído, que es lo que tiene que mostrar la demo del pico. Además, la consulta se hace solo cada vez que Prometheus pregunta, unas pocas veces por minuto, no en cada tirada.

Ponemos la interfaz en `platform/` porque medir no es una regla de negocio, como pasó con el outbox (ADR-0005) y con `operations` (ADR-0004). Así `platform/` no depende de ningún módulo: cada módulo le pasa su consulta. Elegimos el `outbox-relay` para exponer los estados porque corre una sola instancia. Si lo hiciera la API o el worker, que pueden tener varias, cada instancia devolvería el mismo número y Prometheus los sumaría.

Elegimos k6 porque lo pide el criterio, y porque al mandar sus métricas al mismo Prometheus, la demo de R2 se ve entera en Grafana: la carga que entra, las tiradas registradas contra las evaluadas, y las pendientes que suben y bajan.

### Impacto en los atributos de calidad (ISO/IEC 25010:2023)

| Característica | Efecto | Justificación |
|---|---|---|
| Adecuación funcional | + | Cubre el dashboard de R7 con gráficas en el tiempo, separadas por tipo, y deja lugar para las métricas de las etapas 5, 6 y 7. Las pendientes son exactas aunque se reinicie un proceso. |
| Eficiencia de desempeño | = | Los hechos cuestan un contador en memoria, que no toca los 500 ms del registro (R1). Los estados se cuentan con unas pocas consultas cada vez que Prometheus pregunta, no en cada tirada. |
| Compatibilidad | + | El formato de Prometheus es un estándar que lee cualquier herramienta de monitoreo. |
| Capacidad de interacción | + | Grafana muestra las gráficas listas, sin login y con el dashboard versionado en el repo. |
| Fiabilidad | + | Los estados salen de Postgres y sobreviven a la caída de cualquier proceso. Los contadores se reinician sin romper las tasas. Si Prometheus o Grafana se caen, el backend sigue funcionando: solo se pierde la medición de ese rato. |
| Seguridad | − | Suma una dependencia de producción (`prom-client`) y un Grafana sin login. Se mitiga dejando los puertos en la máquina local, sin datos personales ni tokens en las métricas, y revisando `prom-client` con `npm audit --omit=dev`. No rompe R6, porque Grafana solo lee métricas. |
| Mantenibilidad | − | Suma tres servicios (Prometheus, Grafana y k6), una dependencia y dos mecanismos para medir. Se compensa en parte porque cada mecanismo tiene un uso claro, `prom-client` queda encerrado en `platform/metrics/` y el adaptador en memoria deja probar cada métrica (R8). |
| Flexibilidad | − | Se sacrifica escalar sin tocar la configuración: cada instancia nueva de la API o del worker necesita su puerto en Prometheus. A cambio, cambiar de herramienta de monitoreo toca solo el adaptador de `platform/metrics/`. |
| Protección (safety) | = | Sin impacto. |

## Estado

Aceptada

## Consecuencias

- Se adoptó por: el dashboard de R7 con historia y tipos separados, sin agregar tiempo al registro de las tiradas (R1, R2).
- Se adoptó por: tiradas pendientes exactas en la demo del pico, aunque se reinicie el worker (R2, R8).
- Se adoptó por: errores por servicio externo medidos en un solo lugar, el componente del ADR-0003, que ya cubre a autenticación, CNA e IA y va a cubrir a pagos (R3).
- Se adoptó a pesar de: tres servicios más que levantar (Prometheus, Grafana y k6) y una dependencia nueva (`prom-client`).
- Se adoptó a pesar de: los contadores en memoria se pierden si un proceso se reinicia. Las tasas lo toleran, pero un total acumulado desde el arranque no es confiable. El total confiable de cada cosa está en Postgres.
- Se adoptó a pesar de: si el `outbox-relay` está caído, no hay métricas de estado hasta que vuelva. PM2 lo reinicia.
- Riesgo: con más instancias de la API o del worker hay que agregar sus puertos a Prometheus, o no se cuentan sus métricas.
- Riesgo: si alguna vez corren dos relays a la vez, por ejemplo uno levantado a mano (el outbox lo tolera, ADR-0005), los estados se exponen dos veces. El dashboard los combina con `max` y no con `sum`, para no contarlos dos veces.
- k6 manda sus métricas por remote write, así que Prometheus tiene que arrancar con el receptor de remote write habilitado.
- Se implementa en la etapa 9 (R7, R2, R8), que se adelanta en parte en la línea Observabilidad (`feature/line-observability`): Federico tomó esta decisión y la implementa: la interfaz, Prometheus, Grafana, k6 y las métricas de las tiradas, la evaluación y los servicios externos. El resto queda para la convergencia.
- Lo que viene después:
  - la etapa 5 registra los eventos procesados (F9, F10), sin contar los avisos duplicados que se descartan (R4);
  - la etapa 7, los pagos pendientes (F14, F15);
  - la etapa 6, el atraso de rankings (F11, F12). Los rankings se mantienen en la transacción del evento (ADR-0013), así que se mide como el tiempo que esperan los avisos "tirada evaluada" en el outbox (ADR-0014, `features/stage-6-ranking-lag.md`).
  - Todas usan la misma interfaz.

### Opción rechazada: todo en memoria de cada proceso

Cada proceso contaría también los estados, por ejemplo el worker con las tiradas pendientes. Es un solo mecanismo y es más simple. Se rechazó porque los estados dependerían de un proceso que puede reiniciarse o tener varias instancias: en la demo del pico, las pendientes podrían verse mal justo cuando más importan (R2, R8).

### Opción rechazada: todo desde Postgres

Un exportador leería todo de la base en cada consulta de Prometheus. Sobrevive a cualquier reinicio. Se rechazó porque, para medir los errores y la duración de las llamadas externas, habría que guardar cada llamada en una tabla nueva. Eso suma una escritura por llamada y consultas pesadas en el pico (R2), para medir algo técnico que no es un dato del negocio.

## Material de referencia

- Prometheus, tipos de métricas: <https://prometheus.io/docs/concepts/metric_types/>
- `prom-client`: <https://github.com/siimp/prom-client>
- Grafana, provisioning: <https://grafana.com/docs/grafana/latest/administration/provisioning/>
- k6, salida a Prometheus por remote write: <https://grafana.com/docs/k6/latest/results-output/real-time/prometheus-remote-write/>
- `patterns.md`: Hexagonal (la interfaz en `platform/` con un adaptador real y otro en memoria para los tests). Los estados se cuentan en Postgres con la consulta que da cada módulo dueño de su tabla, así que no es Shared Data: la base no integra a los módulos (ADR-0001).
- Plantilla basada en [ADR-template de Paulo Merson](https://github.com/pmerson/ADR-template/blob/master/ADR-template_es-ES.md).
