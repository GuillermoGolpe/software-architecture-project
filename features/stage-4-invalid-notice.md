# Feature: Aviso de tirada registrada sin rollId

- **Etapa:** 4 (continuación)
- **Responsable:** Guillermo
- **Requisitos:** R4 (parte): un aviso que no se puede procesar no se reintenta para siempre

## Idea del equipo

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   Que un aviso de tirada registrada que llega sin el id de la tirada no se reintente para siempre ni llene el log de errores.

2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   Si el aviso llega sin el id de la tirada, el worker lo cierra y deja un solo error en el log con el id del aviso, igual que ya lo cierra cuando el id es de una tirada que no existe o ya fue evaluada.

3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Que se cierre un aviso que sí había que procesar y se pierda una tirada. no estoy seguro de si puede pasar, osea si pasa es un bug, está bien para prevenir pero no pasaría casi nunca entiendo.

4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Con un test que manda un aviso sin el id de la tirada y comprueba que queda cerrado y que no se vuelve a procesar. No cambia nada en la demo.

5. **¿Qué dudas o alternativas consideraron?**

   Dejarlo como está, que es el riesgo que acepta el ADR-0005, o guardar el aviso aparte para revisarlo después.

## Revisión del agente

Revisada contra `requirements.md` (R2, R4, R7, R8), `criteria.md`, ADR-0001, ADR-0005 y ADR-0006. `criteria.md` no habla de avisos mal formados.

Sobre la duda de la pregunta 3: el único que publica este aviso es `aura-rolls`, en la misma transacción que guarda la tirada y con el id que genera Postgres, así que un aviso sin id solo sale de un bug o de editar a mano el outbox o Redis. Si pasara, la tirada de ese aviso quedaría pendiente para siempre, pero no se pierde en silencio: queda el error en el log y la cuenta de tiradas pendientes de Grafana (ADR-0009) la sigue mostrando.

### D1. Qué hace el worker con el aviso

**Opciones:**
- **A. Cerrarlo y dejar un solo log `error` con `noticeId`**, en una transacción, como ya lo cierra cuando la tirada no existe o ya no está pendiente (ADR-0005, punto 6, que cierra "porque si no se reenviaría para siempre").
- **B. Dejarlo como está:** se reintenta para siempre, con un `error` en cada ciclo, que es el riesgo que acepta ADR-0005.
- **C. Guardarlo aparte para revisarlo después** (una "dead-letter queue"). Necesita una tabla nueva y alguien que la mire, y no está en `patterns.md`.

**Elegida: A.** Corta el ciclo sin agregar nada nuevo, con la misma forma que ya usa el worker. Esperar no arregla un aviso mal armado, igual que con la respuesta inválida de ADR-0006.

### D2. Qué cuenta como aviso inválido

Hoy el worker solo comprueba que el id sea un texto. Un id que es texto pero no es un UUID pasa esa comprobación, y después Postgres rechaza la búsqueda de la tirada, así que el ciclo sigue igual.

**Opciones:**
- **A. Solo el id que falta**, como dice el pendiente de `TODO.md`.
- **B. El id que falta o que no es un UUID**, con `isUuid` de `src/platform/uuid.ts`, que ya usan los routers para lo mismo.

**Elegida: B.** Es el mismo problema, se resuelve con lo que ya existe y no deja el ciclo abierto por otro lado.

### D3. Si lleva ADR

Cambia cómo se trata un riesgo que aceptó ADR-0005, y un ADR aceptado no se edita.

**Opciones:**
- **A. Sin ADR, como detalle dentro de ADR-0005.** El punto 6 ya cierra los avisos que no cambian nada para que no se reenvíen para siempre, y esto aplica el mismo principio. El riesgo aceptado sigue valiendo para los errores del worker con avisos bien armados.
- **B. Un ADR nuevo** que reemplace esa parte del ADR-0005.

**Elegida: A.** No cambia la decisión del ADR-0005, solo extiende algo que ya decide.

### Otros puntos

- **Dónde va.** La comprobación va en `evaluation`, que es quien sabe qué trae el aviso. `platform/queue/` no conoce el contenido de los avisos (ADR-0001, ADR-0005).
- **Un solo log.** Si `evaluation` deja el `error` y cierra el aviso sin lanzar, la cola no registra nada más. El test lo comprueba.
- **Precedente.** El consumidor de "tirada evaluada" de la etapa 5 (Felipe) va a tener el mismo caso. Conviene avisarle para que lo resuelva igual (regla 5 de `AGENTS.md`).
- **Pruebas.** Un test unitario con los adaptadores en memoria (sin id y con un id que no es UUID: aviso cerrado, sin llamar a la IA, un solo `error`) y uno de integración contra Postgres que compruebe que el aviso queda cerrado y el relay no lo reenvía.

## Acuerdo

Guillermo eligió D1.A, D2.B y D3.A. Es un detalle de implementación dentro de ADR-0005, sin ADR nuevo. Se implementa:

- **Qué es inválido:** un aviso de tirada registrada cuyo id de tirada falta o no es un UUID (`isUuid` de `src/platform/uuid.ts`).
- **Qué hace el worker:** cierra el aviso en una transacción, sin buscar la tirada ni llamar a la IA, y deja un solo log `error` con `noticeId`. No lanza, así que la cola no lo reintenta ni registra otra falla.
- **Dónde:** en `evaluate-roll.ts`, que ya cierra el aviso cuando la tirada no existe o ya no está pendiente. Los dos casos usan el mismo cierre. El handler de `index.ts` le pasa el id tal como vino en el aviso.
- **Pruebas:** tests unitarios con los adaptadores en memoria, sin id y con un id que no es UUID: el aviso queda cerrado, la IA no se llama y hay un solo `error`. Un test de integración contra Postgres que comprueba que el aviso queda cerrado.
- **Pendientes:** se marca el ítem de `TODO.md` y se le avisa a Felipe que el consumidor de "tirada evaluada" de la etapa 5 resuelva igual un aviso mal armado.
