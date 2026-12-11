# ADR-0001 - Monolito modular por dominio con hexagonal liviano en cada módulo

## Equipo

- Federico Vareika

## Fuerzas

- **Todos los requisitos necesitan un dueño claro.** Los funcionales (F1 a F19) cubren dominios distintos: usuarios, habilitación ante la CNA, batallas, tiradas, evaluación con IA, reglas, puntaje, Skills, rankings e impugnaciones. Si un requisito no tiene un módulo responsable, su lógica termina repartida.
- **Hay servicios externos que no controlamos** (R3): IA, CNA, autenticación y pagos. Si uno cae, lo que no depende de él tiene que seguir funcionando. Además, el proveedor de IA y la pasarela de pagos pueden cambiar.
- **Las fallas externas tienen que poder simularse** (R8): éxito, rechazo, demora, caída y respuesta duplicada, para cada servicio externo.
- **La recepción de una tirada no puede esperar a la IA** (F6, R1: menos de 500 ms) y no se pueden perder tiradas aceptadas en picos de 50 veces la carga normal (R2). La evaluación tiene que poder desacoplarse de la recepción.
- **Hay operaciones que cruzan módulos y tienen que ser atómicas e idempotentes:**
  - generar el evento, aplicar el puntaje y consumir la Skill (F9, F10, F16, R4);
  - aceptar la tirada y encolarla (F6, R2);
  - confirmar el pago y entregar la Skill (F15, R4).
- **La trazabilidad cruza módulos** (R5, F19): tirada, evaluación o intervención del Moderador, versión de reglas, Skills y evento.
- **El equipo pide una arquitectura mínima, con una sola base (Postgres) y asincronía solo donde hace falta.** Como riesgo principal señala que fallen los servicios externos (`criteria.md`). Para esta pieza agrega que no quede claro qué módulo es responsable de cada cosa, dónde vive el dominio, y que aparezcan dependencias circulares (`features/stage-0-architecture-style.md`).
- **Tres integrantes trabajan en paralelo**, cada uno con su agente de IA, y necesitan límites que eviten pisarse.

**Requisitos relacionados:** F1 a F19, R1 a R9.

## Decisión

Nosotros organizaremos el backend como un **monolito modular**: una sola unidad desplegable, dividida en módulos por dominio. Cada módulo usa por dentro una versión liviana de **puertos y adaptadores (hexagonal)**.

**Módulos y sus requisitos:**

| Módulo | Requisitos | Adaptadores externos |
|---|---|---|
| `users` | F1, R6 | autenticación |
| `farmers` | F2, F3 | CNA |
| `battles` | F4, F5 | |
| `aura-rolls` | F6 | |
| `evaluation` | F7, F17 | IA |
| `rules` | F8 | |
| `scoring` | F9, F10, F18 | |
| `skills` | F13, F14, F15, F16 | pagos |
| `rankings` | F11, F12, F19 | |

La configuración del Administrador queda en el módulo dueño de cada dato: el umbral de confianza (F7) en `evaluation` y las categorías en `rules`.

**Estructura de cada módulo:**

```
src/modules/<módulo>/
  index.ts        interfaz pública del módulo
  domain/         entidades y reglas del negocio
  application/    casos de uso y puertos (interfaces hacia afuera)
  adapters/       http, persistencia y servicios externos
```

**Reglas:**

1. **Interfaz pública.** Un módulo solo importa de otro a través de su `index.ts`. Nunca importa sus carpetas internas.
2. **Plataforma.** Lo que no es dominio va en `src/platform/`, sin reglas de negocio: configuración, logs y métricas (R7), errores, la conexión a la base, la app HTTP y el mecanismo que verifica la identidad y el rol de cada pedido. Los módulos pueden usar `platform/`, pero `platform/` no depende de ningún módulo. Los datos de usuarios y sus roles pertenecen a `users`. Cómo se modelan los roles y dónde se guarda el registro de operaciones (R6) se decide en la etapa 1.
3. **Datos.** Cada tabla tiene un único módulo dueño. Ningún otro módulo la lee ni la escribe directamente.
4. **Comunicación sincrónica.** Se hace llamando a la interfaz pública del otro módulo.
5. **Comunicación asincrónica.** Se hace por eventos que se guardan de forma persistente. El mecanismo concreto (cola, coordinación del pipeline de tiradas) se decide en la etapa 4, en su propio ADR.
6. **Transacciones.** Las interfaces públicas pueden recibir la transacción en curso, para que una operación que cruza módulos sea atómica en la misma base.
7. **Servicios externos.** Se acceden siempre a través de un puerto definido en el módulo que los usa, con un adaptador real y uno simulado.

