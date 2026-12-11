# Feature: Consultar el ranking global

- **Etapa:** 6
- **Responsable:** Federico (traspaso de Felipe)
- **Requisitos:** F12 (la otra mitad: "rankings globales"). La consulta de la batalla y su ranking ya están en `features/stage-6-battle-query.md`.

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

Federico respondió todo el cuestionario con una frase: "igual que F12 en todo, los empates no sé". "F12" es la consulta de la batalla y su ranking (`features/stage-6-battle-query.md`).

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   Igual que F12.
2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   Igual que F12.
3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Igual que F12.
4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Igual que F12.
5. **¿Qué dudas o alternativas consideraron?**

   Los empates no sé.

## Revisión del agente

Revisada contra `requirements.md` (F3, F5, F11, F12, F16, F18, F19, R1, R2, R3, R5, R6, R7, R8), `criteria.md` ("Consultas y rankings") y ADR-0001, ADR-0004, ADR-0013 y ADR-0014, con el `requirements-analyst`. "Igual que F12" cubre la letra: F12 pide "rankings globales y por batalla", y el puntaje global ya se mantiene por trigger, con las compensaciones y Second Chance (ADR-0013, ADR-0014). Lo que significa en concreto, y lo que falta:

1. **Lo que se toma de F12 tal cual.**
   - Cualquier usuario con login lo puede ver, y sin login responde 401. Es lo que la letra le da al rol Usuario: "consulta batallas, perfiles y rankings". Al ser una lectura, no va a `operations` (ADR-0004).
   - Cada fila trae la posición, el `farmerId` y el puntaje, la misma forma que `GET /battles/:id/ranking`.
   - Solo aparecen los Farmeadores con algún cambio de puntaje. En el global se cumple solo: `farmer_scores` solo tiene las filas que crea el trigger.
   - El armado: un puerto en `farmers/application/` con un `Pick` de `ScoringReads`, un adaptador en memoria para los tests y `scoring.reads` pasado desde `src/index.ts` (ADR-0014, punto 7).
2. **La ruta.** La idea no la nombra. Siguiendo F12, que cuelga el ranking del recurso que lo agrupa, sugiero `GET /farmers/ranking`. No choca con las rutas de `farmers`, que no tienen `/farmers/:id`. Es un contrato de API, así que lo confirma Federico.
3. **Los empates (la duda de la idea).** Para que el ranking global y el de la batalla numeren igual (1, 1, 3), los dos tienen que usar la misma regla, `rankingOf`. Hoy vive en `battles/domain/ranking.ts`, y `farmers` no la puede importar: `battles` ya importa de `farmers` (`LockEnabledFarmers`), así que sería un ciclo, y el lint lo rechaza (ADR-0001). Copiarla choca con la regla 5 de `AGENTS.md`, porque es el mismo concepto. Dónde vive es un límite entre módulos, así que va con `propose-decision`.
4. **El orden en `src/index.ts`.** Hoy `farmers` se arma antes que `scoring`, porque `battles` recibe `lockEnabledFarmers`. Para pasarle `scoring.reads`, `scoring` tiene que armarse antes que `farmers`. `scoring` no depende de ninguno de los dos, así que no hay ciclo.
5. **Sin paginación, como el ranking de F12.** `globalRanking()` lee toda la tabla `farmer_scores`. Tiene una fila por Farmeador con puntaje, así que es chica, pero en un pico compite con el registro de tiradas por el pool de conexiones (R1, R2). Las consultas durante el pico ya están anotadas para k6 en la etapa 9 (`TODO.md`). Si la carga muestra que pesa, se agrega un límite.
6. **Suspendidos y revocados.** Siguen en el ranking con lo que ya ganaron, porque F3 pide no alterar lo hecho antes. Mostrar el estado de su habilitación no lo pide la letra.
7. **Lo que tiene que coincidir con F12.** El puntaje global de un Farmeador es la suma de sus puntajes en `/battles/:id/ranking`, y lo garantiza el trigger del ADR-0013. Un test de integración lo comprueba.
8. **R7.** El atraso de los rankings no lo mide esta feature: es `features/stage-6-ranking-lag.md`.
9. **Pruebas y demo.** Como F12: tests unitarios del endpoint con el adaptador en memoria (401, vacío, empates), uno de integración contra la lectura real y una request de Bruno con asserts, en `npm run api-test:simulator` después de `scoring`, que muestre el ranking global y que coincide con el de la batalla.
10. **`plan.md`.** La tarea del ranking global apunta a `features/stage-6-farmer-history.md`. La separo en esta feature, porque F19 es grande y tiene sus propias preguntas, y corrijo la referencia en el mismo commit.

## Acuerdo

Lo que se implementa, después de revisar la idea entre los dos. Si incluye una decisión de arquitectura, va el ADR.

La idea de Federico con los ajustes de la revisión. No hay ADR nuevo: dónde vive la regla de posiciones es un detalle dentro del ADR-0001 y del ADR-0014, que dejan los puntajes en `scoring` y el uso de su `index.ts` a los otros módulos. El criterio quedó en `criteria.md`, "Consultas y rankings".

1. **El endpoint.** `GET /farmers/ranking`, igual que `GET /battles/:id/ranking`: cualquier usuario con login (401 sin login), y cada fila con la posición, el `farmerId` y el puntaje, de mayor a menor. Aparecen solo los Farmeadores con algún cambio de puntaje, también los suspendidos o revocados, con lo que ya ganaron (F3). Sin paginación.
2. **La regla de posiciones vive en `scoring` (opción A de `propose-decision`).** `rankingOf` pasa de `battles/domain/ranking.ts` a `scoring/domain/ranking.ts` y `scoring/index.ts` la exporta. Los empates comparten el puesto y el siguiente lo salta (1, 1, 3). Recorre los puntajes una sola vez, porque `scoring` ya los devuelve ordenados, y usa los tipos `BattleScore` y `FarmerScore` de `scoring` en lugar del `Score` de `battles`. `battles` la importa de `scoring/index.ts`, y se borra su copia.
3. **El armado, como F12.** Un puerto `FarmerScoring` en `farmers/application/ports.ts` (`Pick<ScoringReads, 'globalRanking'>`), un adaptador en memoria para los tests, y `scoring.reads` pasado desde `src/index.ts`, que arma `scoring` antes que `farmers`.
4. **El orden de trabajo.** Sumar la exportación a `scoring/index.ts` cambia el contrato entre líneas, así que va primero por PR a `develop`, con la función y su test, y lo revisa Guillermo. Después, en la línea Consultas, se mergea F12 (PR #45) y se trae `develop`, y esta feature hace el resto: `battles` usa la función de `scoring`, y `farmers` suma el puerto, el endpoint y el armado.
5. **Pruebas.** Tests unitarios de `rankingOf` (los de F12, movidos) y del endpoint con el adaptador en memoria (401, vacío y empates). Un test de integración que compruebe que el puntaje global de un Farmeador es la suma de sus puntajes en las batallas. Una request de Bruno con asserts en `npm run api-test:simulator`, después de `scoring`.
6. **`plan.md`.** La tarea del ranking global pasa a apuntar a esta feature.
