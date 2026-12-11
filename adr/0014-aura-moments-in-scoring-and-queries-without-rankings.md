# ADR-0014 - Aura Moments en `scoring`, consultas en `battles` y `farmers`, y contrato de lectura acordado antes de la convergencia

## Equipo

- Federico Vareika

## Fuerzas

- **"Detecta situaciones relevantes (cambio de líder, empate, remontada, racha positiva, pérdida extraordinaria, récord)" y "cada situación detectada genera un Aura Moment consultable desde la batalla"** (F11). Generar implica guardarlo. Detectar un cambio de líder o un empate necesita el puntaje de todos los Farmeadores de la batalla antes y después de cada cambio, en orden.
- **"Estado, participantes, puntajes, últimos eventos y Aura Moments de una batalla" y "rankings globales y por batalla"** (F12). El estado y los participantes son de `battles` (ADR-0008); los puntajes y los eventos, de `scoring` (ADR-0013).
- **"Explicar el puntaje actual de un participante a partir de sus tiradas, evaluaciones, Eventos de Aura, reglas y Skills utilizadas"** (F19). Cruza `aura-rolls`, `evaluation`, `rules`, `skills` y `scoring`.
- **Las correcciones también mueven el puntaje.** La anulación de una impugnación "no elimina ni modifica el evento original; genera un movimiento compensatorio" (F18), y Second Chance "permite solicitar un nuevo procesamiento de una tirada" (F16): el evento anterior deja de ser válido y la tirada genera otro (F9). Los Aura Moments y el historial tienen que verlos en el mismo orden que los eventos (R5).
- **El ADR-0013 deja pendiente "el orden de los eventos entre Farmeadores de una misma batalla"** para el cambio de líder. Hoy cada transacción bloquea solo la fila de su Farmeador, así que dos eventos de la misma batalla a la vez pueden leer el mismo "antes" de los demás y detectar dos veces el mismo cambio de líder, o ninguno.
- **Decisiones previas:**
  - el ADR-0001 deja F11, F12 y F19 en `rankings`, con cada tabla de un solo módulo, y prevé "modelos de lectura en la etapa 6" si las lecturas que cruzan módulos hacen falta;
  - el ADR-0002 protege la historia con triggers;
  - el ADR-0004 no registra en `operations` lo que el sistema hace solo;
  - el ADR-0013 guarda el evento, el puntaje por batalla y el global (por trigger) en `scoring`, en una transacción del `scoring-worker`, y cada evento con su puntaje antes y después.
- **Criterio del equipo:**
  - "Los rankings los vamos a mantener actualizados, tanto el por batalla como el global [...] El retraso esperado es ninguno";
  - "No se puede updatear rankings directamente post evento? Sin tener que subir cosas a un outbox o algo. A fin y a cabo es llamar a un módulo y si hay un cambio de líder se crea un aura moment";
  - "Scoring define los aura moments. De esta forma no se necesita listener y es todo directo";
  - "Los rankings pueden vivir en el modulo de farmeadores, donde un farmeador tiene un score, y ranking";
  - "[...] acordar las interfaces/contratos entre las dependencias de las etapas [...] asi la etapa 6 se puede desarrollar usando mocks o simuladores del modulo "x". Y a la vez, se puede desarrollar la etapa 8 para que cumpla la funcionalidad definida. Alcanza con los adaptadores";
  - para corregir, "un nuevo movimiento que compense el movimiento que se quiere corregir, sin alterar el movimiento original".
- **La convergencia la hacen tres integrantes a la vez:** las etapas 8 (F16, F18, F9 final), 6 (F11, F12, F19) y 9 (R2, R7, R8). Si cada etapa inventa su puerto, conectarlas obliga a adaptar lo hecho, como pasó con los ids provisorios de reglas en `battles`.
- **La espera de una tirada no puede crecer** (R1, R2): lo que se sume al procesamiento del evento corre en el worker, no en el registro.

