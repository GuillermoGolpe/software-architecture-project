# Feature: Consultar la batalla y su ranking

- **Etapa:** 6
- **Responsable:** Felipe
- **Requisitos:** F12 (la consulta de la batalla y el ranking por batalla). Muestra los Aura Moments de F11. El ranking global de F12 va en `features/stage-6-farmer-history.md`.

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

Redacción ordenada por el agente a pedido de Felipe, a partir de una discusión; las ideas y las decisiones son suyas.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   Se va a poder consultar el estado, los participantes, cómo va el ranking, qué pasó en los últimos eventos, el puntaje y los Aura Moments de una batalla. De esta manera se puede hacer el seguimiento de la situación de la batalla.
2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   Lo resolvemos con endpoints separados, todos para cualquier usuario logueado. `GET /battles/:id` sigue como está, con el estado y los participantes. Al lado se suman:

   - `GET /battles/:id/ranking`: el ranking de la batalla;
   - `GET /battles/:id/changes`: los últimos cambios de puntaje, eventos y compensaciones, del más nuevo al más viejo;
   - `GET /battles/:id/aura-moments`: los Aura Moments de la batalla.

   Elegimos separarlos porque cada parte queda como un recurso propio, y el límite de los cambios va natural en su endpoint. La letra no pide que todo salga de una misma foto: si entre dos pedidos entra un evento y los datos no coinciden por milisegundos, alcanza con volver a consultar.

   El ranking muestra solo a los que ya tiraron, para mantener la coherencia con los Aura Moments. El que todavía no tiró forma parte de la batalla, pero es como que todavía no compitió, así que no está en el ranking. Igual se pueden obtener los dos datos: los participantes totales en `GET /battles/:id` y el ranking con los que tiraron.

   Los últimos cambios se pueden pedir con `?limit=`. Si no se manda, se muestran 10, y como máximo 50.

   Los Aura Moments se muestran sin las rachas que tienen un evento corregido, o sea, invalidado por Second Chance o compensado por una impugnación. Para eso cambiamos la lectura de Aura Moments de `scoring`, en un PR chico a `develop` antes de F12, porque es parte del contrato y así Guillermo lo ve. El tipo no cambia, solo qué Aura Moments devuelve, y la condición de "corregido" queda escrita una vez para reutilizarla después al calcular la racha.

   Los datos del ranking, los cambios y los Aura Moments los saca `battles` de `scoring`, sin copiarlos, como quedó en el ADR-0014. Y el endpoint de puntajes que hicimos en la etapa 5 lo sacamos, porque ahora el ranking va en `/battles/:id/ranking`, y actualizamos su request en Bruno.
3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Una batalla que no existe, o un id inválido, se resuelve con 404, y un usuario sin login, con 401. Una batalla sin cambios todavía muestra el ranking, los cambios y los Aura Moments vacíos, sin disparar ningún error. Una batalla cancelada o terminada se sigue pudiendo consultar, con su ranking final. Un límite de últimos cambios inválido (0, negativo, mayor que 50 o texto) se resuelve con 400, para no ocultar el error de quien pidió mal.

   Las consultas mientras llegan eventos ven lo último que está guardado. No hay atraso, porque el puntaje cambia en la misma transacción que el evento. Si hay muchas consultas en un pico (R2), la consulta es barata, porque son lecturas con índice, y no bloquea el registro de tiradas.
4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Con tests unitarios por endpoint, con los casos borde y con el adaptador en memoria de las lecturas de `scoring`. Con un test de integración sobre la lectura real, y otro que guarde una racha y una compensación de uno de sus eventos para comprobar que esa racha ya no aparece.

   En Bruno, después de las tiradas de la demo, consultar la batalla y mostrar el estado, el ranking, los últimos cambios y los Aura Moments que se dispararon. Cuando la etapa 8 esté en `develop`, mostrar que una racha corregida desaparece.
5. **¿Qué dudas o alternativas consideraron?**

   Tuvimos dudas de si usar un solo endpoint con todo o varios. Un solo endpoint daba todo en una llamada, pero preferimos separarlos, porque la diferencia de milisegundos entre pedidos no nos parece grave. También dudamos si el ranking tenía que mostrar a todos los participantes o solo a los que tiraron, y nos quedamos con los que tiraron, por coherencia con los Aura Moments. Pensamos en mostrar una cantidad fija de eventos, y lo hicimos configurable con un máximo. Con las rachas corregidas dudamos si resolverlo ahora o cuando llegue la etapa 8, y lo hacemos ahora, para que F12 quede completa. Y el endpoint de puntajes de la etapa 5 lo reemplazamos, para no tener dos formas de pedir lo mismo.

## Revisión del agente

