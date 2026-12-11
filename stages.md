# Etapas del proyecto

Hoja de ruta: todas las etapas, con los requisitos que cubre cada una. El detalle de la etapa en curso está en `plan.md`, en la raíz. Los planes de las etapas cerradas están en `plans/`.

**Etapas en curso: ninguna**

## Líneas de trabajo

Después de la etapa 1, el trabajo se divide en tres líneas que avanzan en paralelo, cada una con su responsable: Núcleo (2 → 3), IA (4) y Reglas y Skills (7 → 5). Después viene una segunda ronda de tres líneas, la convergencia (8, 6 y 9), y al final la entrega (10). Los números de etapa identifican cada etapa; no fijan un orden entre líneas.

| Momento | Etapas | Responsable |
|---|---|---|
| Base | 0 y 1 | Federico |
| Línea Núcleo | 2 → 3 | Federico |
| Línea IA | 4 | Guillermo |
| Línea Reglas y Skills | 7 → 5 | Felipe |
| Línea Observabilidad (adelanta R7 y la base de R2 de la etapa 9, en `feature/line-observability`, que sale de `feature/line-core`) | 9, en parte | Federico |
| Línea IA, capacidad (continúa la etapa 4 con R1 en la evaluación, en `feature/line-ai-capacity`, que sale de `feature/line-core`) | 4, continuación | Guillermo |
| Línea Skills e impugnaciones (`feature/line-skills-disputes`) | 8 | Guillermo |
| Línea Consultas (`feature/line-queries`) | 6 | Felipe, y Federico desde el traspaso (2026-11-19) |
| Línea Carga y validación (`feature/line-load-validation`) | 9 | Federico |
| Entrega (cuando las líneas de las etapas 8, 6 y 9 están en `develop`) | 10 | Los tres |

**Dependencias entre líneas.** Cada módulo expone su interfaz pública (ADR-0001), así que una línea puede avanzar contra un adaptador en memoria del módulo de otra y conectarse al real cuando esté en `develop`:

- la etapa 4 usa las batallas de la etapa 3 (F6 pide una batalla activa) y la habilitación de la etapa 2 (F3 impide registrar tiradas sin habilitación);
- la etapa 5 usa las reglas de la etapa 7 (F8, la misma línea la hace antes), la evaluación de la etapa 4 (F9) y las batallas de la etapa 3 (F10 modifica el puntaje en la batalla). Es la etapa que más depende de las otras líneas;
- la etapa 7 usa al Farmeador de la etapa 2 (F15 entrega la Skill a su inventario).

**Orden de la convergencia:** las etapas 8, 6 y 9 avanzan en paralelo contra el contrato del ADR-0014, publicado en `develop` antes de abrir las líneas. La etapa 9 avanza con lo que ya está en `develop` y cierra después de que las líneas de las etapas 8 y 6 estén en `develop`. La 10 va al final.

## Cómo se usa

- **Alcance de cada tarea:** el agente trabaja solo en la etapa del `plan.md` de la rama en la que está, y no adelanta trabajo de otras etapas.
- **Ramas de cada línea:** cada línea tiene su rama `feature/line-*`, que sale de `develop`. Las ramas de cada tarea salen de la rama de la línea y vuelven a ella por PR, así que en cada rama hay un solo `plan.md`. La base, el contrato de la convergencia y la entrega no tienen rama de línea: sus tareas van directo a `develop` por PR. Al cerrar cada etapa, con su plan ya movido a `plans/`, la rama de la línea se mergea a `develop` por PR. Después de cada merge a `develop`, las otras líneas traen `develop` a su rama.
- **Regla 4:** cada pieza se diseña pensando en todos los requisitos que la van a tocar, aunque sean de etapas posteriores.
- **Inicio y cierre de una etapa:** se hacen con la skill `stage`. Al iniciarla se crea `plan.md`; al cerrarla se mueve a `plans/`.
- **Requisitos:** un requisito se marca cuando cumple la definición de terminado de AGENTS.md. Un no funcional se marca cuando su táctica está implementada y un test la demuestra. Solo un integrante confirma la marca.
- **Requisitos que atraviesan varias etapas (F9, R3, R4, R5 y R6):** cada etapa anota, sin casilla, la parte que cubre. La casilla está en una etapa de convergencia que viene después de todas sus partes, y se marca cuando todas están hechas.
- **R8 en todas las etapas:** cada etapa trae los tests y las simulaciones de lo que construye. La etapa 9 suma los picos de carga y la demo de todas las fallas.
- **Cambios a las etapas:** el orden y el contenido los decide el equipo. Si el agente ve que hace falta cambiarlos, lo propone.

## Etapa 0: Base del proyecto

- **Objetivo:** un esqueleto que compila, corre tests y lint, con la colección de Bruno vacía y los logs funcionando.
- **Decisiones previas:**
  - estilo arquitectónico y estructura de módulos;
  - base de datos;
  - framework HTTP.

## Etapa 1: Usuarios y acceso

- **Objetivo:** registrar usuarios e ingresar con el simulador de autenticación, con acceso por rol.
- **Decisiones previas:** integración con el servicio de autenticación y modelo de roles.
- [x] F1 - Registro e ingreso
- R6 (parte): acceso por rol y registro de quién hace cada operación.
- R3 (parte): el servicio de autenticación caído o lento.

## Etapa 2: Habilitación ante la CNA (línea Núcleo)

