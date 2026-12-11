# Feature: aplicar la Skill al generar el evento

- **Etapa:** 8
- **Responsable:** Guillermo
- **Requisitos:** F9 (última parte), F16, R4, R5

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   Que la skill armada en una tirada cambie el resultado del evento cuando corresponde. El evento guarda la skill como estaba al aplicarse, y la reserva se consume o se libera para que la unidad no quede trabada.

2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   En el worker al generar el evento se busca la reserva de la tirada y se mira si la skill está vigente y cumple las condiciones con la clasificación. Si aplica se calcula el resultado con su efecto, se guarda la foto en el evento y la reserva pasa a consumida, o a liberada si no es consumible. Si no aplica se libera. Cuando la ia o el moderador rechazan la tirada también se libera, en la misma transacción del rechazo.

3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Que llegue dos veces el aviso y se consuma o libere dos veces. Que la skill venza o la editen mientras la tirada espera.

4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Tests unitarios y de integración que verifican que el aviso repetido no consume dos veces y que el rechazo libera. En Bruno, una tirada simple que sale positiva y otra que sale negativa.

5. **¿Qué dudas o alternativas consideraron?**

   Si scoring le pide a skills que aplique la skill o si skills solo devuelve la reserva y scoring calcula.

## Revisión del agente

Revisada contra `requirements.md` (F7, F9, F13, F16, F17, F18, F19, R4, R5), `criteria.md`, la letra ("Skills y tienda" y el ejemplo de Double Aura) y ADR-0001, ADR-0002, ADR-0005, ADR-0006, ADR-0011, ADR-0013 y ADR-0014. La idea sigue el punto 6 del ADR-0011 tal cual (consumir o liberar con un `UPDATE ... WHERE status = 'RESERVED'`) y el orden de bloqueos del ADR-0014 (la reserva va después del puntaje de la batalla y antes del global). Todo es implementación dentro de esos ADRs. Quedan cuatro detalles que no fijan, y algunos puntos sueltos.

### D1. Quién aplica la skill

Es la duda de la pregunta 5.

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. `skills` decide y calcula | `scoring` le pasa a `skills` la tirada, la clasificación y el valor base, dentro de su transacción. `skills` mira la vigencia y las condiciones, calcula el resultado con el efecto, consume o libera, y devuelve el resultado y la foto | El catálogo de efectos vive en `skills` (ADR-0011): un efecto nuevo cambia un solo módulo. `scoring` hace una sola llamada | `skills` conoce el valor base, que es de `scoring` |
| B. `skills` decide, `scoring` calcula | `skills` mira si aplica, consume o libera y devuelve la foto. `scoring` calcula el resultado con el efecto de la foto | `scoring` calcula todo el puntaje | La regla de cada efecto queda partida: la condición de impacto en `skills` y la cuenta en `scoring` |
| C. `scoring` hace todo | `skills` devuelve la reserva y la skill, y `scoring` decide y pide consumir o liberar | `skills` queda como un almacén | Dos llamadas, y la lógica de las skills queda fuera de su módulo |

**Elegida: A.** Cada efecto se lee entero en un solo lugar, y es el módulo dueño del catálogo.

### D2. Cómo se calcula cada efecto

Los valores ya los valida F13: el multiplicador es 2 o más, el escudo un porcentaje de 1 a 100 y el límite 0 o más. Los puntajes son enteros.

| Efecto | Cuenta | Ejemplo |
|---|---|---|
| MULTIPLY (Double Aura) | valor base × valor | +1.000 con ×2 da +2.000, como el ejemplo de la letra |
| SHIELD (Aura Shield) | la pérdida se reduce en el porcentaje, redondeando la pérdida al entero más cercano, y el ,5 hacia arriba | −150 con 50 da −75; −15 con 30 da −11 (10,5 se redondea a 11); −15 con 50 da −8 (7,5 a 8) |
| CAP (Anti-Cringe) | la pérdida no pasa del valor | −800 con límite 300 da −300; −200 queda −200 |

La letra no dice cómo redondear. **Elegido: el redondeo común** en el escudo: la pérdida que queda se redondea al entero más cercano, y el ,5 hacia arriba. Es el que cualquiera espera al ver el cálculo en F19.

### D3. Cuándo surte efecto

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Solo si cambia el resultado | Vigente al procesar, condiciones cumplidas, impacto del efecto igual al de la tirada y resultado distinto del valor base. Si no, se libera | Nunca se gasta una unidad sin que el farmeador gane algo. Cubre la tirada sin regla (valor base 0) y la del límite que no llega | Una condición más que explicar |
| B. Si cumple las condiciones | Se consume aunque el resultado no cambie | Más simple | Se pierde una unidad por una tirada sin regla o una pérdida menor al límite |

**Elegida: B.** Si la tirada cumple las condiciones, la skill se usó aunque no haya dado beneficio, y es parte del juego: si no, se armaría en cualquier tirada sin nada que perder. Las condiciones ya cubren lo que pide el criterio ("un multiplicador no debería aplicarse si el resultado es pérdida"), porque el impacto del efecto tiene que ser el de la tirada.

### D4. Cómo libera `evaluation` cuando rechaza

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Un puerto de `skills` en la transacción del rechazo | `evaluation` declara un puerto `releaseSkill(rollId, transaction)` como el que usa `aura-rolls`, y lo llama cuando la IA o el moderador rechazan | Es la idea. El rechazo y la liberación se guardan juntos o nada | `evaluation` pasa a depender de `skills` |
| B. Un aviso "tirada rechazada" por el outbox | `evaluation` publica el aviso y un handler en otro worker libera | `evaluation` no conoce `skills` | Un tipo de aviso y un handler nuevos, y la unidad queda trabada hasta que se procese |

