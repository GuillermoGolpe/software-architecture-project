# Feature: Eventos de Aura y puntaje

- **Etapa:** 5
- **Responsable:** Felipe
- **Requisitos:** F10, F9 (parte), R4 (parte), R5 (parte)

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

Redacción corregida y reordenada por el agente a pedido de Felipe; las palabras y las ideas son suyas.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   En esta etapa se resolverá la aplicación del puntaje: buscar qué regla aplica a la evaluación de la tirada y, en el caso de que aplique, sumar su nuevo puntaje. También resolverá la trazabilidad del puntaje, guardando cómo se obtuvo y todos los datos necesarios para entender el resultado. Mantendrá los rankings actualizados y dejará guardado lo necesario para el historial.
2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   Con la llegada de la tirada evaluada, se busca en las reglas de la batalla si alguna puede aplicarse a la evaluación. Si es así, se aplica la regla y se actualiza el puntaje. Si ninguna regla aplica, el puntaje base será 0, como se especifica en el ADR-0010. En esa misma transacción se actualizarán los rankings con el cambio de puntaje correspondiente; si un Farmeador todavía no tenía puntaje, se crea. Se guardará el evento para la trazabilidad, con el id de la tirada, el id de la evaluación de la IA o de la decisión del Moderador, los ids de las reglas de la batalla, el id de la regla específica que aplicó, el valor base y el resultado, y se dejará lugar para una foto de la Skill aplicada, como estaba en el momento de ser aplicada.
3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Una batalla sin reglas dejaría el puntaje siempre en cero. Si una batalla ya terminó pero no se procesó la tirada, debería procesarla igual, con las reglas de la batalla, ya que la tirada quedó pendiente. Si llegan dos avisos de tirada evaluada, se debería procesar una sola vez, sin sumar dos veces ni generar dos eventos. También, el evento debería distinguir si la tirada la evaluó la IA o un Moderador.
4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Se prueba con tests unitarios, de integración y Bruno. Intentar evaluar tiradas y corroborar que se apliquen las reglas correspondientes si la combinación aplica, y que no se apliquen reglas si ninguna combinación aplica, o sea, que se genere el evento en 0. Que el puntaje se vea reflejado tanto en el ranking por batalla como en el global, y que estos estén sincronizados, o sea, que el global de cada Farmeador sea la suma de todas sus batallas. Que un aviso repetido no genere dos eventos ni se sume dos veces. Que el historial mantenga toda la historia y no cambie aunque las categorías, las Skills o las reglas ya no estén iguales a cuando se realizó el evento.
5. **¿Qué dudas o alternativas consideraron?**

   Cómo implementar el reprocesamiento y las impugnaciones, y cómo dejarle lugar a la foto de las Skills para su implementación posterior. Entendemos que la tirada rechazada por el Moderador no debería llegar a esta etapa del pipeline.

## Revisión del agente

Qué falta o choca con `requirements.md`, `criteria.md` o los ADRs, y qué cambios sugiere, cada uno con su motivo.

Revisada con el `requirements-analyst` contra `requirements.md`, `criteria.md`, los ADRs 0001 a 0011 y el aviso real que publica `evaluation` (`roll-evaluated`: tirada, batalla, Farmeador, categoría, impacto, magnitud y `evaluationId` de la IA o `decisionId` y `moderatorId` del Moderador).

### Choques

1. **Qué módulo es dueño de cada tabla de puntaje.** El ADR-0001 pone F10 (puntaje en la batalla) en `scoring` y F11, F12 y F19 (rankings, consultas e historial) en `rankings`, y cada tabla tiene un solo dueño. El criterio pide actualizar el puntaje por batalla y el global en la transacción del evento, con un trigger. **Sugerencia:** que `scoring` sea dueño del evento, del puntaje por batalla y del global, y que `rankings` (etapa 6) los lea por la interfaz pública de `scoring`. Motivo: el trigger y la transacción solo funcionan si las tres tablas son del mismo módulo, y la regla de "una tabla, un dueño" del ADR-0001.
2. **"Un solo evento válido por tirada, salvo una regla explícita de reprocesamiento" (F9).** Un `UNIQUE (roll_id)` simple frena el aviso repetido, pero también frenaría a Second Chance en la etapa 8. **Sugerencia:** que lo que no se repite sea la evaluación o decisión de origen (`UNIQUE` sobre ese id), y que "un solo evento válido" sea un índice parcial sobre la tirada, entre los eventos no invalidados. Invalidar un evento, en la etapa 8, sería una fila nueva, como dice el ADR-0002. Motivo: F9, R4 y regla 4 (no hacer algo que haya que tirar en la etapa 8).

### Lo que falta

