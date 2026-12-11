# Requisitos del sistema

Resumen de la letra del obligatorio para consultar al diseñar. Si algo no está claro o falta, la letra manda: preguntá al equipo.

> La numeración de los funcionales es la de la **rúbrica de la demo** (F1 a F19). El cuerpo de la letra numera distinto (F1 a F13) y no incluye algunas funcionalidades que la rúbrica sí pide.

## Roles

| Rol | Qué hace |
|---|---|
| Usuario | Usa la plataforma y consulta batallas, perfiles y rankings. |
| Farmeador | Usuario habilitado por la CNA para participar en batallas. |
| Organizador | Crea y administra batallas. |
| Moderador | Resuelve tiradas pendientes e impugnaciones. |
| Administrador | Gestiona categorías, reglas de puntuación, Skills y configuración. |

## Flujo central

Tirada → evaluación de IA → reglas y Skills vigentes → Evento de Aura → puntaje

- La IA devuelve: categoría, impacto (positivo o negativo), magnitud (Menor, Media, Alta o Épica), confianza y puntaje sugerido.
- El puntaje sugerido por la IA se guarda pero **no se usa**. El valor base sale de las reglas configuradas (categoría + impacto + magnitud).
- Las categorías posibles incluyen, entre otras, Académica, Deportiva, Social, Artística, Gaming, Competitiva y Cringe.
- Solo los Eventos de Aura modifican el puntaje.
- Un cambio de reglas no modifica eventos ya procesados.

## Funcionales

| # | Funcionalidad | Qué se valida |
|---|---|---|
| F1 | Registro e ingreso | Registro sin identificaciones duplicadas. El ingreso es por un servicio externo de autenticación. El acceso depende del rol. |
| F2 | Solicitar habilitación como Farmeador | Pedido a la CNA con datos y al menos una especialidad (el formato lo define el equipo). Estados: pendiente, aprobada, observada y rechazada. La respuesta llega después. Al aprobarse se guarda el NNF. Una notificación duplicada no genera inconsistencias. |
| F3 | Actualizar habilitación | La CNA notifica una suspensión o revocación. Desde ese momento se impiden las acciones que requieren habilitación, sin alterar las hechas antes. |
| F4 | Crear batalla | Con modalidad, participantes, fecha de inicio, duración y reglas. Solo con Farmeadores habilitados. |
| F5 | Ciclo de vida de la batalla | Estados: Creada, En curso, Finalizada y Cancelada. No se aceptan tiradas fuera del período activo. |
| F6 | Registrar tirada | Con descripción y evidencia opcional, durante una batalla activa. La recepción no depende de que la IA esté disponible. |
| F7 | Evaluar tirada con IA | Se obtiene una evaluación estructurada. Las demoras o fallas no hacen perder la tirada. Si la confianza queda bajo el mínimo configurado, va a revisión manual. Una descripción que no es una acción concreta puede rechazarse. |
| F8 | Configurar reglas de puntuación | Se configura el valor de combinaciones de categoría, impacto y magnitud, con su período de vigencia, sin cambiar código. Una versión nueva afecta solo a los eventos procesados bajo su vigencia y no recalcula nada. |
| F9 | Generar Evento de Aura | Aplica la versión de reglas vigente y los modificadores. El evento conserva la evaluación, la versión de reglas, las Skills y el resultado. Una tirada genera un solo evento válido, salvo una regla explícita de reprocesamiento. |
| F10 | Aplicar puntaje | Un evento válido modifica el puntaje en la batalla. El mismo evento no suma dos veces aunque llegue o se procese repetido. |
| F11 | Detectar Aura Moments | Detecta cambio de líder, empate, remontada, racha positiva, pérdida extraordinaria y récord. Cada uno se puede consultar desde la batalla. |
| F12 | Consultar batalla y rankings | Muestra estado, participantes, puntajes, últimos eventos y Aura Moments. Hay rankings globales y por batalla. |
| F13 | Administrar Skills | Crear, modificar, habilitar y deshabilitar Skills con precio, vigencia, condiciones y efectos. Los cambios no alteran aplicaciones ya hechas. |
| F14 | Comprar Skill | Se inicia la compra en la pasarela externa. Puede quedar pendiente hasta que llegue la confirmación. |
| F15 | Confirmar pago y entregar Skill | Con el pago confirmado, la Skill entra al inventario. Las notificaciones duplicadas no entregan más unidades de las compradas. |
| F16 | Usar Skill | Valida condiciones y vigencia, la aplica al evento y registra la relación entre Skill, evento y cálculo. Una Skill consumible no se puede reusar. |
| F17 | Moderar tirada | El Moderador clasifica (categoría, impacto, magnitud) o rechaza una tirada con baja confianza. Una vez clasificada, sigue el procesamiento normal. |
| F18 | Impugnar y resolver un evento | Un participante impugna un evento con un motivo, y el Moderador confirma o anula. Anular no borra ni modifica el evento original: genera un movimiento compensatorio. |
| F19 | Consultar historial | Explica el puntaje de un participante a partir de sus tiradas, evaluaciones, eventos, reglas y Skills. |

