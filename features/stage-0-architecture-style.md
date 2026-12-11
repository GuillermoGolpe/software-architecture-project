# Feature: Estilo arquitectónico y estructura de módulos

- **Etapa:** 0
- **Responsable:** Federico
- **Requisitos:** ninguno propio de la etapa 0. La estructura de módulos la tocan todos (F1 a F19, R1 a R9). Decisión: ADR-0001.

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

Redacción pulida por el agente a pedido de Federico; las ideas son suyas.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   Que cada módulo se ocupe de una sola cosa y se comunique con los demás únicamente a través de interfaces públicas, tanto para consultar información como para pedir acciones. Esto sirve para desacoplar el trabajo, tanto entre agentes como entre compañeros.

2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   - Módulos: Batallas (estados, reglas), Farmeadores (solicitudes a la CNA, NNF), Tiradas, Evaluación IA, Puntaje, Rankings, Tienda y adaptadores (CNA, repositorios, IA, pagos y un broker, aunque no sé si hace falta, ya que lo resolvimos con Postgres).
   - Cada módulo se organiza por dentro de una manera simple; pido opciones.
   - Los módulos se comunican a través de interfaces públicas. En el pipeline de tiradas, con una cola y publish/subscribe (pido confirmar si hay algo más adecuado).

3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Que no quede claro qué módulo es responsable de cada cosa, dónde vive el dominio, y que aparezcan dependencias circulares.

4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Prefiero tests por módulo y, tal vez, alguna regla de lint. Acepto otras propuestas.

5. **¿Qué dudas o alternativas consideraron?**

   Creo que hexagonal tiene sentido dentro de cada módulo, pero pido confirmación.

## Revisión del agente

Qué falta o choca con `requirements.md`, `criteria.md` o los ADRs, y qué cambios sugiere, cada uno con su motivo.

No hay ADRs aceptados todavía. La revisión se hizo contra `requirements.md` (con el subagente `requirements-analyst`), `criteria.md` y `patterns.md`.

### 1. Faltan dueños para varios requisitos

La lista de módulos no cubre:

- usuarios, autenticación y roles (F1, R6);
- moderación (F17);
- reglas de puntuación versionadas y configuración del Admin, como el umbral de confianza (F8, F7);
- Evento de Aura (F9);
- Aura Moments (F11);
- impugnaciones y movimientos compensatorios (F18);
- historial (F19);
- catálogo, inventario y uso de Skills (F13, F16).

**Sugerencia:** cada requisito tiene un módulo dueño. Lista para que el equipo la ajuste:

| Módulo | Requisitos | Adaptadores externos |
|---|---|---|
| `users` | F1, R6 | autenticación |
| `farmers` | F2, F3 | CNA |
| `battles` | F4, F5 | |
| `aura-rolls` | F6 | |
| `evaluation` | F7, F17 (IA y moderación: las dos producen una evaluación) | IA |
| `scoring` | F8, F9, F10, F18 (reglas, eventos, puntaje y compensaciones) | |
| `skills` | F13, F14, F15, F16 (catálogo, compra, inventario y uso) | pagos |
| `rankings` | F11, F12, F19 (lecturas que cruzan módulos) | |

**Motivo:** si un requisito no tiene dueño, termina repartido entre módulos. Es el riesgo que el equipo marcó: "que no quede claro qué módulo es responsable de cada cosa".

**Duda:** `scoring` junta mucho y puede convertirse en un módulo demasiado grande. La alternativa es separar las reglas (F8) en su propio módulo.

### 2. "Adaptadores" no debería ser un módulo

Con hexagonal, cada adaptador pertenece al módulo que define su puerto. La IA va en `evaluation`, la CNA en `farmers` y los pagos en `skills`. Un módulo "adaptadores" que junta los repositorios de todos vuelve a ser una capa técnica (Layered), o Shared Data si los módulos comparten tablas.

**Sugerencia:**
- Lo que no es dominio (logger, configuración, errores, conexión a Postgres, la cola y el middleware de autenticación) va en una carpeta compartida de plataforma, sin reglas de negocio.
- La cola (el "broker" de la idea del equipo) también va en esa carpeta como infraestructura, aunque sea Postgres.

### 3. Cada módulo es dueño de sus tablas

Con una sola base es fácil que un módulo lea las tablas de otro. Eso rompe la regla de comunicarse "únicamente a través de interfaces públicas".

**Sugerencia:** cada tabla tiene un módulo dueño, y nadie más la lee ni la escribe. Las lecturas que cruzan módulos (rankings, historial) usan las interfaces públicas. Si hace falta, más adelante tienen su propio modelo de lectura (etapa 6).

### 4. Hay flujos que necesitan atomicidad entre módulos

El caso más crítico es generar el evento, aplicar el puntaje y consumir la Skill en una sola operación (F9, F10, F16, R4, R5). Otros casos: aceptar la tirada y encolarla (F6, R2), y confirmar el pago y entregar la Skill (F15).

**Sugerencia:** como hay una sola Postgres, las interfaces públicas pueden recibir la transacción en curso, para que una operación que cruza módulos sea una sola transacción.

