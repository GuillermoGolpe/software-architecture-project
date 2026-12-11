# Feature: Detectar Aura Moments

- **Etapa:** 6
- **Responsable:** Felipe
- **Requisitos:** F11. Lo usa F12, que muestra los Aura Moments de la batalla. Se apoya en R4 (un aviso repetido no genera un Aura Moment) y R5 (cada Aura Moment apunta al cambio que lo disparó).

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

Redacción ordenada por el agente a pedido de Felipe, a partir de una larga discusión; las ideas y las decisiones son suyas, y la separación entre los Aura Moments de la tabla y la racha la acordó con Federico.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   Ahora la batalla va a tener momentos destacados, los Aura Moments. Cada vez que cambia un puntaje se revisa si pasó algo relevante: que alguien pasó a liderar, que hubo un empate en la punta, que alguien remontó, que encadenó una racha positiva, que tuvo una pérdida extraordinaria o que se alcanzó un récord. Si pasó, queda guardado, y quien consulte la batalla puede ver estos momentos, de quién son y qué cambio de puntaje los produjo.
2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   Los Aura Moments se detectan en `scoring`, en la misma transacción que guarda el cambio de puntaje, como dice el ADR-0014. Un cambio de puntaje puede ser un evento o una compensación. La tabla de la batalla son los Farmeadores que ya tiraron: el que no tiró no cuenta, ni en el ranking ni en la detección. Si el único que tiró tiene −1, él es el líder.

   Con Federico separamos los Aura Moments en dos grupos. Cambio de líder, empate, remontada, pérdida extraordinaria y récord se calculan mirando la tabla, así que los dispara cualquier cambio que cumpla la condición, sea una tirada normal, una compensación o el evento nuevo de un Second Chance. Quedan visibles siempre, aunque después se corrija el evento que los generó, porque alguien que estaba mirando la tabla en vivo los habría visto en ese momento. Los definimos así:

   - **Cambio de líder:** un Farmeador pasa a ser el único líder de la batalla cuando antes no lo era, porque no había líder o porque era otro. Se mira toda la tabla, así que el líder también puede cambiar porque otro perdió aura. El Aura Moment es del nuevo líder, y guarda el cambio que lo causó aunque sea de otro Farmeador.
   - **Empate:** hubo un cambio de puntaje distinto de 0 y aparece un empate nuevo en la punta: antes había un solo líder, o alguien que no estaba en la punta ahora la comparte. Si se va uno de tres empatados y los otros dos siguen empatados, no hay empate nuevo. Si el Farmeador del cambio queda en la punta, el empate es suyo; si no, como cuando el líder cae y deja empatados a otros dos, hay uno para cada uno de los que quedan empatados, igual que el cambio de líder es del que pasa a liderar. En el detalle dice con quién quedó empatado.
   - **Remontada:** el Farmeador tenía puntaje negativo en la batalla y con este cambio pasa a positivo.
   - **Pérdida extraordinaria:** el cambio resta aura y lo que resta es menor o igual que el valor de la regla más negativa de la batalla. Si dos reglas tienen el mismo valor más negativo, cuentan las dos, y una batalla sin reglas negativas nunca la dispara.
   - **Récord:** es por batalla y de puntaje acumulado. Se mantiene el puntaje más alto que alguien alcanzó en la batalla, empezando en 0, y se dispara cada vez que alguien lo iguala o lo supera. No guardamos récord negativo, para tener menos cosas que mantener. Los puntajes cuentan como pasaron: si alguien llegó a 100 con un evento que después se corrigió, 100 sigue siendo la marca a superar.

   La racha positiva es distinta, porque se calcula con el historial de tiradas y no con la tabla. Para calcularla mejor contamos solo los eventos válidos, o sea, los que no fueron corregidos. Un evento está corregido si se invalidó con Second Chance, que ya tiene la columna `invalidated_at`, o si tiene una compensación que lo apunta, que es lo que deja una impugnación anulada. La racha se dispara cuando el Farmeador lleva 3 eventos válidos positivos seguidos en la batalla, y vuelve a dispararse cada vez que crece. Las compensaciones y los eventos corregidos se saltean, no cuentan ni cortan la racha, y un evento válido de 0 o negativo la corta. Por eso una compensación nunca dispara una racha. Además, el Aura Moment de la racha guarda en su detalle qué eventos la forman, y al consultar la batalla solo se muestra si ninguno de esos eventos fue corregido después. Eso se calcula al leer, sin tocar lo guardado.

   Se guardan todos los Aura Moments que dispare un mismo cambio. Para todo esto hace falta más información que la tabla de antes del cambio: los últimos eventos del Farmeador en la batalla, marcados como corregidos o no, para la racha; el puntaje más alto de la batalla, para el récord; y las reglas de la batalla, que el worker ya lee en la misma transacción, para la pérdida extraordinaria. Eso se agrega a `AuraMomentContext` y se carga en `generate-event.ts`, avisando antes a Guillermo, porque él también toca ese archivo.