Revisada contra la letra (F12 en la rúbrica y F9 del cuerpo: "consultar el estado de una batalla, sus participantes, puntajes, últimos eventos y Aura Moments"; el rol Usuario "consulta batallas, perfiles y rankings"), `requirements.md` (con el subagente `requirements-analyst`), `criteria.md`, `AGENTS.md` y los ADRs 0001, 0002, 0004, 0008, 0013 y 0014. La idea cubre la parte de F12 de esta feature y respeta los ADRs: `battles` solo lee de `scoring`, y el filtro de las rachas es de lectura. Lo que falta o choca, con lo que cambiaría:

1. **Qué muestra cada "último evento".** Un cambio de puntaje trae de quién es, si es evento o compensación, cuánto sumó o restó, el puntaje antes y después y su orden. No trae la categoría, el impacto ni la magnitud de la tirada. Para seguir la batalla alcanza; para explicar por qué cambió un puntaje está F19 (el historial).
   - **Sugerencia:** mostrar el cambio como está, sin cambiar el contrato. Si en la demo se quiere ver la categoría, sumarla después con F19.
2. **El 404 de los endpoints nuevos.** `scoring` no sabe si una batalla existe: para una que no existe devuelve listas vacías. Para responder 404, como dice la idea, `battles` tiene que buscar la batalla antes de leer de `scoring`. Es un cambio respecto del endpoint de la etapa 5, que devuelve una lista vacía.
   - **Sugerencia:** los tres endpoints buscan la batalla primero y responden `404 BATTLE_NOT_FOUND`, como `GET /battles/:id`.
3. **La forma del ranking.** Hoy cada fila es el Farmeador y su puntaje, de mayor a menor, y los empatados se ordenan por id. La idea no dice si muestra la posición.
   - **Sugerencia:** sumar la posición, con los empatados en el mismo lugar (1, 1, 3), para que el ranking coincida con el Aura Moment de empate. Se calcula en `battles` y no cambia el contrato.
4. **Quiénes "tiraron".** En la práctica, el ranking muestra a quien tiene al menos un cambio de puntaje. Una tirada pendiente, en moderación o rechazada no lo hace aparecer; una tirada sin regla que coincida sí, con 0 (ADR-0010).
   - **Sugerencia:** decirlo así en el Acuerdo, para que nadie espere ver una tirada que todavía no se evaluó.
5. **La condición de "corregido".** Según el ADR-0014, Second Chance invalida el evento y además guarda su compensación, así que "tiene una compensación" ya cubriría los dos casos.
   - **Sugerencia:** mantener las dos condiciones, como quedó en F11 (`invalidated_at` o una compensación que lo apunta): no cuesta más y no depende de cómo la etapa 8 ordene esos dos pasos.
6. **El índice del filtro.** Las compensaciones tienen índice por Farmeador, no por el evento que compensan, y el filtro pregunta justamente eso.
   - **Sugerencia:** agregar en el PR a `develop` una migración con ese índice. Es un detalle de implementación: no cambia qué se guarda.
7. **Ocultar rachas frente a R5 y F11.** La letra dice que cada Aura Moment es "consultable desde la batalla" y que la historia no se borra. Ocultar una racha en esta consulta no la borra, sigue guardada, pero ninguna lectura la devuelve.
   - **Sugerencia:** aceptarlo, porque es la decisión de F11, y dejarlo dicho en el comentario de la lectura y en el PR. Si alguna vez hace falta verlas, se agrega otra lectura.
8. **El límite inválido.** El código de error es nuevo, por ejemplo `INVALID_LIMIT`, y va en el adaptador HTTP de `battles`, como sus otros errores. No hay en `platform/http/` una función para leer un número de la query, y el historial (F19) probablemente necesite otra.
   - **Sugerencia:** escribirla en `platform/http/`, junto a las de `body.ts`, para que F19 la reutilice.
9. **Sacar el endpoint de la etapa 5.** Al sacar `GET /battles/:battleId/scores`, el router de `scoring` deja de usar `battleScores`, y hay tests que lo cubren.
   - **Sugerencia:** en el mismo cambio, limpiar esa opción del router y sus tests, y reemplazar `bruno/scoring/get-battle-scores.bru` por los requests nuevos en una carpeta de F12, revisando que ningún request posterior dependa de él.
10. **La conexión en `src/index.ts`.** Hoy `battles` se arma antes que `scoring`. Para pasarle las lecturas hay que armar `scoring` primero. `scoring` no depende de `battles`, así que no hay ciclo.
11. **R1 y R2.** Las consultas son lecturas con índice y sin bloqueos, pero usan el mismo pool de conexiones que el registro de tiradas. Nadie lo mide todavía.
    - **Sugerencia:** anotar en `TODO.md` que los escenarios de k6 de la etapa 9 sumen consultas a la batalla durante el pico.