**Motivo:** sin eso harían falta compensaciones entre módulos (sagas), que son más complejas que lo que pide la letra. Esto refuerza el criterio de "correctitud de los datos" y de que "no hayan cosas repetidas".

### 5. Organización interna de un módulo: hay tres opciones

| Opción | Estructura | A favor | En contra |
|---|---|---|---|
| A. Capas del curso | route → controller → service → repository | La conocen del curso, es simple | Los servicios externos quedan dentro del service, y cuesta reemplazarlos o simularlos (R3, R8) |
| B. Hexagonal completo | `domain/`, `application/`, `ports/`, `adapters/` (entrada y salida) | Máximo aislamiento | Muchas carpetas para módulos casi CRUD |
| C. Hexagonal liviano | `domain/` (entidades y reglas), `application/` (casos de uso y los puertos como interfaces), `adapters/` (http, persistencia, externos) | El dominio tiene un lugar fijo. Los servicios externos y la base quedan detrás de puertos, así que se pueden reemplazar (R3) y simular en los tests (R8) | Una carpeta más que en la opción A |

**Sugerencia:** la opción C, igual en todos los módulos ("un problema, una forma"). Confirma que hexagonal tiene sentido: la letra pide reemplazar el proveedor de IA y la pasarela (R3), y simular éxito, rechazo, demora, caída y duplicado (R8). Además resuelve otra preocupación del equipo, "dónde vive el dominio": en `domain/` de cada módulo.

### 6. Pipeline de tiradas: publish/subscribe es el canal, falta definir quién coordina

Publish/subscribe dice cómo viajan los mensajes, no quién decide el paso siguiente. Para el pipeline Tirada → IA → (Moderación) → Reglas y Skills → Evento → Puntaje hay dos opciones:

- **Orquestación:** un coordinador decide cada paso. Facilita la rama de baja confianza hacia moderación y la vuelta (F7, F17), el reprocesamiento (F9) y la trazabilidad desde un solo lugar (R5, F19).
- **Coreografía:** cada módulo reacciona al evento anterior. Tiene menos acoplamiento, pero el flujo queda repartido y cuesta garantizar "un solo evento válido" por tirada (F9).

Además, **Event Forwarding** (cola persistente, con confirmación después de procesar) es lo que garantiza no perder tiradas (R2). Funciona con cualquiera de las dos y exige consumidores idempotentes (R4).

**Sugerencia:**
- La orquestación sobre una cola persistente parece lo más adecuado para el pipeline.
- Publish/subscribe queda para las reacciones secundarias, como puntaje → rankings y Aura Moments (F11, F12).
- La elección se hace en la etapa 4, como dice `plan.md`. El ADR-0001 solo fija las reglas: sincrónico por interfaz pública, asincrónico por eventos persistentes.

### 7. Cómo verificar que se respetan los límites

- **Tests por módulo**, con los puertos implementados en memoria o con los simuladores.
- **La interfaz pública de cada módulo es su `index.ts`.** Una regla de lint prohíbe importar los archivos internos de otro módulo. ESLint la trae incorporada (`no-restricted-imports`), así que no suma dependencias si se elige ESLint.
- **Las dependencias circulares** se detectan con una herramienta como `eslint-plugin-import` (`import/no-cycle`) o `dependency-cruiser`. Es una dependencia nueva, así que se consulta en la tarea de herramientas.

### 8. Dudas de la letra (no bloquean esta decisión)

- Si una tirada aceptada durante el período activo se evalúa después de que la batalla finalizó, ¿su evento suma igual? (F5, F6, F10)
- Las "reglas particulares" de una batalla (F4), ¿son una versión propia de las reglas de puntuación (F8) o algo distinto?

## Acuerdo

Lo que se implementa, después de revisar la idea entre los dos. Si incluye una decisión de arquitectura, va el ADR.

Federico eligió la opción 1 de la propuesta: monolito modular por dominio, con hexagonal liviano dentro de cada módulo. Las reglas de puntuación van en su propio módulo. Se registra en ADR-0001.

- **Módulos:** `users`, `farmers`, `battles`, `aura-rolls`, `evaluation`, `rules`, `scoring`, `skills` y `rankings`.
- **Configuración del Admin:** el umbral de confianza (F7) en `evaluation` y las categorías en `rules`.
- **Estructura de cada módulo:** `index.ts` como interfaz pública, y las carpetas `domain/`, `application/` y `adapters/`.
- **Plataforma:** lo que no es dominio va en `platform/`. Los módulos pueden usar `platform/`, pero no al revés.
- **Datos:** cada tabla tiene un único módulo dueño.
- **Comunicación:**
  - sincrónica, por la interfaz pública;
  - asincrónica, por eventos persistentes, con el mecanismo a decidir en la etapa 4.
- **Transacciones:** las interfaces públicas pueden recibir la transacción en curso.
- **En la etapa 0 se implementa** `platform/` y la regla de lint de límites entre módulos. Cada módulo se crea en la etapa que lo usa.