## Justificación

Elegimos el monolito modular porque separa responsabilidades por dominio sin el costo de desplegar y operar varios servicios. Así sigue el criterio del equipo de arquitectura mínima y una sola base. Cada requisito queda con un único módulo dueño, que es la respuesta al riesgo de "que no quede claro qué módulo es responsable de cada cosa". La regla de interfaz pública deja que los tres integrantes, y sus agentes, trabajen en módulos distintos sin pisarse.

Usamos hexagonal dentro de cada módulo porque la letra pide reemplazar el proveedor de IA y la pasarela de pagos (R3) y simular las fallas de cada servicio externo (R8). Con un puerto por servicio externo, cambiar de proveedor o usar un simulador toca solo un adaptador. El mecanismo de consistencia de la IA (R9) también queda detrás del puerto de `evaluation`. Además, `domain/` le da un lugar fijo al dominio, que era otra preocupación del equipo. Usamos la versión liviana, con tres carpetas, porque varios módulos son casi CRUD y una estructura más profunda sería código sin propósito (ver la opción rechazada "hexagonal completo"). Usamos la misma estructura en todos los módulos para que el repositorio se lea igual en todas partes.

Que cada tabla tenga un solo dueño evita que la base compartida se convierta en el canal de integración (Shared Data), que rompería los límites entre módulos. Al ser una sola Postgres, pasar la transacción entre módulos resuelve las operaciones atómicas (F9, F10, F15, F16) sin compensaciones entre módulos. Eso sostiene el criterio de "correctitud de los datos" y de que "no hayan cosas repetidas".

La comunicación asincrónica por eventos persistentes queda como regla y no como mecanismo. El equipo quiere event-driven solo para la evaluación con IA, y los requisitos que lo definen (F6, F7, F17, R1, R2) se trabajan en la etapa 4. Esta decisión deja los límites listos para que ese mecanismo se agregue sin reorganizar los módulos.

Suposición: alcanza con un solo despliegue. Varios procesos salidos del mismo código (API y worker, gestionados con PM2) siguen siendo este mismo monolito modular.

### Impacto en los atributos de calidad (ISO/IEC 25010:2023)

| Característica | Efecto | Justificación |
|---|---|---|
| Adecuación funcional | + | Cada requisito tiene un módulo dueño, y la transacción compartida hace atómicos F9, F10, F15 y F16. |
| Eficiencia de desempeño | = | Los módulos se llaman en memoria dentro de cada proceso, y los puertos no agregan latencia. Como costo, las lecturas que cruzan módulos (F12, F19) pasan por varias interfaces, pero se pueden resolver con modelos de lectura en la etapa 6. R1 depende del mecanismo asincrónico de la etapa 4. |
| Compatibilidad | + | Los adaptadores aíslan los contratos con IA, CNA, autenticación y pagos (R3). |
| Capacidad de interacción | = | La organización interna no cambia la API que usan los clientes. |
| Fiabilidad | + | Los puertos permiten contener la falla de un servicio externo en su adaptador, para que lo que no depende de él siga funcionando (R3). Las tácticas de tolerancia a fallos y de no pérdida de tiradas (R2) se agregan detrás de esos puertos en la etapa 4. |
| Seguridad | = | La verificación de identidad y rol (R6) se resuelve igual para todos los módulos en `platform/`. El modelo de roles y el registro de operaciones se deciden en la etapa 1. |
| Mantenibilidad | + | Los módulos son independientes, el dominio tiene un lugar fijo y se puede testear con adaptadores en memoria (R8). Como costo, hay más carpetas e interfaces que en un diseño por capas. |
| Flexibilidad | + | Cambiar el proveedor de IA o la pasarela (R3) toca solo un adaptador. Como costo, los módulos no escalan por separado: para R1 y R2 se agregan procesos del mismo código (por ejemplo, separar el worker de la evaluación), no servicios independientes. |
| Protección (safety) | = | El sistema no tiene riesgos para la seguridad física de las personas. |

## Estado

Aceptada. Reemplazada en parte por el ADR-0014, que reparte el módulo `rankings` (F11 en `scoring`, F12 en `battles` y F19 en `farmers`), y por el ADR-0015, que pasa F18 al módulo `disputes`. La tabla de módulos de arriba es la de la etapa 0.

## Consecuencias