**Elegida: A.** Es lo mismo que ya hace `aura-rolls` al reservar, y no suma piezas.

### D5. Validaciones

| Caso | Qué pasa |
|---|---|
| Tirada sin skill armada | El evento sale igual que hoy: `result` igual al valor base y `appliedSkill` vacío |
| Skill que surte efecto y es consumible | `result` con el efecto, la foto en `appliedSkill`, la reserva en `CONSUMED` y una unidad menos de reservadas |
| Skill que surte efecto y no es consumible | Igual, pero la reserva en `RELEASED` y la unidad vuelve a disponibles |
| No cumple las condiciones o el impacto no es el del efecto | Evento sin skill, reserva en `RELEASED` y la unidad vuelve a disponibles |
| Cumple las condiciones pero el resultado no cambia (una tirada sin regla, que vale 0, o una pérdida menor al límite) | Se consume igual y el evento guarda la foto |
| La skill venció mientras la tirada esperaba | Se libera (ADR-0011, punto 8) |
| La skill se deshabilitó mientras la tirada esperaba | Se usa igual: ya estaba armada (ADR-0011, punto 5) |
| La editaron mientras esperaba | Se aplica como está al procesar, y la foto guarda esa versión (criterio) |
| La categoría de la condición se borró | La condición no se cumple y se libera. Es el pendiente de Anti-Cringe de `TODO.md`: se acepta, porque ninguna tirada nueva puede salir con una categoría borrada |
| Aviso "tirada evaluada" repetido | El `UPDATE ... WHERE status = 'RESERVED'` no cambia nada, el evento ya existe y no se consume ni se libera dos veces (R4) |
| La IA o el moderador rechazan la tirada | La reserva se libera en la misma transacción del rechazo |
| La tirada va a revisión | Nada: la reserva sigue hasta que el moderador decida |
| Second Chance | No pasa por esta tabla (D4.A de `stage-8-skill-reservation.md`) |

### Otros puntos

- **`generate-event.ts`:** la llamada a `skills` va entre `lockBattleScore` y `insertEvent`, y `buildEvent` recibe el resultado y la foto. Antes de tocarlo hay que avisarle a Felipe, que lo cambia en la etapa 6 para los Aura Moments.
- **El puerto en `scoring`:** se declara en `application/ports.ts` con los tipos de `scoring` (`AppliedSkill`), como `RulesOfBattle`, con un adaptador en memoria para los tests (ADR-0014 punto 7). `createRollEvaluatedHandler` lo recibe de `src/scoring-worker.ts`, y `evaluation` el suyo de `src/index.ts` y `src/evaluation-worker.ts`.
- **El valor base de la letra:** el ejemplo de la letra (×2 sobre 1.000) es justo MULTIPLY, así que sirve de test.
- **Bruno:** la tirada con double aura que sale positiva tiene que mostrar el resultado doble y la unidad consumida, y la que sale negativa la unidad devuelta. Con Ollama la clasificación no es fija, así que conviene hacerlo en el tramo del simulador de IA, que la controla. Esto también cierra el pendiente de que cada corrida deja una double aura reservada.
- **Para F18 y Second Chance:** anular un evento con una skill consumida no devuelve la unidad, y la letra no dice nada. Si Second Chance vuelve a aplicar la skill original se decide en su tarea.
- **F19:** el evento guarda la foto, así que explicar una skill aplicada no necesita leer `skills`. Las liberadas siguen sin foto (ya anotado para Felipe en `TODO.md`).

## Acuerdo

Guillermo eligió D1.A, D3.B y D4.A, el redondeo común en D2, y aprobó D5. Son detalles de implementación dentro de ADR-0001, ADR-0006, ADR-0011, ADR-0013 y ADR-0014, así que no hay ADR nuevo. Se implementa:

- **Aplicar (D1.A, D3.B):** `skills` expone en su `index.ts` una función que recibe la tirada, su clasificación, el valor base y la transacción. Si hay una reserva en `RESERVED`, mira la vigencia y las condiciones. Si se cumplen, calcula el resultado con el efecto y pasa la reserva a `CONSUMED`, o a `RELEASED` si no es consumible. Si no, la pasa a `RELEASED`. El inventario cambia solo si la fila de la reserva cambió (R4). Devuelve el resultado y la foto de la skill, o la foto vacía.
- **Efectos (D2):** MULTIPLY multiplica el valor base, SHIELD reduce la pérdida en el porcentaje y la redondea al entero más cercano (el ,5 hacia arriba), y CAP pone un tope a la pérdida.
- **`generate-event.ts`:** `scoring` declara el puerto en `application/ports.ts`, con un adaptador en memoria, y lo llama entre `lockBattleScore` y `insertEvent`. `buildEvent` recibe el resultado y la foto, que se guarda en `applied_skill`. `createRollEvaluatedHandler` recibe el puerto de `src/scoring-worker.ts`. El cambio queda anotado en `TODO.md` para la etapa 6, que también toca este archivo.
- **Rechazo (D4.A):** `evaluation` declara un puerto para liberar la reserva de una tirada y lo llama en la misma transacción cuando la IA o el moderador la rechazan. Lo recibe de `src/index.ts` y `src/evaluation-worker.ts`.
- **Pruebas:** tests unitarios de cada efecto, del redondeo y de las condiciones, y del caso de uso con adaptadores en memoria; tests de integración de consumir y liberar (el aviso repetido no cambia el inventario dos veces, la skill vencida se libera, la deshabilitada se usa) y de la liberación por rechazo de la IA y del moderador. En Bruno, en el tramo del simulador de IA, una tirada con double aura que sale positiva (resultado doble, unidad consumida) y otra que sale negativa (unidad devuelta).
