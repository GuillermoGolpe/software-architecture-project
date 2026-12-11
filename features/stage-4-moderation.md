# Feature: Moderación de tiradas

- **Etapa:** 4
- **Responsable:** Guillermo
- **Requisitos:** F17, R5 (parte), R6 (parte). Cubre la tarea 10 de `plan.md`. La decisión de arquitectura ya está en ADR-0006 (puntos 8, 9 y 11, y D5 de `features/stage-4-ai-evaluation.md`).

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   Que el moderador vea las tiradas que la IA no pudo resolver sola, porque tenía poca confianza o porque nunca contestó bien, y que las clasifique o las rechace. Una tirada que clasifica sigue el camino normal hacia el puntaje, igual que si la hubiera evaluado la IA.

2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   El moderador pide la lista de tiradas en revisión y ve la descripción, la evidencia y lo que dijo la IA si es que dijo algo. Elige una y la clasifica con categoría, impacto y magnitud, o la rechaza. La decisión cambia el estado de la tirada solo si sigue en revisión, y se guarda aparte, sin tocar lo que dijo la IA. En la misma transacción queda en operations quién la moderó, y si la clasificó se publica el aviso de tirada evaluada para el puntaje.

3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Que dos moderadores agarren la misma tirada, gana el primero y al segundo le llega un error. Que alguien que no es moderador intente moderar. Que clasifique con una categoría que no existe o una magnitud mal escrita. Que un moderador que también juega quiera moderar una tirada de su batalla.

4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Tests unitarios del caso de uso con adaptadores en memoria para clasificar y rechazar cada error. Un test de integración contra Postgres con dos moderadores sobre la misma tirada a la vez. En Bruno, la lista, la clasificación, el rechazo y el segundo moderador que llega tarde. En la demo, el simulador de IA en modo baja confianza manda una tirada a revisión y el moderador la clasifica.

5. **¿Qué dudas o alternativas consideraron?**

   Qué le mostramos al moderador de la evaluación de la IA, si el rechazo lleva un motivo, y qué pasa si el moderador también es farmeador en esa batalla.

## Revisión del agente

Revisada contra `requirements.md` (F17, R4, R5, R6, F19), `criteria.md` y ADR-0001, ADR-0002, ADR-0004, ADR-0005 y ADR-0006. La idea no choca con nada: "gana el primero", la tabla aparte, `operations` y el aviso de tirada evaluada ya están en ADR-0006. Quedan cuatro detalles que el ADR no fija, y un arreglo de la tarea 8.

### D1. Qué ve el moderador de cada tirada

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. El texto y lo último que dijo la IA | La descripción y la evidencia (de `aura-rolls`), y la última evaluación de la IA (categoría, impacto, magnitud y confianza) o los motivos de las respuestas inválidas | El moderador entiende por qué le llegó la tirada y parte de lo que propuso la IA | Una lectura más a Postgres por tirada |
| B. Solo el texto | La descripción y la evidencia | Lo más simple | El moderador clasifica sin saber por qué le llegó |
| C. Toda la historia | Todas las evaluaciones y respuestas inválidas | No se pierde nada | Más de lo que necesita para decidir |

**Elegida: A.** Le da el contexto para decidir rápido sin cargarlo con toda la historia. No se le vuelve a preguntar nada a la IA: lo que dijo ya quedó guardado en `ai_evaluations` y `ai_invalid_answers` (tarea 8), así que la lista se arma solo con Postgres y anda aunque Ollama esté caído o sobrecargado. La lista va de la más vieja a la más nueva, con un máximo de 100 por pedido, porque la letra no pide paginar.

### D2. Si el rechazo lleva un motivo

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Obligatorio | El rechazo pide un texto corto | Queda explicado por qué se rechazó (F19, R6) | Un campo más para el moderador |
| B. Opcional | El texto puede faltar | Más rápido | Muchas veces no va a quedar nada |
| C. Sin motivo | Solo se rechaza | Lo más simple | No se puede explicar después |

**Elegida: A.** Un rechazo no genera evento, así que el motivo es lo único que lo explica después. Es un texto corto, con el mismo límite que la descripción.

