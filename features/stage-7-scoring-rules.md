# Feature: Reglas de puntuación y categorías

- **Etapa:** 7
- **Responsable:** Felipe
- **Requisitos:** F8, F4 (las reglas que elige la batalla), R5, R6 (parte: quién cambió las reglas de puntuación y las categorías)

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

Redacción ordenada por el agente a pedido de Felipe, ya que provienen de una larga discusión; las ideas son suyas, después de discutirlas con Federico. Reemplaza a una primera idea de juegos de reglas completos con versiones, que quedó en las opciones rechazadas del ADR-0010.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   El Administrador crea y apaga reglas, y crea y borra categorías, sin cambiar código. Una regla es una sola combinación con su valor: (categoría, impacto, magnitud) → valor. No es una tabla. Es lo mismo que la letra llama "regla" en su ejemplo: "si la regla vigente establece que Deportiva + Positivo + Épica = 1.000 Aura". Al crear una batalla, el Organizador elige una o más reglas, solo entre las vigentes.
2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   Cada regla tiene un UUID, la categoría guardada como texto, el impacto (positivo o negativo), la magnitud (Menor, Media, Alta o Épica), el valor y un booleano que dice si está vigente. Quién la creó y quién la apagó queda en `operations`. Si el impacto es positivo, el valor es mayor o igual a 0; si es negativo, menor o igual a 0. El 0 vale en los dos casos. En el catálogo general puede haber varias reglas con la misma combinación y distinto valor.

   Una regla es vigente desde que se crea hasta que el Administrador la apaga. No se programan reglas a futuro y no se puede volver a activar una regla apagada. Si quiero cambiar un valor, apago la regla y creo otra. Una regla se puede apagar solo si ninguna batalla en juego la usa; si alguna la usa, hay que esperar a que termine, y no se programa el apagado. "Terminar" es pasar a Finalizada o Cancelada. Según el ADR de Federico, una batalla vencida sigue En curso hasta que el Organizador la finaliza, así que la regla queda bloqueada hasta ese momento. Apagar es cambiar el booleano.

   La regla es historia (ADR-0002): un trigger en la base deja cambiar solo el booleano, y solo de vigente a no vigente. Cualquier otro cambio, incluido reactivarla o tocar la categoría, el impacto, la magnitud o el valor, se rechaza, y un `DELETE` también. Así, los eventos viejos siempre se pueden explicar (F19, R5), y que no se pueda reactivar lo garantiza la base. Esto usa la excepción que el ADR-0002 ya prevé para una columna de estado en una tabla de historia.

   Dentro de una misma batalla no puede haber dos reglas con la misma combinación, y las reglas de una batalla no cambian después de crearla. La "versión de reglas" que nombra la letra es el conjunto de reglas de la batalla, no una entidad aparte que se consulta por número. Para saber si una regla está en uso, `rules` no le puede preguntar a `battles`, porque `battles` ya depende de `rules` y se armaría un ciclo (ADR-0001). `battles` le avisa a `rules`, por su interfaz pública y en la misma transacción, cuando una batalla toma reglas y cuando termina o se cancela, y `rules` guarda en su propia tabla qué reglas están en uso. El control de que no se repita una combinación en la batalla se puede hacer en ese mismo aviso. La parte de `battles` la hace Federico.

   La tirada se evalúa con las reglas de su batalla: se usa la regla que coincide con su combinación, y si ninguna coincide, el valor base es 0. El evento conserva la versión de reglas a través de su batalla. Si además conviene guardar en el evento qué regla aplicó y cuánto dio, se decide en la etapa 5. Las Skills (F16, etapa 8) se aplican sobre ese valor base.

   Cada categoría tiene nombre y descripción; la IA usa la descripción en la rúbrica. Se pueden crear libremente, y se pueden borrar solo si ninguna regla vigente las usa. Borrarla no rompe la historia: la regla guarda la categoría como texto, y cada evaluación guarda las categorías que se le pasaron a la IA. Para crear una regla, su categoría tiene que existir. La IA recibe la lista de todas las categorías existentes, no solo las de la batalla. El puerto de Guillermo (`CategoryCatalog.list()`) queda como está: en la etapa 7 solo se cambia el adaptador para que las pida a `rules`. Si la IA clasifica una tirada en una categoría que ninguna regla de la batalla tiene, vale 0.
