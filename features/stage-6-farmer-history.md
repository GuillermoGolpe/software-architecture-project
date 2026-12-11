# Feature: Consultar el historial de un Farmeador

- **Etapa:** 6
- **Responsable:** Federico (traspaso de Felipe)
- **Requisitos:** F19. Se apoya en R5 (cada cambio de puntaje identifica la tirada, la evaluación o la intervención del Moderador, las reglas, las Skills y el evento) y en F12 (el puntaje explicado coincide con los rankings).

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

El agente le explicó a Federico qué pide F19 y qué existe, y le preguntó quién lo ve, de qué alcance, cómo se muestra, si aparecen las tiradas sin evento, si se pagina, cómo se muestran las correcciones y cómo se prueba. "F12" es la consulta de la batalla (`features/stage-6-battle-query.md`). Federico respondió: "cualquier usuario logueado, todas las batallas, igual que F12 en el resto".

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   Igual que F12.
2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   cualquier usuario logueado, todas las batallas, igual que F12 en el resto
3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Igual que F12.
4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Igual que F12.
5. **¿Qué dudas o alternativas consideraron?**

   Igual que F12.

## Revisión del agente

Revisada contra `requirements.md` (F19, R5, F12, F9, F10, F16, F17, F18, F7, F13, F8, R6, R1, R2, R8), `criteria.md` ("Puntaje, reglas y trazabilidad" y "Consultas y rankings") y ADR-0001, ADR-0002, ADR-0006, ADR-0010, ADR-0011, ADR-0013, ADR-0014, ADR-0015 y ADR-0016, con el `requirements-analyst`. La idea cubre la letra si cada cambio muestra los cinco elementos de F19: la tirada, la evaluación, el evento, las reglas y la Skill. Lo que significa "igual que F12" en concreto, y lo que falta definir:

1. **Lo que se toma de F12 tal cual.**
   - Cualquier usuario con login (401 sin login).
   - Una lista de cambios de puntaje, del más nuevo al más viejo, con `?limit=` (10 por defecto, 50 como máximo, y 400 `INVALID_LIMIT`, con `readLimit`).
   - Solo cambios de puntaje: las tiradas que no tienen evento (pendientes, en moderación o rechazadas) no aparecen, como en `/battles/:id/changes`.
   - Las correcciones se muestran y no se ocultan: el evento invalidado por Second Chance aparece con su `invalidatedAt`, y cada compensación dice qué evento corrige y su impugnación (`disputeId`), o `null` si es de Second Chance.
2. **La ruta.** Sugiero `GET /farmers/:id/history`, junto a `GET /farmers/ranking`. Es un contrato de API, así que lo confirma Federico.
3. **Un id que no existe.** F12 responde 404 si la batalla no existe, pero `farmers` no sabe si un usuario existe: eso es de `users`. Sugiero 404 `FARMER_NOT_FOUND` para un id que no es un UUID, y un historial vacío con puntaje 0 para un Farmeador sin cambios, como el ranking global, que no lo lista. Para distinguir un id inexistente haría falta otra lectura de `users`, y la letra no lo pide.
4. **"El puntaje actual" con todas las batallas.** La respuesta trae el puntaje global (el mismo de `GET /farmers/ranking`) y los cambios. Cada cambio ya trae su batalla y el puntaje del Farmeador en ella antes y después, así que el último de cada batalla coincide con `/battles/:id/ranking` (F12).
5. **La paginación cambia el contrato de `scoring`.** `changesOfFarmer` hoy devuelve todos los cambios del más viejo al más nuevo, sin límite (ADR-0014, punto 5). Para que el límite sea en SQL, como `latestChanges`, tiene que recibir el límite y ordenar del más nuevo al más viejo. Lo usa solo F19. Es un cambio de contrato entre líneas, así que va por PR a `develop` y lo revisa Guillermo. Cortar en memoria en `farmers` evita el PR, pero leería toda la historia en cada consulta, que en un pico compite con el registro de tiradas (R1, R2).
6. **Las tres lecturas nuevas, en lote (ADR-0014, punto 6).** Para no hacer una consulta por cada cambio, cada módulo recibe la lista de ids de una vez:
   - `aura-rolls`: las tiradas por id, con su texto, cuándo se registraron y su estado;
   - `evaluation`: las evaluaciones por id, de la IA (categoría, impacto, magnitud, confianza, puntaje sugerido) o del Moderador (su clasificación). Están en dos tablas, y el evento dice cuál con `evaluatedBy`;
   - `rules`: las reglas por id, con su combinación y su valor. Se muestra la regla que se aplicó con su valor, y los ids de las reglas de la batalla (R5, la versión de reglas).

   En total, unas cinco consultas por pedido, sin importar cuántos cambios haya.