3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Los avisos repetidos no deberían generar Aura Moments, porque el evento se guarda una sola vez y sin cambio nuevo no se detecta nada. Dos cambios de la misma batalla a la vez tampoco, porque la batalla se bloquea y se procesan de a uno, compensaciones incluidas.

   Hay casos borde a cuidar: el primer cambio de la batalla, que genera un cambio de líder aunque sea con puntaje negativo; el comienzo con todos en 0; los puntajes negativos; los cambios que valen 0; un mismo cambio que dispara varios Aura Moments; y el cambio de líder causado porque otro Farmeador perdió aura. También una compensación que cambia la punta, remonta, bate el récord o es una pérdida extraordinaria.

   Con la racha, una impugnación anulada no marca el evento como invalidado, así que hay que mirar también si tiene una compensación, porque si no seguiría contando. Si se corrige un evento negativo que había cortado una racha, la racha que queda aparece recién con el siguiente evento válido positivo. Y si se corrige un evento positivo de una racha que ya se había disparado, esa racha deja de mostrarse, y la nueva aparece con el siguiente evento válido positivo. En ningún caso se muestra una racha falsa: como mucho, aparece un poco tarde.

   Por último, un umbral mal elegido, como el largo de la racha, pero se puede ajustar.
4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Con tests unitarios de la detección, con un escenario por cada tipo de Aura Moment y por cada caso borde, tanto para eventos como para compensaciones, incluidos los eventos corregidos en la racha. Con tests de integración que muestren que el cambio y sus Aura Moments se guardan juntos y que un aviso repetido no duplica nada, y con un test de la consulta que muestre que una racha con un evento corregido no aparece.

   En Bruno, una batalla con varios Farmeadores y una secuencia de tiradas que dispare cada tipo: cambios de líder, tanto porque uno gana como porque el líder pierde; empates, cuando el segundo alcanza al primero y cuando el primero pierde y queda empatado con el segundo; una remontada, una racha positiva, una pérdida extraordinaria y récords que se igualan y se superan. Cuando la etapa 8 esté en `develop` se suman una compensación que cambie la punta, una impugnación anulada sobre un evento de una racha, que deja de mostrarse, y un Second Chance sobre un negativo que había cortado una racha. Las categorías de las tiradas las forzamos con el simulador de IA o con la moderación, porque la IA no es determinista.
5. **¿Qué dudas o alternativas consideraron?**

   Los umbrales nos generaron dudas, si tenían que depender de datos globales, de la batalla o ser fijos. Quedó la racha con un número fijo, 3, y la pérdida extraordinaria calculada con las reglas de la batalla. Para la remontada pensamos en subir una cantidad de puestos o en romper una mala racha, pero nos quedamos con pasar de negativo a positivo, porque es simple y no depende de la tabla. Para el récord pensamos en hacerlo por evento, personal o con un récord negativo, y nos quedamos con el puntaje acumulado más alto de la batalla. El récord global lo descartamos porque choca con el bloqueo por batalla.

   Con las compensaciones dudamos si siempre tenían que cortar la racha o si había que tratarlas distinto según su motivo. Con Federico llegamos a separar los Aura Moments que salen de la tabla, que los dispara cualquier cambio, de la racha, que sale del historial y cuenta solo eventos válidos. Para no mostrar las rachas que ya no valen pensamos en agregar una columna de invalidado a los Aura Moments, pero lo descartamos porque cambia el ADR-0014, que no deja modificarlos, y porque la marca la tendría que escribir la transacción de la etapa 8. Por eso se calcula al leer.

   Nos queda la duda de si Second Chance se va a poder usar solo sobre la última tirada. Lo define la etapa 8, pero la racha funciona igual, porque una impugnación puede corregir cualquier evento. También queda abierto cómo se guarda el puntaje más alto de la batalla para el récord: buscándolo en los cambios de la batalla o guardándolo en la fila de la batalla.