**Requisitos relacionados:** F11, F12, F19. Más adelante, F9 (última parte), F16, F18. Indirectamente, F10, R1, R2, R4, R5 y R7.

## Decisión

Nosotros resolveremos las consultas y los Aura Moments así, y fijaremos su contrato antes de arrancar las etapas de la convergencia:

1. **Sin módulo `rankings`.** Este ADR reemplaza en parte al ADR-0001: la fila de `rankings` de su tabla de módulos, que queda así:
   - F11 pasa a `scoring`;
   - F12 pasa a `battles`, que suma a su estado y sus participantes los puntajes, los últimos cambios y los Aura Moments que lee de `scoring`;
   - el ranking global y F19 pasan a `farmers`, que los lee de `scoring`, `aura-rolls` y `evaluation`.

   Los puntajes y sus tablas siguen en `scoring` con su trigger, como dice el ADR-0013. `battles` y `farmers` solo leen.
2. **Un cambio de puntaje es un evento o una compensación.** `scoring` los trata igual hacia afuera: un `ScoreChange` con el tipo (`event` o `compensation`), el evento al que pertenece, la batalla, el Farmeador, el número de orden en la batalla, el monto y el puntaje antes y después. Toda corrección que mueve el puntaje es una compensación, como pide el criterio: la anulación de una impugnación (F18), que no invalida el evento, y, en Second Chance, la resta del evento que se invalida antes del evento nuevo de la tirada (F9, F16). Por eso el contrato no necesita otro tipo.
3. **Los cambios de una batalla se serializan.** Una tabla `battle_sequences` de `scoring` tiene una fila por batalla con el último número de orden. La crea `scoring` con `INSERT ... ON CONFLICT DO NOTHING` en el primer cambio de la batalla, como el puntaje del ADR-0013, sin pedirle nada a `battles`. Cada transacción que cambia un puntaje empieza bloqueándola (`SELECT ... FOR UPDATE`) y toma el número siguiente. Los eventos y las compensaciones guardan ese número (`sequence`), con `UNIQUE (battle_id, sequence)`. Esto completa el orden de bloqueos del ADR-0013 con un primer paso: la fila de `battle_sequences`, el puntaje del Farmeador en la batalla, la reserva y el inventario de la Skill (etapa 8) y por último el global, por el trigger.
4. **`scoring` detecta y guarda los Aura Moments en la misma transacción.**
   - Después de guardar un cambio, y solo si se insertó (un aviso repetido no genera nada, R4), llama a una función de dominio pura, `detectAuraMoments`, con el puntaje de la batalla antes del cambio y el `ScoreChange`. La función devuelve los Aura Moments, que se guardan en la tabla `aura_moments` de `scoring`.
   - Cada Aura Moment guarda su tipo (uno de los seis de F11), la batalla, el Farmeador, el cambio que lo disparó y su número de orden, y el detalle que lo explica.
   - Es historia: un trigger rechaza `UPDATE`, `DELETE` y `TRUNCATE` (ADR-0002).
   - Los umbrales de cada tipo y si una compensación puede generar un Aura Moment los decide la etapa 6, dentro de esa función.
   - No va a `operations` (ADR-0004): lo hace el sistema solo.
5. **El contrato de lectura de `scoring`.** El `index.ts` de `scoring` expone:
   - el puntaje de una batalla por Farmeador;
   - el ranking global;
   - los últimos cambios de una batalla, en orden;
   - los Aura Moments de una batalla;
   - los cambios de un Farmeador con su evento completo: clasificación, quién evaluó (IA o Moderador) y el id de esa evaluación o decisión, los ids de las reglas, la Skill aplicada y la invalidación.

   El `AuraEvent` toma desde ahora su forma final, con el campo de la etapa 8 vacío: la foto de la Skill aplicada (ADR-0011). La invalidación sigue siendo `invalidated_at` del ADR-0013, que solo completa Second Chance. El movimiento compensatorio también toma su forma final: el evento que compensa, la impugnación que lo originó (vacía en Second Chance), el monto, el puntaje antes y después y su número de orden.