7. **La Skill.** Sale de la foto que guarda el evento (`appliedSkill`, ADR-0011), así que no hace falta una lectura de `skills`.
8. **Lo que no entra.** El motivo de una impugnación y quién la resolvió están en `disputes` (etapa 8), y la Second Chance en `second_chances` (etapa 8). Mostrarlos necesita lecturas de esa línea que el ADR-0014 no prevé. La compensación ya dice su `disputeId` y el evento su `invalidatedAt`, que alcanzan para explicar el puntaje. Ya están en `TODO.md` como pendientes de la etapa 6.
9. **Choca con la etapa 8.** Las lecturas de `aura-rolls` y `evaluation` van en sus `index.ts`, que la línea de la etapa 8 también cambia, y las compensaciones reales y la Skill aplicada llegan con ella. Las lecturas son agregados, así que el conflicto al juntar las líneas es chico. Sugiero hacerlo ahora contra adaptadores en memoria y avisarle a Guillermo, que revisa esas lecturas como dueño de los módulos.
10. **Consistencia.** Son varias consultas sin una misma foto: si entra un evento entre medio, alcanza con volver a consultar, como aceptó F12. Cada cambio trae su puntaje antes y después, así que la cuenta de cada cambio siempre cierra.
11. **Pruebas y demo, como F12.**
    - Unitarios del endpoint con adaptadores en memoria: 401, límite inválido, vacío, un evento de la IA, uno del Moderador, uno con Skill y una compensación.
    - Integración de cada lectura nueva contra Postgres, y de `changesOfFarmer` con el límite.
    - Bruno: el historial del Farmeador de la demo, que explica sus cambios y cuyo puntaje coincide con el ranking global.

## Acuerdo

Lo que se implementa, después de revisar la idea entre los dos. Si incluye una decisión de arquitectura, va el ADR.

La idea de Federico con los ajustes de la revisión, que Federico aprobó punto por punto. No hay ADR nuevo: es la consulta y las lecturas que el ADR-0014 ya ubica (puntos 1, 5, 6 y 7).

1. **El endpoint.** `GET /farmers/:id/history?limit=`, para cualquier usuario con login (401 sin login). Responde el puntaje global del Farmeador y sus últimos cambios de puntaje en todas sus batallas, del más nuevo al más viejo: 10 por defecto, 50 como máximo, y 400 `INVALID_LIMIT` con `readLimit`, como F12. Un id que no es un UUID responde 404 `FARMER_NOT_FOUND`. Un Farmeador sin cambios responde puntaje 0 y la lista vacía.
2. **Cada cambio.** El cambio (evento o compensación, con su batalla, su número de orden, el monto y el puntaje antes y después) y su evento, explicado con:
   - la tirada: texto, cuándo se registró y estado;
   - la evaluación: de la IA (categoría, impacto, magnitud, confianza, puntaje sugerido) o del Moderador (su clasificación y quién fue);
   - la regla aplicada con su combinación y su valor (o ninguna, que vale 0), y los ids de las reglas de la batalla;
   - la Skill, de la foto del evento (`appliedSkill`);
   - el valor base, el resultado y si fue invalidado.

   Una compensación trae el evento que corrige. Su `disputeId` no está en la vista `score_changes`, así que no se muestra: sumarlo cambia el contrato de `scoring`, y Federico decidió dejarlo para cuando se agregue la lectura de `disputes` (punto 6).
3. **El contrato de `scoring` (PR a `develop`).** `changesOfFarmer(farmerId, limit)` ordena del más nuevo al más viejo y corta en SQL, como `latestChanges`. Lo revisa Guillermo.
4. **Las lecturas en lote (ADR-0014, punto 6).** Cada una recibe una lista de ids y la exporta el `index.ts` de su módulo:
   - `aura-rolls`: las tiradas por id;
   - `evaluation`: las evaluaciones de la IA y las decisiones del Moderador por id;
   - `rules`: las reglas por id.

   Las de `aura-rolls` y `evaluation` las revisa Guillermo, y la de `rules` queda a cargo de esta línea, que la heredó de Felipe.