12. **La demo.** Mostrar que una racha corregida desaparece depende de la etapa 8: hasta entonces no hay forma de corregir un evento desde la API. Además, por el ADR-0008, una batalla vencida se ve "En curso" hasta que el Organizador la finaliza, y en la demo puede llamar la atención.
13. **La casilla de F12.** F12 también pide el ranking global, que va en `features/stage-6-farmer-history.md`. F12 se marca cuando estén las dos.
14. **No hace falta un ADR nuevo.** Todo queda dentro del ADR-0014. El cambio de lo que devuelve `auraMomentsOf` es de contrato, no de arquitectura, y va por PR a `develop` (`AGENTS.md`, "Contratos entre líneas").

## Acuerdo

Lo que se implementa, después de revisar la idea entre los dos. Si incluye una decisión de arquitectura, va el ADR.

La idea del equipo, con estos ajustes de la revisión. No hay ADR nuevo (punto 14).

1. **Los endpoints, en `battles`, para cualquier usuario logueado.** Cada uno busca primero la batalla y responde `404 BATTLE_NOT_FOUND` si no existe, como `GET /battles/:id`, que no cambia.
   - `GET /battles/:id/ranking`: los Farmeadores con al menos un cambio de puntaje en la batalla, de mayor a menor, con su posición; los empatados comparten el lugar (1, 1, 3). Una tirada pendiente, en moderación o rechazada todavía no hace aparecer a nadie; una tirada sin regla que coincida sí, con 0 (ADR-0010).
   - `GET /battles/:id/changes`: los últimos cambios, del más nuevo al más viejo, con `?limit=` (10 por defecto, 50 como máximo). Un límite que no sea un entero entre 1 y 50 responde `400 INVALID_LIMIT`. Se muestran todos: los eventos, también los que después se corrigieron, y las compensaciones, que dicen qué evento corrigen. Cada cambio trae la categoría, el impacto y la magnitud de su evento, y el nombre de la Skill aplicada (vacío si no se usó ninguna); en una compensación, los del evento que compensa. El detalle completo de la Skill queda para F19.
   - `GET /battles/:id/aura-moments`: los Aura Moments en el orden de los cambios que los dispararon, sin las rachas que tienen un evento corregido.
2. **Las rachas corregidas (decisión del punto 7).** Una racha con un evento corregido, invalidado por Second Chance o con una compensación que lo apunta, se oculta en la consulta porque fue un error: sigue guardada en `aura_moments`, que es historia y no se modifica (R5, ADR-0014), pero ninguna lectura la devuelve. Los otros cinco Aura Moments se muestran siempre, como se decidió en F11. Si alguna vez hace falta ver las rachas ocultas, se agrega otra lectura.
3. **El PR del contrato a `develop`** (PR #44, ya mergeado), antes de los endpoints, en una rama que sale de `develop` y que revisó Guillermo:
   - `auraMomentsOf` descarta las rachas con un evento corregido, con las dos condiciones (punto 5). El comentario de la lectura y la descripción del PR dicen que la lista `eventIds` del detalle la escribe la detección de F11, que todavía no está en `develop`;
   - `latestChanges` devuelve cada cambio con la categoría, el impacto y la magnitud de su evento, y el nombre de su Skill aplicada (`appliedSkill`, que llena la etapa 8). El cambio de puntaje (`ScoreChange`) no cambia, así que no afecta a la detección ni a las compensaciones de la etapa 8;
   - el comentario en `ports.ts` y los tests de integración: una racha con un evento compensado y otra con un evento invalidado no se devuelven, y los cambios traen la clasificación y la Skill;
   - al implementarlo, no hizo falta la migración del índice (punto 6): la línea de la etapa 8 agrega `UNIQUE (event_id)` a las compensaciones, que lo crea. Tampoco había un adaptador en memoria de estas lecturas en `scoring`: el de los tests de F12 es el de `battles` (punto 4).
4. **`battles` lee de `scoring` por un puerto propio** en `battles/application/`, con los tipos del `index.ts` de `scoring`, un adaptador en memoria para los tests y la lectura real conectada en `src/index.ts`, que arma `scoring` antes que `battles` (punto 10).
5. **El límite de la query** se lee con una función de `platform/http/`, junto a las de `body.ts`, para que F19 la reutilice (punto 8).
6. **El endpoint de la etapa 5.** Se saca `GET /battles/:battleId/scores` de `scoring`, la opción `battleScores` de su router y sus tests, y `bruno/scoring/get-battle-scores.bru` se reemplaza por los requests de F12 en su propia carpeta, revisando que ningún request posterior dependa de él (punto 9).
7. **Pendientes en `TODO.md`:** que los escenarios de k6 de la etapa 9 sumen consultas a la batalla durante el pico (punto 11), y que F12 se marca cuando esté también el ranking global (punto 13).
