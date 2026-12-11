# Feature: armar y reservar la Skill al registrar la tirada

- **Etapa:** 8
- **Responsable:** Guillermo
- **Requisitos:** F16 (y lo que prepara para F9, R4 y R5)

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   El farmeador al registrar una tirada elige una de sus skills para que se aplique al evento de esa tirada. La unidad queda reservada, y si después no aplica vuelve a su inventario.

2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   Se agrega un campo opcional con la skill al registro de la tirada, y se chequea que esté habilitada y que el farmeador tenga una unidad. Si está todo bien se guardan juntas la tirada, la reserva, el aviso y la operación, y en el inventario una unidad pasa de disponibles a reservadas. La vigencia y las condiciones se miran recién al procesar la tirada.

3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Que no le queden unidades o que la skill esté deshabilitada, y ahí se rechaza la tirada. Que mande dos tiradas a la vez con la última unidad y se use dos veces. Que el registro pase de los 500 ms.

4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Tests unitarios con adaptadores en memoria, y de integración contra Postgres que verifican que con dos tiradas a la vez y una sola unidad pasa una sola. En Bruno, registrar una tirada con skill, ver el inventario con una reservada y el rechazo sin unidades.

5. **¿Qué dudas o alternativas consideraron?**

   Si sin unidades conviene rechazar la tirada o registrarla sin skill, y si la skill se arma en el mismo request o en uno aparte.

## Revisión del agente

Revisada contra `requirements.md` (F6, F7, F9, F13, F16, F17, F19, R1, R4, R5, R6), `criteria.md` y ADR-0001, ADR-0002, ADR-0004, ADR-0005, ADR-0006, ADR-0011 y ADR-0014. La idea encaja con el ADR-0011 (la fila de reserva por tirada y el descuento condicional del inventario) y con cómo `aura-rolls` ya le pregunta a `battles` dentro de su transacción. Todo es implementación dentro de esos ADRs. Quedan cuatro detalles que no fijan, y algunos puntos sueltos.

### D1. Cuándo se elige la skill

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. En el registro de la tirada | Un campo opcional `skillId` en el cuerpo de `POST /battles/{battleId}/rolls` | La tirada, la reserva, el aviso y la operación se guardan juntos o nada (ADR-0005) | El registro suma dos sentencias |
| B. Un endpoint aparte sobre una tirada ya registrada | `POST /rolls/{rollId}/skill` | El registro no cambia | El worker puede generar el evento antes de que se arme la skill, y la tirada sale sin ella |
| C. Activarla para el siguiente evento | El farmeador activa la skill en la batalla y se aplica al próximo evento que cumpla sus condiciones, como dice la letra de Double Aura ("el siguiente evento positivo") | Es la lectura literal de la letra | Contradice el criterio ("una sola skill por tirada"), y el farmeador no sabe a qué tirada se va a aplicar |

**Elegida: A.** Es lo que dice el criterio y es atómico. La letra habla del "siguiente evento positivo", y con A una Double Aura armada en una tirada que sale negativa se libera en vez de esperar al próximo positivo. Conviene dejarlo escrito como suposición.

### D2. Si no le quedan unidades

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Se rechaza la tirada | `409 SKILL_NOT_AVAILABLE` y no se guarda nada | El farmeador sabe que no tiene la skill y decide si la manda sin ella | Tiene que volver a mandarla |
| B. Se registra sin skill | La tirada entra y la skill se ignora | No se pierde el pedido | Cambia en silencio lo que pidió el farmeador, y el evento sale con otro resultado del que esperaba |

**Elegida: A.** Un pedido no debería hacer algo distinto de lo que dice. Una skill que no es suya cae en el mismo caso: no tiene unidades.

### D3. Qué se valida al armar

El ADR-0011 dice en el punto 4 que fuera de su vigencia la skill "no se compra ni se usa", y en el punto 8 que la vigencia y las condiciones se validan al procesar.

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. Habilitada, vigente y con unidades | Al armar se mira también la vigencia. Al procesar se vuelve a mirar, por si venció mientras la tirada esperaba | No se reserva una unidad que seguro se libera | Una consulta más en el registro |
| B. Habilitada y con unidades | La vigencia solo al procesar | Lo más simple | Se puede armar una skill vencida, que se reserva para liberarse después |

**Elegida: A.** Las condiciones no se pueden mirar al armar, porque dependen de la evaluación, pero la vigencia sí.

### D4. La reserva y Second Chance

Second Chance reprocesa una tirada ya procesada. Si esa tirada tenía otra skill consumida, una segunda reserva para la misma tirada choca con el `UNIQUE (roll_id)` del ADR-0011. Por la regla 4, la tabla tiene que quedar pensada para eso ahora.

| Opción | Cómo | A favor | En contra |
|---|---|---|---|
| A. `UNIQUE (roll_id)`, y Second Chance con su propio flujo | La reserva es solo para la skill que se arma al registrar. Second Chance descuenta su unidad en la transacción que invalida el evento, sin pasar por esta tabla | Sigue el ADR-0011 tal cual, y una tirada nunca tiene dos skills armadas | Second Chance consume el inventario por otro camino |
| B. Varias reservas por tirada, una sola activa | `UNIQUE (roll_id) WHERE status = 'RESERVED'` | Second Chance usa la misma tabla | Se aparta del ADR-0011, y deja la puerta abierta a armar dos skills en la misma tirada |