3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   - Apagar una regla que usa una batalla en juego: se rechaza.
   - Apagar dos veces la misma regla: la segunda no cambia nada (`UPDATE` condicional).
   - Un Administrador apaga una regla mientras un Organizador crea una batalla que la elige: se resuelve en la base con un bloqueo, igual que la suspensión del Farmeador en el ADR de Federico.
   - Borrar una categoría mientras alguien crea una regla con esa categoría: también se resuelve en la base.
   - Borrar una categoría que usa una regla vigente: se rechaza.
   - Crear una regla con una categoría inexistente, un impacto o una magnitud inválidos, o un valor con el signo equivocado: se rechaza.
   - Elegir para una batalla una regla apagada o dos reglas con la misma combinación: se rechaza.
   - Cualquiera de estas operaciones sin ser Administrador: se rechaza. Solo el Administrador crea y apaga reglas, y crea y borra categorías, y cada operación queda en `operations` con quién la hizo.
4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Tests unitarios, de integración (incluido uno que demuestre que la base rechaza los cambios prohibidos sobre una regla) y Bruno. En la colección: crear categorías y reglas, intentar un valor inválido, intentarlo sin ser Administrador, intentar apagar una regla en uso, intentar borrar una categoría que usa una regla vigente, y apagar una regla libre y ver que ya no aparece entre las vigentes. La parte de tiradas calculadas con reglas distintas queda para la demo final, con F9 y F19.
5. **¿Qué dudas o alternativas consideraron?**

   Descartamos los juegos de reglas completos con versiones, número correlativo y "hasta" derivado; que una versión tenga un valor para cada combinación; las categorías activas y desactivadas; y que una categoría no pueda salir de un juego. Con esto ya no hace falta cambiar el punto 3 del ADR de batallas de Federico, porque dice "una o más reglas", ni el puerto de categorías de Guillermo. Quedaba por decidir el seeder: las reglas las puede crear la colección de Bruno, pero hay que sembrar al menos las 7 categorías de la letra, porque si no, cuando el adaptador de la IA pase a pedírselas a `rules`, va a recibir una lista vacía y toda evaluación va a salir inválida.

## Revisión del agente

Qué falta o choca con `requirements.md`, `criteria.md` o los ADRs, y qué cambios sugiere, cada uno con su motivo.

Revisada contra `requirements.md`, `criteria.md`, los ADRs 0001 a 0004 de `develop` y los ADRs aceptados de las ramas `feature/line-core` (batallas) y `feature/line-ai` (evaluación con IA). La primera revisión, sobre la idea de juegos versionados, quedó resuelta con la idea nueva.

### Choques

1. **`criteria.md` ya no coincide.** El segundo párrafo de "Puntaje, reglas y trazabilidad" dice que las reglas se versionan en tablas, con "desde cuándo y hasta cuándo". **Sugerencia:** que el equipo lo reescriba con sus palabras. Motivo: el agente parte del criterio y no lo escribe.
2. **El resumen de F8 en `requirements.md` decía "cada combinación"**, y la letra dice "combinaciones". **Sugerencia:** corregirlo (hecho, con el ok de Felipe). Motivo: sin ese cambio, el valor 0 para una combinación sin regla contradice el resumen.

### Lo que falta

3. **Cómo se toman los bloqueos.** Apagar una regla tiene que tomarla primero con `FOR UPDATE` y recién después mirar si está en uso, en otra sentencia. El aviso de `battles` toma las reglas con `FOR SHARE` y verifica que sigan vigentes. **Motivo:** un único `UPDATE ... WHERE NOT EXISTS (uso)` no alcanza, porque en `READ COMMITTED`, cuando el `UPDATE` espera un bloqueo, Postgres vuelve a mirar la fila pero no vuelve a correr la subconsulta. Para borrar una categoría vale lo mismo: crear una regla toma la categoría con `FOR SHARE`.
4. **Que no se repita una combinación en la batalla.** **Sugerencia:** un `UNIQUE (batalla, categoría, impacto, magnitud)` en la tabla de uso de `rules`. Motivo: que lo garantice la base (ADR-0002), también con dos pedidos a la vez.
5. **El nombre de una categoría es único entre las que existen.** Si se borra una categoría y después se crea otra con el mismo nombre, las reglas apagadas viejas quedan asociadas por el texto. **Sugerencia:** aceptarlo y anotarlo como consecuencia. Motivo: no rompe la historia, porque la regla y la evaluación guardan el texto.
6. **El orden de la colección de Bruno.** Las carpetas corren en orden, y la de F04 va antes que la de F08: cuando la colección crea una batalla, todavía no hay reglas. **Sugerencia:** sembrar, además de las 7 categorías, unas pocas reglas con UUIDs fijos. Motivo: Federico y la colección tienen ids para crear batallas desde el arranque.