- Se adoptó por: cada requisito tiene un dueño, y los integrantes pueden trabajar en paralelo en módulos distintos.
- Se adoptó por: reemplazar el proveedor de IA o la pasarela de pagos, y simular sus fallas, toca solo adaptadores (R3, R8).
- Se adoptó por: las operaciones que cruzan módulos se resuelven en una sola transacción de Postgres, sin compensaciones (F9, F10, F15, F16, R4).
- Se adoptó por: deja preparados los límites para agregar la evaluación asincrónica en la etapa 4 (F6, F7, R1, R2) sin reorganizar.
- Se adoptó a pesar de: hay más estructura que en el diseño por capas del curso: tres carpetas e interfaces por módulo.
- Se adoptó a pesar de: pasar la transacción entre módulos acopla sus interfaces a la base compartida. Si en el futuro un módulo tuviera su propia base, esas operaciones necesitarían otro mecanismo. La letra no lo pide. Lo mismo pasa con aceptar la tirada y encolarla (F6, R2) si la cola se mueve de Postgres a Redis, como deja abierto el criterio: esa atomicidad ya no saldría de la transacción compartida, y la tiene que resolver el ADR de la etapa 4.
- Se adoptó a pesar de: las lecturas que cruzan módulos (rankings, historial: F12, F19) pasan por varias interfaces públicas y pueden ser más lentas. Si hace falta, se agregan modelos de lectura en la etapa 6.
- Se adoptó a pesar de: los módulos no escalan por separado. Ante los picos de R2 se escala el proceso completo o se separa el worker de la evaluación.
- Riesgo: `scoring` (eventos, puntaje y compensaciones) concentra el flujo más crítico, y hay que vigilar que no crezca de más.
- Riesgo: si no se verifica, la regla de interfaz pública se rompe sin que nadie lo note. Por eso, en la etapa 0 se agrega una regla de lint que prohíbe importar las carpetas internas de otro módulo. Esa regla depende de que se elija ESLint, y la detección de dependencias circulares necesita una herramienta aparte. Las dos se deciden en la tarea de herramientas de la etapa 0 (`plan.md`).
- Se implementa ahora (etapa 0): `src/platform/` y la regla de lint de límites. Cada módulo se crea en la etapa que lo usa, por ejemplo `users` en la etapa 1, sin carpetas vacías antes.
- Se implementa después: el mecanismo de eventos persistentes y la coordinación del pipeline de tiradas (etapa 4), y los modelos de lectura si hacen falta (etapa 6).

### Opción rechazada: hexagonal completo en cada módulo

Eran los mismos módulos, con más carpetas por dentro: `domain/`, `application/`, `ports/` y adaptadores separados en entrada y salida. Se rechazó porque varios módulos son casi CRUD, y esa profundidad agrega carpetas y archivos que no aportan. La versión liviana da el mismo aislamiento ante los servicios externos (R3, R8), con los puertos como interfaces dentro de `application/`.

### Opción rechazada: monolito modular con las capas del curso dentro de cada módulo

Eran los mismos módulos, organizados por dentro en route → controller → service → repository, con las llamadas a los servicios externos dentro del service. Se rechazó porque mezcla los contratos externos con la lógica de negocio. Cambiar de proveedor de IA o de pasarela (R3) y simular sus fallas (R8) obligaría a tocar los services. Habría sido más simple de arrancar, pero más caro de cambiar justo donde la letra pide flexibilidad.

### Opción rechazada: monolito en capas técnicas globales

Eran carpetas `routes/`, `controllers/`, `services/` y `repositories/` para todo el sistema, como el ejemplo Crypto del curso. Se rechazó porque ningún módulo es dueño de un requisito, los services crecen sin límite, aparecen dependencias circulares y los tres integrantes trabajarían en las mismas carpetas. Además, desacoplar el pipeline de tiradas en la etapa 4 habría obligado a reorganizar.

### Opción rechazada: microservicios o service-based

Eran servicios desplegados por separado, cada uno con su base o compartiendo una. Se rechazaron porque chocan con el criterio de arquitectura mínima y de una sola base. Además, suman costos de despliegue, de comunicación por red y de consistencia entre servicios que la letra no pide. Separar el worker de la evaluación no los requiere: puede ser otro proceso del mismo monolito.

## Material de referencia

- `patterns.md`: monolito modular, Layered, Shared Data, service-based, microservicios y hexagonal (puertos y adaptadores).
- `features/stage-0-architecture-style.md`: idea del equipo, revisión y acuerdo.
- Plantilla basada en [ADR-template de Paulo Merson](https://github.com/pmerson/ADR-template/blob/master/ADR-template_es-ES.md).