**Ejemplos de Skills:**

- **Double Aura:** duplica el siguiente evento positivo.
- **Aura Shield:** reduce el siguiente evento negativo.
- **Second Chance:** permite reprocesar una tirada.
- **Anti-Cringe:** limita una penalización de categoría Cringe.

## No funcionales

| # | Requisito | Qué pide |
|---|---|---|
| R1 | Rendimiento | 200 tiradas por minuto bajo carga normal. El registro inicial de una tirada tarda menos de 500 ms, sin contar el procesamiento. |
| R2 | Actividad extraordinaria | Picos breves de hasta 50 veces la carga normal, sin perder tiradas aceptadas. |
| R3 | Servicios externos | IA, CNA, autenticación y pagos son externos y no controlamos su disponibilidad. Si uno cae, lo que no depende de él sigue funcionando. El proveedor de IA y la pasarela de pagos pueden cambiar. |
| R4 | Procesamiento repetido | Recibir dos veces una solicitud, un evento o una notificación no duplica puntajes, entregas de Skills ni cambios de estado. |
| R5 | Trazabilidad | Cada cambio de puntaje identifica la tirada, la evaluación o intervención del Moderador, la versión de reglas, las Skills y el evento. La historia no se borra por correcciones. |
| R6 | Seguridad | Acceso por roles. Se registran las operaciones relevantes: quién registró, moderó, impugnó o modificó cada cosa. |
| R7 | Observabilidad | Se registran eventos, errores e interacciones externas, y hay un dashboard o endpoint de métricas. Como mínimo: tiradas por minuto, tiempo de evaluación, tiradas pendientes, errores por servicio externo, eventos procesados, pagos pendientes y atraso de rankings. |
| R8 | Validación | Pruebas automatizadas y simulaciones de fallas y demoras externas, respuestas duplicadas, baja confianza de la IA y picos de carga. |
| R9 | Componente de IA | Un mecanismo para que el modelo evalúe de forma consistente (por ejemplo RAG, rúbricas en contexto largo o herramientas de acceso a datos, con datos sintéticos de ejemplo). Se recomiendan modelos locales con Ollama. |

## Alcance

- **Backend:** el desarrollo es principalmente backend.
- **Interfaz:** no hace falta una completa. Alcanza con colecciones de Postman o algo equivalente (usamos Bruno), y se puede sumar una interfaz simple para ver batallas y rankings.
- **Servicios externos:** CNA, pagos y autenticación no se integran con servicios reales. Hay que hacer **simuladores** que muestren aprobaciones, rechazos, suspensiones, demoras, caídas y notificaciones duplicadas.
- **Repositorio:** va en la organización del curso en GitHub (IngSoft-AR), es privado, usa GitFlow y lleva tag/release en la entrega. **El documento de arquitectura no va en el repo.**
- **Documentación:** el documento usa Views & Beyond con ADRs y diagramas en UML 2.