### Lo que está bien y conviene dejar escrito el porqué

7. **Apagar en lugar de editar.** Con el trigger, la base garantiza que una regla usada por un evento no cambia ni se reactiva (R5, F19).
8. **El aviso de `battles` a `rules`.** Evita el ciclo entre módulos (ADR-0001) y deja en `rules` la garantía de "no se apaga una regla en uso".
9. **Valor 0 sin regla.** Ningún evento se queda sin valor base, aunque la IA elija una categoría que la batalla no tiene.
10. **R6:** cada operación del Administrador queda en `operations` en la misma transacción (ADR-0004), y el resto recibe `403`.

## Acuerdo

Lo que se implementa, después de revisar la idea entre los dos. Si incluye una decisión de arquitectura, va el ADR.

Acordado con Felipe, que lo discutió con Federico. Es una decisión de arquitectura: va al ADR-0010.

1. **Regla.** Una combinación (categoría como texto, impacto, magnitud) con su valor, su UUID y un booleano de vigente. Con impacto positivo el valor es ≥ 0, y con negativo es ≤ 0. Puede haber varias reglas con la misma combinación en el catálogo.
2. **Vigencia.** Desde que se crea hasta que el Administrador la apaga. No se programa ni se reactiva. Para cambiar un valor, se apaga la regla y se crea otra.
3. **Historia.** Un trigger deja cambiar solo el booleano, y solo de vigente a no vigente; rechaza cualquier otro `UPDATE` y el `DELETE` (excepción prevista en ADR-0002). Un test de integración lo demuestra.
4. **Apagar.** Solo si ninguna batalla en juego (ni Finalizada ni Cancelada) la usa. Apagarla dos veces no cambia nada (`UPDATE` condicional). Se toma la regla con `FOR UPDATE` antes de mirar si está en uso.
5. **Reglas y batallas.** El Organizador elige una o más reglas vigentes al crear la batalla, sin combinaciones repetidas, y no cambian después. `battles` avisa a `rules`, por su interfaz pública y en la misma transacción, cuando una batalla toma reglas y cuando termina o se cancela. `rules` guarda el uso en su propia tabla, con un `UNIQUE (batalla, categoría, impacto, magnitud)`, y toma las reglas con `FOR SHARE` para verificar que sigan vigentes. La tabla de uso es historia: liberar no borra, completa una sola vez la columna "liberada en", y "en uso" es "tomada y no liberada". Una tirada procesada después de finalizar la batalla usa igual las reglas de la batalla. La parte de `battles` la hace Federico.
6. **Cálculo.** Se usa la regla de la batalla que coincide con la combinación de la tirada; si ninguna coincide, el valor base es 0 y el evento se genera igual. La "versión de reglas" de la letra es el conjunto de reglas de la batalla. Si el evento guarda además qué regla aplicó, se decide en la etapa 5.
7. **Categorías.** Nombre (único entre las existentes) y descripción. Se crean libremente y se borran solo si ninguna regla vigente las usa. Crear una regla exige que su categoría exista y la toma con `FOR SHARE`. La IA recibe todas las categorías existentes, por el puerto de Guillermo sin cambios.
8. **Permisos y R6.** Solo el Administrador crea y apaga reglas, y crea y borra categorías (`403` para el resto). Cada operación queda en `operations` con quién la hizo, en la misma transacción (ADR-0004).
9. **Seeder.** Las 7 categorías de la letra, con las descripciones del adaptador actual de la IA, y unas pocas reglas con UUIDs fijos para crear batallas.
10. **Pruebas y demo.** Unitarios, integración (con el del trigger y los de concurrencia) y la colección de Bruno de la pregunta 4.

**Queda abierto:**

- Con Federico: las dos llamadas de `battles` a `rules` y los UUIDs fijos del seeder.
- Para la etapa 8: si se borra la categoría "Cringe", la Skill Anti-Cringe (F16) deja de tener efecto.
