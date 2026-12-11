# Feature: conectar las batallas con las reglas de puntuación

- **Etapa:** 5 (convergencia de las líneas Núcleo y Reglas y Skills; tarea por fuera del plan de la etapa, en `TODO.md`)
- **Responsable:** Federico
- **Requisitos:** F4, F5, F8, F9, R5

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   Sin respuesta propia: Federico pidió hacer la conexión como dice el ADR-0010.

2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   "Supuse que únicamente cambiando las interfaces para que matcheen, y conectando, debería funcionar." Después de ver qué faltaba: "hagamos la conexión como dice el ADR-0010".

3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   "Si varias batallas toman la misma regla, y la primera le hace release, esa regla igual no se puede borrar."

4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Sin respuesta.

5. **¿Qué dudas o alternativas consideraron?**

   "¿No se puede hacer de la misma manera que conectamos los componentes entre line-ai y line-core?" "Cuando se hace take(), ¿se aumenta un contador o se cambia un booleano?"

## Revisión del agente

Revisión contra `requirements.md`, la letra, `criteria.md` y los ADRs, con el `requirements-analyst`.

1. **No alcanza con cambiar el adaptador.** El puerto `RulesCatalog.findUnknown` se armó antes del ADR-0010: valida los ids antes de la transacción y no escribe nada. `take` necesita el id de la batalla y la transacción en curso, así que la llamada pasa de `manage-battles.ts` a la transacción de `create` en `postgres-battles.ts`, después del `INSERT`. Motivo: si `take` falla, la batalla no tiene que quedar creada sin reglas (F4, ADR-0010 punto 5).
2. **`release` va en `transition`, solo si el `UPDATE` cambió una fila y solo para `finish` y `cancel`.** Motivo: una transición repetida o inválida no cambia nada (R4, ADR-0008), y si `release` no corre, la regla queda bloqueada para siempre (F8).
3. **Lo que plantea la pregunta 3 ya está cubierto.** `take` guarda una fila por batalla y regla en `scoring_rule_uses`. `release` completa `released_at` solo en las filas de esa batalla, y apagar una regla verifica que no quede ninguna fila sin liberar. Dos batallas con la misma regla la bloquean hasta que las dos la liberan.
4. **Errores de `take`.** `unavailable` (no existe o está apagada) puede seguir como `UNKNOWN_RULES`, con un mensaje que diga también "apagada". `repeated-combination` necesita un código propio. Motivo: cada caso de error tiene su `code` fijo (AGENTS.md, "Errores de la API").
5. **Los ids provisorios (`'base-scoring'`, …) se reemplazan por los UUID fijos del seeder de `rules` (`DEMO_RULE_IDS`)** en el seeder de batallas, en Bruno (F04 y F05) y en los tests. Motivo: el ADR-0010 (punto 9 y "Consecuencias") lo deja pendiente para la línea Núcleo.
6. **El seeder de `rules` ya carga el uso de la batalla de demo en curso**, como haría `take`. Basta con que la batalla de demo guarde esos mismos UUID en `rule_ids`, para que las dos fuentes coincidan.
7. **`battles.rule_ids` se queda.** Es lo que eligió el Organizador (ADR-0008 punto 3), y `scoring_rule_uses` es el uso que necesita `rules` (ADR-0010). Con `take` en la misma transacción, las dos coinciden siempre.
8. **Duda para el equipo, sin bloquear:** el ADR-0008 punto 3 dice "de cada regla elegida vale la versión vigente cuando se procesa cada evento". Con el ADR-0010, las reglas no se editan y una regla en uso no se apaga, así que el resultado es el mismo, pero la frase quedó desactualizada. Corregirla es decisión del equipo.
9. **Tests (R8):**
   - crear con una regla inexistente, apagada o con combinación repetida falla y no guarda la batalla;
   - finalizar y cancelar liberan, y una transición repetida no vuelve a liberar;
   - una regla de una batalla en curso no se apaga, y después de finalizar la batalla sí.

## Acuerdo

Lo acordó Federico, sin decisiones de arquitectura nuevas: todo sale del ADR-0010 (punto 5) y del ADR-0008.

1. **`take`** se llama dentro de la transacción de `create` (`postgres-battles.ts`). Si no devuelve `taken`, la batalla no se guarda.
2. **`release`** se llama dentro de `transition`, solo para `finish` y `cancel`, y solo si el `UPDATE` condicional cambió una fila. Una transición repetida no vuelve a liberar (R4).
3. **Errores**, con el status 400 que ya tiene `UNKNOWN_RULES`: `unavailable` es `UNKNOWN_RULES`, con un mensaje que dice también "apagadas", y `repeated-combination` es `REPEATED_RULE_COMBINATION`.
4. **`index.ts`** le pasa a `createBattlesModule` el acceso de `rules` (`createBattleRulesAccess`). Se borran el puerto `RulesCatalog` y el catálogo en memoria, y los tests unitarios usan un `BattleRules` en memoria.
5. **Ids:** los ids provisorios se cambian por los `DEMO_RULE_IDS` en el seeder de batallas, en Bruno (F04 y F05) y en los tests. `battles.rule_ids` se queda como lo que eligió el Organizador.
6. **Tests de integración:** crear con una regla inexistente, apagada o con combinación repetida falla sin guardar nada; finalizar y cancelar liberan, y la transición repetida no vuelve a liberar; una regla de una batalla en curso no se apaga, y después de finalizarla sí.
7. **Bruno:** un request para la combinación repetida y otro que apaga una regla después de finalizar la batalla.

La frase del ADR-0008 (punto 3) sobre "la versión vigente cuando se procesa cada evento" queda como pendiente en `TODO.md`, para que el equipo decida si se corrige.