## Revisión del agente

Revisada contra la letra (F11 solo aparece en la rúbrica: los seis nombres y "cada situación detectada genera un Aura Moment consultable desde la batalla"), `requirements.md` (con el subagente `requirements-analyst`), `criteria.md` y los ADRs 0002, 0010, 0013 y 0014. La idea cubre F11, respeta R4 y R5 y no choca con ningún ADR aceptado: los Aura Moments siguen siendo historia, y ocultar una racha se decide al leer. Lo que falta o choca, con lo que cambiaría:

1. **Las compensaciones no pasan por `generate-event.ts`.** La etapa 8 las guarda en su propio caso de uso (TODO.md, "Etapa 8"). Si el contexto ampliado se carga solo en `generate-event.ts`, una compensación llega a la detección sin el récord ni las reglas, y no puede detectar récord ni pérdida extraordinaria, que según la idea sí puede disparar.
   - **Sugerencia:** que el armado del contexto sea una sola función de la aplicación de `scoring` que usen los dos caminos, y acordarla con Guillermo antes de que escriba el suyo.
2. **El "antes" del primer cambio choca con el código.** `lockBattleScore` crea la fila del Farmeador en 0 antes de que se lea la tabla de la batalla, así que en su primer cambio ya aparece en el "antes". En el primer cambio de la batalla sería el único líder "antes", y no se dispararía el cambio de líder que la idea espera. Además, la tabla no distinguiría al que nunca tuvo un cambio.
   - **Sugerencia:** leer la tabla antes de `lockBattleScore`. Sigue siendo consistente, porque la fila de `battle_sequences` ya está bloqueada y ningún otro cambio de la batalla corre a la vez. Así el "antes" son solo los que ya tuvieron un cambio, como dice la idea.
3. **El récord con cambios de 0.** Como se dispara al igualarlo, un cambio de 0 de quien está en el récord, o de quien está en 0 al empezar, lo igualaría sin que pase nada.
   - **Sugerencia:** pedir, como en el empate, que el cambio sea distinto de 0 y que el puntaje sea mayor que 0.
4. **El detalle de cada Aura Moment.** La idea lo define para el empate (con quién) y para la racha (sus eventos), y no para los otros. Es lo que explica el Aura Moment en la consulta (F12).
   - **Sugerencia:** cambio de líder, quién o quiénes lideraban antes; empate, con quién y en qué puntaje; remontada, el puntaje antes y después; racha, sus eventos y cuántos son; pérdida extraordinaria, cuánto restó y el valor de la regla más negativa; récord, el récord anterior y el nuevo.
5. **La lectura de la racha.** Para saber cuántos eventos válidos positivos seguidos lleva el Farmeador hay que leer sus eventos de la batalla hacia atrás hasta el primer válido que no sea positivo, salteando los corregidos. Para marcar los corregidos hace falta cruzar con `invalidated_at` y con las compensaciones que los apuntan, que hoy tienen índice por Farmeador pero no por evento.
   - **Sugerencia:** una sola lectura que traiga los eventos del Farmeador en la batalla, del más nuevo al más viejo, cada uno con su marca de corregido, y que la detección corte donde termina la racha. Si hace falta, sumar un índice de las compensaciones por evento, que es un detalle de implementación y no cambia el modelo.
6. **Dónde está el puntaje más alto de la batalla (la duda abierta de la pregunta 5).** Buscarlo en los cambios de la batalla (la vista `score_changes`, el más alto de los puntajes después de cada cambio) no agrega columnas ni migraciones, así que no es una decisión de diseño nueva, y cuesta una lectura más. Guardarlo en la fila de `battle_sequences`, que ya está bloqueada, es una lectura gratis, pero es una columna derivada que hay que mantener en cada cambio, también en las compensaciones de la etapa 8, y es un cambio de modelo de datos que pasa por `propose-decision`.
   - **Sugerencia:** buscarlo en los cambios. Una batalla tiene pocos cambios comparados con lo que soporta una consulta con índice, y es lo más simple. Si la carga de la etapa 9 muestra que pesa, se revisa.