6. **Las lecturas para F19 de `aura-rolls`, `evaluation` y `rules`** las agrega quien haga F19, en la etapa 6, al `index.ts` de cada módulo, y el dueño del módulo revisa el PR. No forman parte del contrato que se publica antes de arrancar, porque esos módulos ya están terminados y la etapa 8 solo toca `aura-rolls` y `evaluation` si Second Chance lo necesita. Son: las tiradas de un Farmeador; el contenido de la evaluación de la IA o de la decisión del Moderador cuyo id guarda el evento (confianza, motivo); y las reglas por id (combinación y valor), porque el evento las guarda solo por id (ADR-0013).
7. **`battles` y `farmers` reciben las lecturas desde `src/index.ts`.** Cada uno declara en `application/` el puerto que usa, con los tipos del `index.ts` del proveedor, y `src/index.ts` le pasa la implementación, como `aura-rolls` recibe `battles.participation`. Así cada etapa prueba contra un adaptador en memoria propio, y no hay ciclo aunque `scoring` llegue a necesitar algo de ellos.
8. **El contrato se publica antes de abrir las ramas de la convergencia.** Un primer cambio a `develop` deja:
   - los tipos y las firmas de los puntos 2 y 5;
   - la migración con `battle_sequences`, la columna `sequence`, `aura_moments` y la tabla de compensaciones;
   - `detectAuraMoments` devolviendo una lista vacía, ya llamada en la transacción;
   - las lecturas que las tablas de hoy ya pueden responder.

   Después, la etapa 8 completa `scoring` y `skills`, y la etapa 6 completa `detectAuraMoments`, F12 en `battles` y F19 y el ranking global en `farmers`, contra adaptadores en memoria de `scoring`. Las lecturas del punto 6 las agrega la etapa 6 sobre los módulos reales. Cómo se publica y cómo se cambia el contrato es forma de trabajo, y va en "Cómo trabajamos" de `AGENTS.md`.

## Justificación

Detectar los Aura Moments en la transacción del evento es lo que pide el criterio: "llamar a un módulo y si hay un cambio de líder se crea un aura moment", sin outbox y "todo directo". `scoring` ya tiene bloqueado el puntaje de la batalla y sabe el antes y el después de cada cambio (ADR-0013), así que es el único módulo que puede detectarlos sin pedirle esa información a otro y sin atraso. Que el Aura Moment se guarde junto con el evento y el puntaje hace que existan juntos o no existan (ADR-0002), y que un aviso repetido no los duplique.

Serializar los cambios de una batalla es lo que hace correcta la detección: el cambio de líder y el empate dependen del puntaje de los demás Farmeadores, y sin un orden dos transacciones pueden leer el mismo estado. El número de orden resuelve además el pendiente del ADR-0013 y le da a F12 y F19 una secuencia única de eventos y compensaciones. Se bloquea una fila por batalla, no la tabla de puntajes, para que batallas distintas sigan en paralelo.

Las consultas van al módulo dueño de lo que el usuario consulta. F12 es "consultar batalla", y su estado y sus participantes ya son de `battles`. El ranking global y el historial explican el puntaje de un Farmeador, que es lo que dice el criterio ("un farmeador tiene un score, y ranking"). Sin `rankings` hay un módulo menos y un contrato menos, y `battles` y `farmers` solo leen, así que no se duplica ningún dato.

Fijar el contrato antes es lo que pide el criterio para trabajar en paralelo. La forma final del evento y de la compensación se fija ahora, con los campos de la etapa 8 vacíos (regla 4). La migración va en el primer cambio para que las dos ramas partan del mismo schema y no choquen sus migraciones. La función de detección es pura y vive en su propio archivo: la etapa 6 la completa con tests unitarios sin tocar la transacción, que es lo que cambia la etapa 8.

Recibir las lecturas desde `src/index.ts` sigue la forma que ya usa `aura-rolls` con `battles`. Hace que el adaptador en memoria sea un objeto con las mismas funciones, como pide el criterio ("alcanza con los adaptadores"), y no ata `battles` ni `farmers` a la construcción de `scoring`.

