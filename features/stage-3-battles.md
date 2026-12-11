# Feature: Batallas

- **Etapa:** 3
- **Responsable:** Federico
- **Requisitos:** F4 y F5. Cubre las cuatro tareas de `plan.md`.

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   Se pueden crear batallas, gestionarlas, settear que farmeadores van a jugar en ella, y manejar sus etapas (todo esto un organizador).
2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   La modalidad es únicamente una variable (en un principio de texto) que se settea, diciendo como se pelea la batalla. Esta no define nada en un principio. (Si estás en desacuerdo dime)
   El organizador únicamente
   Las reglas se eligen agregando una por una de un listado de reglas que ya existe. Si estoy entendiendo mal dime
3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Un participante es suspendido mientras de crea la batalla. Se intentan modificar las reglas una vez empezada la batalla.
4. **¿Cómo se prueba y cómo se muestra en la demo?**

   (Sin respuesta.)
5. **¿Qué dudas o alternativas consideraron?**

   (Sin respuesta.)

## Revisión del agente

Qué falta o choca con `requirements.md`, `criteria.md` o los ADRs, y qué cambios sugiere, cada uno con su motivo.

Revisada con el `requirements-analyst` contra `requirements.md`, `criteria.md` y los ADRs 0001 a 0005.

### Requisitos que tocan la pieza

- **Ahora:** F4 y F5; F3 (no se agrega a un Farmeador suspendido, ni en carrera con el aviso); R4 (una creación o una transición repetida no duplica nada); R6 (solo el Organizador, y cada cambio en `operations`).
- **Más adelante:** F6 (tiradas solo en batalla activa y de un participante, en cada tirada: R1 y R2), F8 y F9 (las reglas), F10 (el puntaje es de `scoring`, no de `battles`), F11, F12 y F19 (consultas), F18 (quién participa).

### Qué falta o choca, y qué sugiero

1. **Modalidad como texto libre:** de acuerdo. La letra no define modalidades, así que inventarlas iría contra la regla 4.
2. **Qué son las "reglas" de F4.** La letra solo define las reglas de puntuación de F8: un valor por cada combinación de categoría, impacto y magnitud, con su vigencia, que configura el Administrador. F9 dice que el evento *"aplica la versión de reglas vigente"*. Si la batalla elige reglas de un listado, hay que decidir cómo convive eso con la vigencia. Opciones:
   - **(a) La batalla elige reglas del catálogo de F8, y de cada una vale la versión vigente.** Es tu idea, y respeta F8: una versión nueva de una regla elegida afecta a los eventos que se procesan después;
   - (b) las reglas de F4 son otra cosa, propia de la batalla, y la puntuación usa siempre todas las reglas globales vigentes. Hay que inventar qué son, y eso va contra la regla 4;
   - (c) la batalla fija una versión al crearse. Choca con F8.

   **Sugerencia: (a).** El catálogo es de `rules`, la etapa 7 de Felipe, así que `battles` lo usa por un puerto, con un adaptador en memoria hasta que `rules` llegue a `develop`. Qué identificador se guarda (regla o versión) se acuerda con Felipe.
3. **Cambiar las reglas con la batalla empezada.** **Sugerencia:** las reglas se eligen al crear la batalla y no se cambian después. F4 y F5 no piden editar una batalla, y así no hay que resolver qué pasa a mitad de camino.
4. **Quién cambia los estados.** La frase "El organizador únicamente" quedó cortada. Si solo el Organizador cambia los estados, F5 (*"no se aceptan tiradas fuera del período activo"*) y la fecha de inicio y la duración de F4 pueden quedar desparejas: una batalla En curso pasada su duración aceptaría tiradas. **Sugerencia, que respeta tu idea:**
   - el Organizador inicia, finaliza o cancela;
   - no puede iniciar antes de la fecha de inicio;
   - "activa" es En curso **y** dentro de la ventana de inicio más duración. Así F6 rechaza las tiradas fuera del período aunque el Organizador no haya finalizado.

   Transiciones válidas: Creada → En curso o Cancelada; En curso → Finalizada o Cancelada. Finalizada y Cancelada son finales.