7. **El costo en la transacción (R1, R2, R7).** Cada lectura nueva se hace con la fila de la batalla bloqueada, así que alarga la espera de los cambios de esa batalla y el atraso que mide `features/stage-6-ranking-lag.md`.
   - **Sugerencia:** dos lecturas con índice, la de la racha y la del máximo de la batalla. Las reglas ya se leen en la misma transacción para calcular el evento: solo hay que pasarlas.
8. **Ocultar la racha al leer necesita un cambio de contrato.** Hoy `auraMomentsOf` devuelve los Aura Moments sin saber si los eventos de una racha fueron corregidos. Para ocultarlas, esa lectura de `scoring` tiene que hacer el cruce, o devolver la marca, y eso cambia lo que exporta `index.ts`.
   - **Sugerencia:** resolverlo en F12, con un PR a `develop` que revise Guillermo, como dice "Contratos entre líneas" de `AGENTS.md`. Esta feature solo guarda la lista de eventos en el detalle.
9. **R4 de las compensaciones depende de la etapa 8.** Todavía no hay una restricción que impida guardar dos veces la misma compensación (TODO.md). Si se guardara dos veces, también se detectaría dos veces y la racha vería dos compensaciones. No lo resuelve esta feature, pero F11 depende de eso.
10. **Las reglas de la batalla.** No hay ambigüedad con las reglas apagadas: la detección usa las reglas de la batalla, que no se pueden apagar mientras la batalla las usa (ADR-0010). La pérdida extraordinaria compara lo que resta el cambio, después de las Skills de la etapa 8, como Aura Shield.
11. **El criterio del equipo.** `criteria.md` no dice nada sobre cómo se define cada Aura Moment, y `plan.md` pide transcribirlo antes de implementar.
    - **Sugerencia:** agregar en "Consultas y rankings (F11, F12)" un párrafo con las palabras de Felipe y Federico: los dos grupos de Aura Moments, la racha con eventos válidos y que los Aura Moments quedan como historia.
12. **No hace falta un ADR nuevo.** Ampliar `AuraMomentContext` y el `EventStore` refina el punto 4 del ADR-0014 (la entrada de la detección) sin cambiar la decisión: la detección sigue siendo una función pura, en la misma transacción y después de bloquear la batalla. Solo haría falta un ADR si se guardara el máximo en una tabla (punto 6) o una marca en los Aura Moments, que la idea descartó.

## Acuerdo

Lo que se implementa, después de revisar la idea entre los dos. Si incluye una decisión de arquitectura, va el ADR.

La idea del equipo, con estos ajustes de la revisión. No hay ADR nuevo: refina el punto 4 del ADR-0014 sin cambiar la decisión (punto 12). El criterio quedó en `criteria.md`, "Consultas y rankings".

1. **La detección (`detectAuraMoments`, función pura de `scoring/domain/aura-moment.ts`).** Recibe el cambio y su contexto, y devuelve todos los Aura Moments que dispara:
   - **cambio de líder:** el único líder después no era el único líder antes. Es del nuevo líder, aunque el cambio sea de otro Farmeador. Detalle: quién o quiénes lideraban antes;
   - **empate:** cambio distinto de 0, dos o más comparten la punta después, y antes había un solo líder o alguien de la punta de después no estaba en la de antes. Es del Farmeador del cambio si queda en la punta; si no, hay uno para cada uno de los que la comparten. Detalle: con quién y en qué puntaje;
   - **remontada:** el puntaje del Farmeador pasa de negativo a positivo. Detalle: el puntaje antes y después;
   - **pérdida extraordinaria:** el cambio resta, y lo que resta es menor o igual que el valor de la regla más negativa de la batalla, que tiene que ser negativa. Detalle: cuánto restó;
   - **récord:** cambio distinto de 0 y el puntaje después es mayor que 0 e iguala o supera el puntaje más alto que se alcanzó en la batalla. Detalle: el récord anterior y el nuevo;
   - **racha positiva:** solo para un evento válido positivo, si con él la racha llega a 3 o más. Detalle: los eventos que la forman y cuántos son.

   Los cinco primeros los dispara cualquier cambio, evento o compensación. Las constantes (la racha de 3) viven en el archivo de la detección.