Suposiciones:

- El ranking global sigue siendo la suma de los puntajes del Farmeador en todas sus batallas, incluidas las canceladas (ADR-0013).
- Una batalla tiene pocos participantes, así que detectar sobre el puntaje de toda la batalla en cada cambio es barato.
- El `scoring-worker` procesa varios avisos a la vez (`SCORING_CONCURRENCY`), así que dos eventos de una misma batalla pueden correr juntos: por eso hace falta el bloqueo. Esperarlo cuesta lo que tarda la transacción de un evento, milisegundos, en el worker.

### Impacto en los atributos de calidad (ISO/IEC 25010:2023)

| Característica | Efecto | Justificación |
|---|---|---|
| Adecuación funcional | + | F11 se detecta sin atraso y en orden, también con las compensaciones de F18. F12 (en `battles`, con el ranking por batalla) y F19 y el ranking global (en `farmers`) quedan con un dueño. |
| Eficiencia de desempeño | − | Los eventos de una misma batalla se procesan de a uno: en un pico concentrado en una batalla (R2), su puntaje se atrasa más que sin el bloqueo. No afecta el registro de tiradas (R1, R2), y las batallas distintas siguen en paralelo. Cada cambio suma una detección en memoria sobre pocos participantes. |
| Compatibilidad | = | Sin integraciones nuevas: todo corre en el mismo proceso y la misma base. |
| Capacidad de interacción | + | El Aura Moment se ve en la consulta de la batalla (F12) en cuanto se ve el puntaje que lo generó (F11). |
| Fiabilidad | + | El evento o la compensación, el puntaje y el Aura Moment se guardan juntos o nada, y un aviso repetido no genera un Aura Moment (R4). |
| Seguridad | + | Cada Aura Moment apunta al cambio que lo disparó, y los dos son historia protegida en la base (R5). |
| Mantenibilidad | = | Hay un módulo y un contrato menos, y la detección es una función pura que se prueba sola. Como costo, `scoring` suma F11, el riesgo de concentración que ya marcaba el ADR-0001, y los Aura Moments quedan atados a su transacción: pasarlos a otro módulo, o hacerlos asincrónicos, obligaría a mover su tabla. La letra no lo pide. |
| Flexibilidad | = | Sin efecto. |
| Protección (safety) | = | Sin impacto. |

## Estado

Aceptada. Reemplaza en parte al ADR-0001 (el módulo `rankings`) y al ADR-0013 (punto 8).

## Consecuencias

- Se adoptó por: los Aura Moments se generan sin atraso, junto con el cambio que los dispara, y en orden (F11).
- Se adoptó por: las consultas quedan donde está lo que se consulta (la batalla en `battles`, el Farmeador en `farmers`), sin copiar datos.
- Se adoptó por: las etapas 6 y 8 se desarrollan en paralelo contra un contrato fijo, con adaptadores en memoria.
- Se adoptó por: resuelve el orden entre Farmeadores que el ADR-0013 dejaba pendiente.
- Se adoptó a pesar de: `scoring` concentra F9, F10, F11, F16 y F18. Lo mitiga que la detección sea una función de dominio aparte.
- Se adoptó a pesar de: los eventos de una misma batalla esperan el bloqueo de su fila de `battle_sequences`.
- Se adoptó a pesar de: fijar el contrato adelanta parte del diseño de la etapa 8: que Second Chance compense el evento invalidado, y la forma de la compensación.
- Riesgo: `battles` importa hoy los tipos de `farmers` y de `rules` (`import type` desde su `index.ts`, como permite el ADR-0001), y este ADR pide recibir las lecturas por `src/index.ts`. Conviven las dos formas hasta que el equipo decida si unificarlas (regla 5 de `AGENTS.md`).
- Riesgo: si el récord resulta global, el bloqueo por batalla no lo serializa, y dos batallas podrían declarar el mismo récord a la vez. Lo resuelve la etapa 6 junto con el pendiente siguiente.
- Riesgo: la etapa 6 agrega lecturas a `aura-rolls`, `evaluation` y `rules` mientras la etapa 8 puede tocar `aura-rolls` y `evaluation` por Second Chance (ADR-0005, ADR-0006). Se coordina en la revisión del dueño del módulo.
- Pendiente: los umbrales de cada Aura Moment, si una compensación puede generarlos y si el récord es de la batalla o global, en la etapa 6.
- Pendiente: el ADR-0009 deja a la etapa 6 cómo se mide el atraso de rankings (R7). Con esta decisión el ranking cambia en la transacción del evento, así que el atraso es el que va del aviso "tirada evaluada" a su evento. Qué métrica lo muestra se decide en la etapa 6 o la 9.
- El ADR-0001 (tabla de módulos) y el ADR-0013 (punto 8 y su justificación) siguen nombrando `rankings`: su estado y `adr/README.md` dicen que este ADR los reemplaza en parte.
- Se implementa ahora, en el cambio de contrato: los tipos y firmas, la migración, `detectAuraMoments` vacía y llamada en la transacción, el bloqueo por batalla con su número de orden y las lecturas que ya se pueden responder.
- Se implementa después: la Skill aplicada, la invalidación y las compensaciones (etapa 8); la detección, F12 y F19 (etapa 6); y la conexión de los adaptadores reales en `src/index.ts`, al juntar las etapas.