3. **En qué proceso corre.** El aviso lo consume un handler que un punto de entrada registra en `platform/queue/` (ADR-0005). Puede registrarse en el `evaluation-worker` que ya existe o en un proceso nuevo de PM2. **Sugerencia:** decidirlo en el ADR. Motivo: una IA lenta no debería atrasar los eventos, y al revés.
4. **Cerrar el aviso del outbox** en la misma transacción que guarda el evento, y también cuando es repetido (ADR-0005). Si no, el relay lo reenvía para siempre.
5. **Qué guarda cada cambio de puntaje.** F11 (Aura Moments: cambio de líder, remontada, racha, récord) y F19 necesitan la secuencia de cambios con el puntaje anterior y el posterior. **Sugerencia:** que el evento guarde también el puntaje de la batalla antes y después. Motivo: regla 4, para que la etapa 6 no tenga que reconstruirlo.
6. **Batalla cancelada y Farmeador suspendido.** La idea dice que una tirada de una batalla terminada se procesa igual. La letra no dice qué pasa con una batalla **cancelada** ni con un Farmeador **suspendido** entre la tirada y su evaluación. **Sugerencia:** procesarlas igual, porque la tirada ya fue aceptada y F3 dice que una suspensión no altera lo hecho antes. Motivo: que el puntaje no dependa del momento en que la IA termina.
7. **El evento es historia** (ADR-0002): tabla append-only con trigger que rechaza `UPDATE`, `DELETE` y `TRUNCATE`, y un test que lo demuestra. No va a `operations`, porque lo hace el sistema solo (ADR-0004).
8. **Logs (R7).** Un `info` por evento con `rollId`, `battleId`, `eventId`, `farmerId` y `durationMs`, y otro cuando un aviso repetido no hace nada.
9. **Consultas para la demo.** Para mostrar el resultado hacen falta, como mínimo, el evento de una tirada y el puntaje de una batalla. Los rankings completos son de la etapa 6 (F12). **Sugerencia:** dos consultas chicas de `scoring` (el evento de una tirada y el puntaje de una batalla, por Farmeador) y dejar el resto para la etapa 6.
10. **Lugar para la etapa 8.** Además de la foto de la Skill, la etapa 8 va a consumir o liberar la reserva de la Skill en esta misma transacción (ADR-0011), y una tirada rechazada con una Skill armada también tiene que liberarla, aunque no llega a `scoring`. **Sugerencia:** anotarlo en `TODO.md` para la etapa 8.

### Lo que está bien y conviene dejar escrito el porqué

11. **Todo en una transacción:** el evento, el puntaje por batalla y el global (trigger). Un evento nunca queda sin su puntaje ni al revés (F10, R4).
12. **Ids de las reglas, sin foto:** las reglas no se editan nunca (ADR-0010), así que el id alcanza. La foto es solo para las Skills, que sí se editan (ADR-0011).
13. **Valor 0 sin regla, y el evento se genera igual** (ADR-0010).
14. **Distinguir IA o Moderador** en el evento (R5, F17).
15. **La tirada rechazada no llega:** la línea IA solo publica "tirada evaluada" para las clasificadas (ADR-0006).

## Acuerdo

Lo que se implementa, después de revisar la idea entre los dos. Si incluye una decisión de arquitectura, va el ADR.

Acordado con Felipe. Es una decisión de arquitectura: va al ADR de eventos y puntaje.

1. **Dueño de las tablas.** `scoring` es dueño del evento, del puntaje por batalla y del global. `rankings` (etapa 6) los lee por la interfaz pública de `scoring`, y se ocupa de los Aura Moments, las consultas y el historial.
2. **Un solo evento válido por tirada.** No se repite la evaluación de la IA o la decisión del Moderador que generó el evento (`UNIQUE` sobre ese id). "Un solo evento válido por tirada" se controla aparte, con un índice parcial entre los eventos no invalidados, para dejar lugar al reprocesamiento de la etapa 8 (Second Chance, que pide la letra).
3. **Proceso.** Un proceso nuevo de PM2, `scoring-worker`, atiende el aviso "tirada evaluada", separado del `evaluation-worker`: si la IA falla o el worker de evaluación no arranca, los eventos se siguen generando.
4. **Batalla terminada o cancelada, y Farmeador suspendido.** La tirada se procesa igual, con las reglas de su batalla: ya fue aceptada, y una suspensión no altera lo hecho antes (F3).
5. **Qué guarda el evento.** La tirada, la batalla y el Farmeador; si la evaluó la IA o un Moderador, con el id de la evaluación o de la decisión; los ids de las reglas de la batalla y de la regla aplicada (o ninguna); el valor base y el resultado (iguales hasta la etapa 8); y el puntaje de la batalla antes y después, para los Aura Moments y el historial. Deja lugar a la foto de la Skill de la etapa 8.
6. **Valor base.** El valor de la regla de la batalla que coincide con la combinación; 0 si ninguna coincide, y el evento se genera igual (ADR-0010).
7. **Una transacción.** El evento, el puntaje por batalla (se crea si el Farmeador no tenía) y el global, que actualiza un trigger a partir del cambio del puntaje por batalla. En la misma transacción se cierra el aviso del outbox, también cuando es repetido.
8. **Aviso repetido.** No genera otro evento ni suma dos veces (F10, R4).
9. **Historia.** El evento es append-only, con trigger que rechaza `UPDATE`, `DELETE` y `TRUNCATE` y un test que lo demuestra (ADR-0002). No va a `operations`, porque lo hace el sistema solo (ADR-0004).
10. **Logs.** Un `info` por evento con `rollId`, `battleId`, `eventId`, `farmerId` y `durationMs`, y otro cuando un aviso repetido no hace nada.
11. **Consultas para la demo.** El evento de una tirada y el puntaje de una batalla por Farmeador. El resto de los rankings es de la etapa 6.
12. **Pendiente para la etapa 8** (va a `TODO.md`): consumir o liberar la reserva de la Skill en esta transacción, y liberarla también cuando se rechaza una tirada, que no llega a `scoring`.
13. **Ajustes después del `adr-reviewer`** (detalles dentro de lo acordado, en el ADR-0013): el evento guarda también la clasificación usada y el id del Moderador; la invalidación de la etapa 8 es una columna `invalidated_at` que se completa una sola vez, y el índice es `UNIQUE (roll_id) WHERE invalidated_at IS NULL`; el aviso repetido se descarta con `ON CONFLICT (source_id) DO NOTHING`; la fila de puntaje se bloquea antes de calcular el antes y el después, siempre en el orden batalla y después global; la métrica de tiempo mide cuánto tarda en procesarse cada aviso.