2. **El contexto (`AuraMomentContext`).** Además del cambio:
   - la tabla de antes: solo los Farmeadores que ya tuvieron un cambio en la batalla. Se lee antes de crear la fila del Farmeador en `lockBattleScore`, con la batalla ya bloqueada (punto 2);
   - las reglas de la batalla;
   - la racha actual del Farmeador: sus eventos válidos positivos seguidos antes de este cambio;
   - el puntaje más alto que se alcanzó en la batalla antes de este cambio.
3. **Las lecturas (punto 7).**
   - **La racha:** una sola consulta trae los eventos del Farmeador en la batalla, del más nuevo al más viejo, cada uno marcado como corregido si tiene `invalidated_at` o si alguna compensación lo apunta. Se saltean los corregidos y se corta en el primer válido que no sea positivo. Si hace falta, se agrega un índice de las compensaciones por evento.
   - **El máximo:** el más alto de los puntajes después de cada cambio de la batalla, de la vista `score_changes` (punto 6, opción A). No se guarda en `battle_sequences`.
4. **La carga, sobre la línea de la etapa 8** (`feature/line-skills-disputes`), cuando esté en `develop`, como acordamos con Guillermo:
   - `lockBattle` (`scoring/application/battle-change.ts`) lee el contexto y lo devuelve en `LockedBattle`, incluidas las reglas;
   - `generate-event.ts` usa las reglas de `LockedBattle` en lugar de leerlas aparte, así no se leen dos veces y el orden de los bloqueos no cambia;
   - `applyChange` recibe el `LockedBattle` entero en lugar de `standingsBefore`;
   - `createCompensateEvent` recibe `rulesOf`. `createEventCorrections` ya recibe la base, así que puede armarlo adentro, como `createRollEvaluatedHandler`, sin cambiar su firma ni `src/index.ts`. Si al implementarlo hiciera falta cambiar lo que exporta `scoring/index.ts`, va por PR a `develop` y lo revisa Guillermo.
5. **El orden de trabajo.** Primero, en `feature/stage-6-aura-moments`, la detección pura con sus tests unitarios: no choca con la etapa 8, que no toca `domain/aura-moment.ts`. Después, con la etapa 8 en `develop`, la carga del contexto, el puerto del `EventStore` con sus adaptadores en memoria y en Postgres, y los tests de integración.
6. **Fuera de esta feature:** ocultar al consultar la racha que contenga un evento corregido va en F12, con el cambio de contrato de `auraMomentsOf` por PR a `develop` (punto 8). El R4 de las compensaciones ya lo resuelve la línea de la etapa 8: una compensación repetida no se guarda.

**Cambio posterior (etapa 9): una racha, un Aura Moment.** El pico de k6 sobre el flujo completo encontró que la racha, disparada "en el tercero y cada vez que crece" y guardando todos sus eventos, crece con el cuadrado de su largo. En el pico, un Farmeador encadenó unos 6.500 eventos positivos: hubo un Aura Moment de racha por cada uno, el último con 6.519 ids, y `GET /battles/:id/aura-moments` tardaba 32 s en revisarlos. Esas consultas ocupaban las conexiones a la base y el registro de tiradas llegó a un p99 de 47 s (R1). Federico eligió que la racha se dispare una sola vez, cuando llega a 3, y guarde esos tres eventos. No se vuelve a disparar mientras sigue. `streakEvents` trae como mucho los últimos tres eventos válidos, ya sin los corregidos, así cada cambio cuesta lo mismo sin importar cuán larga sea la racha (R1, R2). El detalle de la racha guarda solo `eventIds`, sin `length`, que ahora siempre sería 3. Límite aceptado: si se corrige uno de los tres eventos de una racha ya mostrada, la consulta la oculta (como antes) y, si la racha sigue, no se vuelve a mostrar hasta que se corte y empiece otra; antes, el evento siguiente la volvía a mostrar.