5. **El armado, como el ranking global.** `farmers` amplía su puerto con `changesOfFarmer` y declara uno por cada lectura nueva, con los tipos del `index.ts` de cada módulo, con sus adaptadores en memoria. `src/index.ts` le pasa las implementaciones.
6. **Lo que queda afuera.** El `disputeId` de una compensación, el motivo de la impugnación y quién la resolvió (`disputes`), y la Second Chance (`second_chances`), son de la etapa 8 y quedan como pendientes de la etapa 6 en `TODO.md`.
7. **Ahora, contra adaptadores en memoria**, sin esperar a la etapa 8. Se avisa a Guillermo. Al juntar las líneas, los `index.ts` de `aura-rolls` y `evaluation` pueden chocar, pero las lecturas son agregados.
8. **Pruebas.**
   - Unitarios del endpoint con adaptadores en memoria: 401, 404, límite inválido, vacío, un evento de la IA, uno del Moderador, uno con Skill y una compensación.
   - Integración contra Postgres de cada lectura nueva y de `changesOfFarmer` con el límite.
   - Bruno: el historial del Farmeador de la demo, con un cambio explicado y el puntaje igual al del ranking global.

### Segunda parte (etapa 9): por qué se corrigió cada cambio

Lo que el punto 6 dejó afuera, con las etapas 8 y 6 ya en `develop`. Federico pidió cerrarlo ("arreglalo como puedas"), y se resolvió con el mismo patrón de lecturas en lote del punto 4, sin cambiar el modelo de datos ni el contrato de `scoring`:

- **Por evento y no por compensación.** Cada cambio ya trae el `eventId` del evento que es o que corrige, así que el historial pide las correcciones de esos eventos. No hace falta sumar el `disputeId` a la vista `score_changes`.
- **`disputes`:** `createDisputesReading` devuelve las impugnaciones de cada evento, con su motivo, quién la presentó y su resolución (quién la resolvió, cuándo y cómo), o `null` si espera a un Moderador. El tipo `Resolution` admite ahora `VOIDED` sin Moderador, la que deja una Second Chance (ADR-0016); era el pendiente del tipo.
- **`aura-rolls`:** `createSecondChancesReading` devuelve la Second Chance que invalidó cada evento, con la foto de la Skill gastada y cuándo se usó. Hay a lo sumo una por evento, porque hay a lo sumo una por tirada.
- **Cada cambio del historial** suma `disputes` (la lista de las de su evento) y `secondChance` (o `null`). Una compensación queda explicada por una impugnación anulada o por una Second Chance; el evento corregido muestra lo mismo.
- **Las Skills armadas y liberadas no se suman.** Una Skill se libera solo en una tirada rechazada, que no da evento ni cambio de puntaje, así que no hay cambio que explicar; la que se aplicó ya está en la foto del evento (`appliedSkill`).
- **Pruebas:** un unitario de un cambio corregido por una impugnación y otro por una Second Chance, uno de integración por cada lectura, y en Bruno que cada compensación del historial de la demo dice por qué.

### Tercera parte (revisión de la entrega): el historial entero, de a tandas

El historial cortaba en los últimos 50 cambios, y más allá de esos ninguno se podía alcanzar, aunque todos están guardados (R5). Federico dio su criterio ("Quiero poder ver todos en esa consulta especialmente", `criteria.md`, "Consultas y rankings") y eligió la opción A, un cursor, sin ADR: es una táctica dentro de la consulta que el ADR-0014 ya ubica. Las otras eran un offset (cada tanda profunda cuesta más y repite un cambio si entra uno nuevo) y filtrar por batalla (para ver todo hay que recorrer batalla por batalla).

- **El contrato.** `GET /farmers/:id/history?limit=&before=`. La respuesta suma `next`: el id del último cambio de la tanda, para mandarlo como `before` en la siguiente, o `null` cuando ya no quedan cambios. Las tandas siguen siendo de 10, o de hasta 50 con `limit`. Un `before` que no es un id responde 400 `INVALID_CURSOR`, y uno que no es un cambio de ese Farmeador da una tanda vacía.
- **Cómo sigue la base.** `changesOfFarmer(farmerId, limit, before)` (contrato de `scoring`) sigue desde la clave del cambio anterior, la fecha, la batalla y el número de orden, que la base lee de la fila, con los microsegundos de la fecha. Es el mismo orden único de antes, así que no se repite ni se saltea un cambio aunque entren otros nuevos, y cada tanda usa los índices por Farmeador y fecha: cuesta lo mismo a cualquier profundidad (R1, R2). El caso de uso pide un cambio más que la tanda para saber si hay `next`.
- **Solo F19.** `GET /battles/:id/changes` (F12) queda igual, porque la letra ahí pide los "últimos eventos". El cursor se lee con `requireChangesCursor`, junto a `requireChangesLimit` en `src/platform/http/query.ts`.
- **Pruebas.** Unitarios del cursor, del `next` hasta el primer cambio y del 400. Uno de integración que recorre los cambios de un Farmeador en dos batallas con un cambio nuevo en el medio, sin repetir ni saltear. En Bruno, la tanda siguiente con el `next` de la primera, y el 400 de un cursor inválido.