- **Objetivo:** solicitar la habilitación, recibir las respuestas y las suspensiones del simulador de la CNA, sin duplicar efectos.
- **Decisiones previas:** cómo se reciben las notificaciones asíncronas y cómo se garantiza la idempotencia.
- [x] F2 - Solicitar habilitación como Farmeador
- [x] F3 - Actualizar habilitación
- R4 (parte): notificaciones duplicadas de la CNA.
- R3 (parte): la CNA caída o lenta.

## Etapa 3: Batallas (línea Núcleo)

- **Objetivo:** crear batallas con Farmeadores habilitados y controlar su ciclo de vida.
- [x] F4 - Crear batalla
- [x] F5 - Ciclo de vida de la batalla

## Etapa 4: Tiradas y evaluación con IA (línea IA)

- **Objetivo:** aceptar tiradas rápido aunque la IA no responda, evaluarlas con el modelo y mandar las de baja confianza a moderación. Una forma de simular la IA permite mostrar caídas, demoras, rechazos y baja confianza (R8). No hay respuestas duplicadas: la IA responde en la misma llamada.
- **Decisiones previas:**
  - cómo se desacopla la recepción del procesamiento;
  - mecanismo de consistencia de la IA;
  - tolerancia a fallos del proveedor.
- [x] F6 - Registrar tirada
- [x] F7 - Evaluar tirada con IA
- [x] F17 - Moderar tirada
- [x] R1 - Rendimiento (el registro cumple y no depende del tiempo de la IA; la continuación de la etapa 4 subió el ritmo de la evaluación)
- [x] R9 - Componente de IA
- R3 (parte): la IA caída o lenta, y un proveedor de IA reemplazable.
- R4 (parte): una tirada o una respuesta de la IA repetida no se procesa dos veces.
- R6 (parte): quién registró y quién moderó cada tirada.

## Etapa 5: Eventos y puntaje (línea Reglas y Skills)

- **Objetivo:** generar Eventos de Aura trazables con la versión de reglas vigente y aplicar el puntaje una sola vez.
- **Decisiones previas:** cómo se guardan los eventos para poder reproducir el cálculo.
- F9 (parte): el evento aplica la versión de reglas vigente y conserva la evaluación, la versión de reglas y el resultado.
- [x] F10 - Aplicar puntaje
- R5 (parte): cada cambio de puntaje identifica la tirada, la evaluación o intervención del Moderador, la versión de reglas y el evento.
- R4 (parte): un evento no suma dos veces aunque llegue o se procese repetido.

## Etapa 6: Consultas (línea Consultas)

- **Objetivo:** consultar batallas, rankings, Aura Moments e historial.
- **Decisiones previas:** cómo se calculan y actualizan los rankings.
- [x] F11 - Detectar Aura Moments
- [x] F12 - Consultar batalla y rankings
- [x] F19 - Consultar historial
- [x] R3 - Servicios externos (todas sus partes están en etapas anteriores)
- [x] R4 - Procesamiento repetido (todas sus partes están en etapas anteriores)

## Etapa 7: Reglas, Skills y pagos (línea Reglas y Skills)

- **Objetivo:** configurar reglas de puntuación, donde la versión de reglas de una batalla es el conjunto de reglas que usa (ADR-0010), y administrar y comprar Skills con el simulador de pagos, sin entregas duplicadas.
- **Decisiones previas:**
  - cómo se guardan las reglas y cuáles usa cada batalla, para poder reproducir el cálculo;
  - integración con la pasarela de pagos y su reemplazabilidad.
- [x] F8 - Configurar reglas de puntuación
- [x] F13 - Administrar Skills
- [x] F14 - Comprar Skill
- [x] F15 - Confirmar pago y entregar Skill
- R3 (parte): la pasarela de pagos caída o lenta, y reemplazable.
- R4 (parte): confirmaciones de pago duplicadas.
- R6 (parte): quién cambió las reglas de puntuación.

## Etapa 8: Uso de Skills e impugnaciones (línea Skills e impugnaciones)

- **Objetivo:** aplicar Skills a los eventos, e impugnar eventos y corregirlos con movimientos compensatorios.
- [x] F16 - Usar Skill
- [x] F9 - Generar Evento de Aura (última parte: los modificadores y las Skills del evento)
- [x] F18 - Impugnar y resolver un evento
- [x] R5 - Trazabilidad (última parte: las Skills aplicadas a cada cambio de puntaje, y las correcciones sin borrar historia)
- [x] R6 - Seguridad (última parte: quién impugnó y quién resolvió)
- R4 (parte): una compensación, una resolución de impugnación o una Second Chance repetidas no mueven el puntaje ni la Skill dos veces.

## Etapa 9: Carga, observabilidad y validación (línea Carga y validación)

- **Objetivo:** demostrar los picos de carga, exponer las métricas y simular todas las fallas para la demo.
- **Decisiones previas:** cómo se exponen las métricas.
- [x] R2 - Actividad extraordinaria
- [x] R7 - Observabilidad
- [x] R8 - Validación

## Etapa 10: Entrega

- **Objetivo:** dejar listo todo lo que se entrega además del código.
- [x] Documento de arquitectura con Views & Beyond, los ADRs y diagramas UML 2. Se entrega por Gestión y no va en el repo.
- [x] Colección de Bruno que corre de punta a punta con los datos de la demo precargados.
- [x] Video de la demo.
- [x] Rama `release/*`, tag y release en GitHub según GitFlow.