### Opción rechazada: módulo `rankings` como oyente de `scoring`

`scoring` declararía un puerto `ScoreChangeListener` que llamaría en la transacción, y `rankings` lo implementaría, guardaría los Aura Moments y respondería F12 y F19. Respeta el reparto del ADR-0001 tal como está, pero suma un módulo, un puerto y su conexión, y el criterio pidió que no hubiera oyente y que `scoring` definiera los Aura Moments.

### Opción rechazada: `rankings` dueño de los puntajes, con `recordScoreChange`

`scoring` llamaría a `rankings.recordScoreChange`, que actualizaría los puntajes y devolvería lo necesario para detectar el Aura Moment. Obligaba a mover las tablas de puntaje y su trigger fuera de `scoring` (reemplazar parte del ADR-0013). Además, como `scoring` importaría a `rankings`, `rankings` no podría leer los eventos para F12 y F19 sin un ciclo, salvo copiándolos. La información que devolvería ya la tiene `scoring` en su transacción.

### Opción rechazada: el puntaje global guardado en `farmers`

`scoring` llamaría a `farmers` en la transacción para sumar el global. Iba en contra del criterio ("un trigger en la base actualiza el global [...] así las dos tablas no se pueden desincronizar"): un trigger de una tabla de `scoring` no puede escribir en una de `farmers` sin romper "una tabla, un dueño", y un camino que olvide la llamada, como una compensación, desincronizaría el global.

### Opción rechazada: Aura Moments por aviso del outbox

`scoring` publicaría "puntaje cambiado" y otro módulo detectaría los Aura Moments en su propia transacción. Separa los módulos, pero suma un aviso que no se puede perder ni duplicar y un atraso que el criterio no quiere ("Sin tener que subir cosas a un outbox").

### Opción rechazada: Aura Moments calculados al consultar

Se recorrerían los cambios de la batalla en cada consulta. No guarda nada, pero F11 pide que "cada situación detectada genera un Aura Moment", y cada consulta recorrería la historia completa de la batalla, que en los picos (R2) compite con el registro.

## Material de referencia

- Letra del obligatorio: F11, F12, F18 y F19 de la rúbrica.
- ADR-0001, ADR-0002, ADR-0004, ADR-0008, ADR-0011 y ADR-0013.
- `patterns.md`: monolito modular y hexagonal (puertos y adaptadores).
- [Documentación de PostgreSQL: bloqueo explícito de filas](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS).
- Plantilla basada en [ADR-template de Paulo Merson](https://github.com/pmerson/ADR-template/blob/master/ADR-template_es-ES.md).