### D3. Qué tiradas no puede moderar un moderador

La duda ya estaba abierta en la revisión de ADR-0006. Los roles se combinan (ADR-0004), así que un moderador puede ser farmeador.

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Puede | Sin restricción | Lo más simple | Se puede clasificar su propia tirada a favor |
| B. No puede moderar las suyas | Si la tirada es suya, `403` | Evita el conflicto más claro, con un dato que ya tiene la tirada | Sigue pudiendo moderar a sus rivales de la misma batalla |
| C. No puede moderar nada de sus batallas | Si participa en la batalla, `403` | Evita todo conflicto, también favorecer o perjudicar a un rival | Necesita saber en qué batallas participa el moderador, y `battles` hoy está simulado |

**Elegida: C.** Un moderador que participa en una batalla no debe poder amañarla, ni a favor suyo ni en contra de un rival. Las batallas del moderador se piden por el mismo puerto de batallas que ya usa `aura-rolls` para registrar una tirada: hoy lo responde el simulado en memoria y en la convergencia lo reemplaza el módulo `battles` (feature stage-4-register-roll, D2), sin tocar la moderación. La lista tampoco le muestra las tiradas de esas batallas.

### D4. Cómo se guarda la decisión del moderador

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Una tabla con un `CHECK` | `moderation_decisions`: tirada, moderador, decisión, y la categoría, el impacto y la magnitud o el motivo. Un `CHECK` exige los campos de cada caso | Una decisión es una fila, y la base garantiza que esté completa | Columnas que quedan vacías según el caso |
| B. Dos tablas | Una para clasificaciones y otra para rechazos | Todas las columnas obligatorias, como en D11 | Dos tablas para una sola decisión, y la lista de moderaciones necesita unirlas |

**Elegida: A.** A diferencia de D11, acá es una sola decisión con dos resultados, y el `CHECK` mantiene la garantía. Es append-only (ADR-0002).

### Otros puntos

- **Validación de la clasificación:** la categoría tiene que estar en el mismo catálogo que se le pasa a la IA (el puerto de categorías), y el impacto y la magnitud en sus listas. Si no, `400`.
- **El aviso de tirada evaluada:** dice que lo evaluó un moderador y cuál, en vez de la IA (ADR-0005), con el id de la decisión.
- **Estados:** la clasificación deja la tirada `EVALUATED` y el rechazo `REJECTED`, con un `UPDATE` condicional nuevo de `aura-rolls` que solo cambia una tirada `IN_REVIEW`.
- **Arreglo de la tarea 8:** ADR-0002 pide que las tablas de historia rechacen cambios con los triggers de `reject_history_change()`, como `operations`. `ai_evaluations` y `ai_invalid_answers` no los tienen. La migración de esta tarea se los agrega, junto con los de `moderation_decisions`.

## Acuerdo

Guillermo eligió D1.A, D2.A, D3.C y D4.A.

- **Lista (D1.A):** `GET /moderation/rolls`, para el Moderador. Devuelve las tiradas en revisión, de la más vieja a la más nueva y como mucho 100, con la descripción, la evidencia y lo último que dijo la IA. No incluye las tiradas de las batallas en las que participa el moderador. Todo sale de Postgres, sin llamar a la IA.
- **Clasificar:** `POST /moderation/rolls/{id}/classification` con categoría, impacto y magnitud, validados contra el catálogo. La tirada pasa a `EVALUATED` y se publica el aviso de tirada evaluada.
- **Rechazar (D2.A):** `POST /moderation/rolls/{id}/rejection` con un motivo obligatorio. La tirada pasa a `REJECTED`.
- **Gana el primero:** si la tirada ya no está en revisión, `409` y no se guarda nada.
- **Sus batallas (D3.C):** si el moderador participa en la batalla de la tirada, `403`. Sus batallas se piden por el puerto de batallas, que hoy responde el simulado.
- **Registro (D4.A):** cada decisión es una fila append-only de `moderation_decisions` y una entrada en `operations`, en la misma transacción que el cambio de estado.
- **Historia protegida:** los triggers de ADR-0002 en `moderation_decisions`, `ai_evaluations` y `ai_invalid_answers`.