5. **Un participante suspendido con la batalla creada o en curso.** Por F3 (*"sin alterar las hechas antes"*), **sugerencia:** sigue en la batalla y en su historia, pero no puede registrar tiradas nuevas, porque F6 mira el rol Farmeador (ADR-0007). La batalla puede iniciarse igual.
6. **La carrera entre la suspensión y la creación** (ADR-0002, ADR-0007): `farmers` expone en su `index.ts` una consulta de habilitación que recibe la transacción y bloquea las solicitudes aprobadas de los participantes (`FOR SHARE`). Así un aviso de suspensión y la creación se ordenan en la base. Lleva un test de concurrencia.
7. **Pedidos repetidos (R4).** **Sugerencia:**
   - crear con `PUT /battles/{id}`, con el id generado por el cliente: un reintento encuentra la misma batalla, como los roles de la etapa 1;
   - las transiciones con `UPDATE ... WHERE status = <esperado>`. Un duplicado no registra otra operación.
8. **Participantes:** al menos 2 (criteria.md: *"Competidores (2 o mas)"*), sin repetir, y todos Farmeadores habilitados. La letra no prohíbe que el Organizador también sea Farmeador, así que no lo restrinjo.
9. **"Gestionarlas":** F4 y F5 no piden editar una batalla creada. **Sugerencia:** no se editan, por la regla 4.
10. **La consulta para F6:** `battles` expone en su `index.ts` *"¿está activa y este Farmeador participa?"*, con la transacción, para la carrera entre el cierre y la tirada (ADR-0002). Es una lectura por clave (R1).
11. **Claves foráneas entre módulos:** `registration_requests` ya tiene una FK a `users`. Sugiero seguir igual: los participantes con FK a `users`. Las reglas, sin FK, porque su tabla todavía no existe.
12. **Preguntas 4 y 5 del cuestionario:** quedaron sin responder.

### Para `propose-decision` (ADR)

- el ciclo de vida y la ventana activa (punto 4);
- las reglas como referencia al catálogo de F8 por un puerto (puntos 2 y 3);
- la carrera con la suspensión y la consulta para F6 (puntos 6 y 10);
- la idempotencia de la creación y de las transiciones (punto 7).

## Acuerdo

Lo que se implementa, después de revisar la idea entre los dos. Si incluye una decisión de arquitectura, va el ADR.

Federico aprobó la revisión ("Ok a todo"), con un cambio: no hace falta aguantar pedidos repetidos del usuario, solo los reintentos de servicios externos (lo dejó como criterio en `criteria.md`). Eligió la opción A de `propose-decision`, registrada en [ADR-0008](../adr/0008-battles-lifecycle-by-organizer-with-active-window.md). Se implementa:

- **Crear (F4):**
  - `POST /battles`, solo para el Organizador, con modalidad en texto, fecha de inicio, duración, una o más reglas y al menos 2 participantes sin repetir;
  - todos los participantes habilitados, verificados con `FOR SHARE` por la consulta de `farmers`, en la misma transacción;
  - las reglas del catálogo de `rules`, por un puerto con adaptador en memoria. No cambian después;
  - una batalla creada no se edita, y crear dos veces crea dos batallas.
- **Ciclo de vida (F5):**
  - cualquier Organizador inicia (dentro de la ventana), finaliza o cancela, con un `UPDATE` condicional;
  - Creada pasa a En curso o a Cancelada, y En curso pasa a Finalizada o a Cancelada.
- **Activa:** En curso y dentro de la ventana de inicio más duración. `battles` expone en su `index.ts` *"¿activa y participa?"*, con la transacción y un bloqueo compartido de la batalla, para que F6 no acepte una tirada después del cierre.
- **Suspensión:** el participante sigue en la batalla, sin tiradas nuevas, y la batalla se puede iniciar.
- **Registro:** cada creación y cada transición quedan en `operations`.
- **Pruebas y demo:**
  - tests unitarios con adaptadores en memoria;
  - tests de integración de la carrera entre la creación y una suspensión, y de dos transiciones a la vez;
  - en Bruno: crear una batalla con Farmeadores habilitados, rechazar una con un no habilitado, iniciarla, finalizarla y cancelar otra.