**Elegida: A.** No cambia el ADR-0011, y cómo se consume Second Chance se termina de decidir en su tarea.

### D5. Validaciones del armado

| Caso | Qué pasa |
|---|---|
| `skillId` que no es un UUID | `400 INVALID_ROLL` |
| La skill no existe, está deshabilitada o vencida | `409 SKILL_NOT_AVAILABLE` |
| Sin unidades disponibles, o la skill no es suya | `409 SKILL_NOT_AVAILABLE` |
| Dos tiradas a la vez con la última unidad | Pasa una sola: el `UPDATE ... WHERE available >= 1` lo garantiza. La otra recibe `409 SKILL_NOT_AVAILABLE` |
| La misma `Idempotency-Key` con otra skill | `409 IDEMPOTENCY_KEY_REUSED`, como pasa hoy con la descripción |
| Pedido repetido con la misma clave | Devuelve la tirada que ya creó y no reserva otra unidad |
| Registro correcto con skill | Una fila de reserva en `RESERVED` y en el inventario una unidad pasa de disponibles a reservadas. La operación `ROLL_REGISTERED` dice qué skill se armó |
| La pasarela de pagos caída | Se registra igual: armar no la toca |

### Otros puntos

- **El puerto:** `aura-rolls` declara en `application/ports.ts` un puerto de reserva que recibe la transacción, como `BattleParticipation`, con un adaptador en memoria para los tests (ADR-0001 regla 6, ADR-0014 punto 7). `skills` lo expone en su `index.ts`, así que en `src/index.ts` `skills` se crea antes que `aura-rolls`. Es una dependencia nueva que `dependency-cruiser` tiene que aceptar sin ciclos.
- **Dónde queda la relación tirada y skill:** solo en la reserva de `skills`, que es dueña de su tabla. `aura-rolls` no guarda el id de la skill.
- **R1:** la reserva suma un `UPDATE` y un `INSERT` por clave. No debería mover los 500 ms, pero se mide con el test de R1 que ya existe.
- **Para la tarea de aplicar la skill:** liberar la reserva cuando la IA o el Moderador rechazan pasa en `evaluation`, no en el `scoring-worker` (ADR-0006), así que necesita su propio camino hasta `skills`.
- **Para Felipe:** F19 va a querer mostrar las skills armadas y liberadas, que no tienen foto en el evento, y el punto 6 del ADR-0014 no nombra lecturas de `skills`.
- **Una skill no consumible** tiene una sola unidad, así que no se puede armar en dos tiradas pendientes a la vez. Ya lo acepta el ADR-0011.
- **Pruebas que se suman:** el pedido repetido no reserva dos veces, la skill vencida o deshabilitada se rechaza, y si algo falla después de reservar no queda ni la tirada ni la reserva.

## Acuerdo

Guillermo eligió D1.A, D2.A, D3.A y D4.A, y aprobó D5. Son detalles de implementación dentro de ADR-0001, ADR-0005 y ADR-0011, así que no hay ADR nuevo. Se implementa:

- **Tabla `skill_reservations`** de `skills`: tirada, farmeador, skill, estado (`RESERVED`, `CONSUMED`, `RELEASED`) y fechas, con `UNIQUE (roll_id)` y un `CHECK` del estado. Sin claves foráneas hacia tablas de otros módulos.
- **Reservar (D1.A, D3.A):** `skills` expone en su `index.ts` una función que recibe la transacción en curso. Mira que la skill esté habilitada y vigente, guarda la reserva y descuenta con `UPDATE inventory SET available = available - 1, reserved = reserved + 1 WHERE available >= 1`. Si no puede, falla con `SKILL_NOT_AVAILABLE` y la transacción no guarda nada (D2.A).
- **`POST /battles/{battleId}/rolls`** acepta un `skillId` opcional. `aura-rolls` declara el puerto de reserva en `application/ports.ts`, con un adaptador en memoria para los tests, y `src/index.ts` le pasa el de `skills`, que se crea antes. La reserva va en la misma transacción que la tirada, el aviso y la operación, solo cuando se creó la tirada: un pedido repetido no reserva otra unidad, y la misma clave con otra skill es `409 IDEMPOTENCY_KEY_REUSED`. La fila de reserva guarda qué skill armó el farmeador en qué tirada, y la operación `ROLL_REGISTERED` sigue diciendo quién registró la tirada: `operations` no tiene dónde guardar la skill.
- **Second Chance (D4.A):** no usa esta tabla. Su consumo se decide en su tarea.
- **Encontrado después de implementar:** armar una Second Chance al registrar la tirada la reservaba en esta tabla, lo que contradice D4.A. Guillermo decidió rechazarla con `409 SKILL_NOT_AVAILABLE`, como una skill sin unidades.
- **Pruebas:** tests unitarios del caso de uso y de la ruta con adaptadores en memoria; tests de integración de la reserva (dos tiradas a la vez con la última unidad pasa una sola, skill vencida o deshabilitada, el inventario nunca negativo, y si algo falla no queda ni la tirada ni la reserva), y el test de R1 sigue pasando. En Bruno, registrar una tirada con skill, ver el inventario con una reservada y el rechazo sin unidades.
