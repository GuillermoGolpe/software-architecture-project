# Feature: Skills, compra y pagos

- **Etapa:** 7
- **Responsable:** Felipe
- **Requisitos:** F13, F14, F15, R3 (parte: la pasarela de pagos caída o lenta, y reemplazable), R4 (parte: confirmaciones de pago duplicadas)

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   El administrador debe poder crear, modificar, habilitar y desahbilitar skills. Ponerles precio, condiciones y efecto. Cambios en las skills no afectan a aplicaciones de estas ya realizadas. El Farmeador deberia poder ser capaz de comprar una skill y que esta sea integrada a su inventario. El Farmeador deberia ser capaz de agregar multiples skills a su batalla o su tirada, pero solo una podra aplicarse por evento.
2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   La skill deberia tener precio, condiciones y efecto. La compra deberia quedar pendiente hasta que llegue la confirmacion del pago. Una vez confirmado ingresa al inventario. Notificaciones duplicadas no deberia duplicar las unidades compradas. La skill consumida por el evento sera la primera de el conjunto de skills que el farmeador haya decidido usar, pero esta tiene que ser aplicable a la evaluacion realizada. Por ejemplo dependiendo si la evaluacion tuvo impacto positivo o negativo, ciertas skills tendran condiciones para su uso. Si se saltea en el orden alguna skill, queda penditente para su uso futuro
3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Que la pasarela se caiga o tarde mucho y la compra no se termine de confirmar. Confirmaciones duplicadas o desordenadas. Doble click del farmeador en compra.
4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Tests unitarios, de integracion y Bruno. Intentar crear skills. Para utilizarlas se probaria en la demo final. El uso de una skill valida para la tirada y la confirmacion del orden de uso, viendo que si es invalida no se use una skill y pase a la siguiente, pero que queden pendientes y no se pierdan las que no se usaron.
5. **¿Qué dudas o alternativas consideraron?**

   Tenia cierta dudas sobre como trataremos la modifcacion o borrado de skills. Si una skill ya pertenece a un farmeador y se modifica la skill, tambien se le deberia modificar al famreador no? lo que no se deberia modificar es si la version anterior de la skill fue tuilizada en una tirada, el puntaje del evento deberia mantenese igual, con el efecto que tuvo la skill en el momento de su uso

## Revisión del agente

Qué falta o choca con `requirements.md`, `criteria.md` o los ADRs, y qué cambios sugiere, cada uno con su motivo.

Revisada con el `requirements-analyst` contra `requirements.md`, `criteria.md`, los ADRs de `develop` (0001 a 0006 y 0009) y el ADR de la CNA de la línea Núcleo ("Habilitación ante la CNA con avisos por webhook firmados y versionados"). La feature tiene dos decisiones de arquitectura: el modelo de Skills e inventario (ADR-0011) y la integración con la pasarela (ADR-0012).

### Choques

1. **"Agregar múltiples skills a su batalla o su tirada".** La letra no dice cuándo elige el Farmeador las Skills: solo dice que se aplica al "siguiente evento" que cumpla la condición (Double Aura, Aura Shield). Si se arman por tirada, hay que tocar el registro de tiradas de la etapa 4 (`aura-rolls`, de la línea IA), que hoy no las recibe. Si se arman por batalla, hay que tocar `battles`. **Sugerencia:** decidir en el ADR-0011 solo lo que el modelo necesita (una lista ordenada de Skills armadas), y dejar el uso para F16, en la etapa 8. Las opciones son armarlas por tirada, por batalla o en una lista del Farmeador que vale para sus próximos eventos. Motivo: regla 4 (el modelo tiene que servir para F16 sin rehacerse) y que el uso es de la etapa 8.
2. **Borrar Skills.** La letra pide crear, modificar, habilitar y deshabilitar, no borrar. **Sugerencia:** no borrarlas; deshabilitar cumple ese papel. Motivo: regla 4, y que las compras y los eventos las referencian (R5, F19).

### Lo que falta

3. **La vigencia (F13).** La letra la pide y la idea no la menciona. Puede ser de la Skill en el catálogo (desde y hasta cuándo se puede usar) o de cada unidad comprada (vence N días después de la compra). **Sugerencia:** decidir cuál. Motivo: F13 y F16 ("valida condiciones y vigencia").
4. **Consumibles y unidades.** "Una Skill consumible no se puede reusar" (F16) implica que hay Skills no consumibles, y "no entregan más unidades de las compradas" (F15) implica unidades. **Sugerencia:** definir si cada Skill es consumible o no, qué hace una no consumible (se usa en cada evento que cumpla la condición, por ejemplo) y si una compra es de una unidad o de varias. Motivo: F15 y F16.
5. **El catálogo de efectos y las condiciones.** El criterio dice "un efecto de un catálogo y un valor". **Sugerencia:** fijar el catálogo con los ejemplos de la letra: multiplicar un evento positivo (Double Aura), reducir un evento negativo en un porcentaje (Aura Shield), limitar una penalización de una categoría (Anti-Cringe) y reprocesar una tirada (Second Chance, que no cambia el puntaje y depende de la etapa 8). Las condiciones serían impacto, categoría y magnitud de la evaluación. Motivo: F13 y el criterio.
6. **Skill deshabilitada o modificada que ya está en un inventario.** Tu pregunta 5 va en esa línea. **Sugerencia:**
   - deshabilitada: no se puede comprar; decidir si las unidades ya compradas se pueden seguir usando;
   - modificada: el inventario apunta a la Skill, así que las unidades sin usar toman el cambio, como proponés; lo que no cambia es lo ya aplicado (punto 13) ni el precio pagado, que queda en la compra.
   Motivo: F13 ("los cambios no alteran aplicaciones ya hechas").
7. **El flujo de la compra.** **Sugerencia:**
   - solo un Farmeador compra (`403` para el resto);
   - el doble clic se frena con una clave de idempotencia por pedido, como el `Idempotency-Key` del registro de tiradas, que ya existe en el repo;
   - la compra se guarda como pendiente antes o después de llamar a la pasarela: hay que decidirlo en el ADR-0012. Con la CNA se decidió llamar primero y no guardar nada si cae; con plata de por medio conviene guardar primero, para no perder un pago que la pasarela sí tomó;
   - la llamada usa los reintentos, el timeout y el circuit breaker de `platform/` (ADR-0003).
   Motivo: F14, R3, R4 y el criterio ("un doble clic serían dos cobros").
8. **Cómo llega y se autentica la confirmación.** **Sugerencia:** el mismo esquema que la CNA: un webhook con un JWT firmado por la pasarela, con el estado completo de la compra y una versión, y un `UPDATE` condicional. El verificador JWT pasa a `platform/` con la línea Núcleo. Motivo: R4, R6, ADR-0003 (deja la autenticación de las notificaciones a cada ADR) y una sola forma de resolverlo en el repo (regla 5).
9. **Las confirmaciones desordenadas.** No están en la letra; las agregó el equipo. **Sugerencia:** que aprobada y rechazada sean finales: un "pendiente" que llega después de un "aprobado" no cambia nada. Motivo: R4.
10. **La consulta de las compras pendientes viejas.** Está en tu criterio, pero hace falta un proceso que la corra cada tanto (como el relay del outbox, con PM2) y un endpoint de consulta en la pasarela. **Sugerencia:** decidirlo en el ADR-0012. Motivo: el criterio y R7 ("pagos pendientes").
11. **Precio.** **Sugerencia:** un entero en una sola moneda, que viaja a la pasarela. Motivo: la letra no lo define.
12. **El simulador.** **Sugerencia:** un proceso aparte, como los de autenticación e IA, con aprobado, rechazado, pendiente, demora, caída, confirmación duplicada y confirmaciones desordenadas. Motivo: R8 y `plan.md`.

### Lo que está bien y conviene dejar escrito el porqué

13. **Lo ya aplicado no cambia.** El evento guarda la Skill como estaba al aplicarla (F13, R5, F19). Eso es de la etapa 8, pero el modelo de esta etapa tiene que permitirlo.
14. **Entra al inventario con la confirmación,** en la misma transacción que el cambio de estado de la compra, con un `UPDATE` condicional: una confirmación duplicada no entrega otra unidad (F15, R4, ADR-0002).
15. **Una Skill por evento, en orden, y las salteadas quedan** (criterio). Es de F16, en la etapa 8.
16. **El doble clic** se protege, a diferencia del resto del sistema, porque hay plata de por medio (criterio).

## Acuerdo

Lo que se implementa, después de revisar la idea entre los dos. Si incluye una decisión de arquitectura, va el ADR.

Revisado con la letra completa (`ObligatorioArquitecturaDeSoftware.pdf`, sección "3. Skills y tienda" y F10 a F12 del cuerpo, que son F14 a F16 en `requirements.md`), además del resumen de `requirements.md`.

### Modelo de Skills (ADR-0011)

1. **Qué tiene una Skill.** Nombre, descripción, precio, condiciones de aplicación, vigencia, efecto con su valor, si es consumible y si está habilitada (letra: "nombre, descripción, precio, condiciones de aplicación, vigencia y regla asociada"; F13).
2. **Efectos.** Un catálogo cerrado con los ejemplos de la letra, y un valor que lo cuantifica: multiplicar un evento positivo (Double Aura), reducir un evento negativo (Aura Shield), limitar una penalización (Anti-Cringe) y reprocesar una tirada (Second Chance, cuyo uso es de la etapa 8).
3. **Condiciones.** Impacto, categoría y magnitud de la evaluación, cada una opcional: una Skill puede pedir solo impacto positivo, de cualquier categoría y magnitud.
4. **Vigencia.** Un período en el que la Skill está en la tienda y se puede usar. Fuera de ese período no se compra ni se usa (letra: "solo podrá utilizarse si [...] se encuentra vigente").
5. **Consumibles y no consumibles.** Un booleano. La consumible se gasta al aplicarse; la no consumible sigue en el inventario (letra: "Cuando corresponda, será consumida luego de su aplicación").
6. **Uso (F16, etapa 8).** El Farmeador arma una sola Skill por tirada. Se consume solo si está vigente, la adquirió, está armada y cumple las condiciones de uso; si no las cumple, no se consume y queda en el inventario.
7. **Reserva.** Armar una Skill reserva la unidad, así la misma unidad no se arma en dos tiradas que todavía no se procesaron. Al procesar la tirada, si la Skill surte efecto se consume (si es consumible); si no aplica, o si la IA o el Moderador rechazan la tirada, la reserva se libera y la unidad vuelve a estar disponible.
8. **Modificar.** Si es consumible se fija al crearla y no se edita. El inventario apunta a la Skill, así que las unidades sin usar toman el cambio. Lo ya aplicado no cambia: el evento guarda la Skill como estaba al aplicarla (F13, R5). El precio pagado queda en la compra.
9. **Habilitar y deshabilitar.** Deshabilitada, la Skill sale de la tienda y del uso, como si no existiera, salvo las unidades que ya estaban armadas en una tirada, que se pueden usar. Al habilitarla de nuevo, los Farmeadores recuperan sus unidades, porque no se borran. Las Skills no se borran (regla 4).
10. **Permisos y R6.** Solo el Administrador crea, modifica, habilita y deshabilita Skills, y cada cambio queda en `operations`.

### Compra y pasarela de pagos (ADR-0012)

11. **Compra.** Solo un Farmeador compra (`403` para el resto), una Skill habilitada y vigente, de una o más unidades (letra, F11 del cuerpo, F15 en `requirements.md`: "salvo que la compra original corresponda explícitamente a más de una"). La compra guarda el precio pagado. Una no consumible se compra de a una unidad y una sola vez, y lo garantiza un índice único parcial en la base (ADR-0012).
12. **Doble clic.** Cada pedido de compra lleva una clave de idempotencia (`Idempotency-Key`), como el registro de tiradas: el mismo pedido repetido devuelve la misma compra y no crea otra, y la misma clave con otro contenido responde `409` (criterio).
13. **Se guarda primero.** La compra se guarda como pendiente y después se llama a la pasarela con nuestro id de compra como clave, usando los reintentos, el timeout y el circuit breaker de `platform/` (ADR-0003). Si la pasarela responde, su respuesta se aplica con el mismo `UPDATE` que un aviso y se responde `201`. Si no responde, la compra queda guardada y se le responde `202` al Farmeador: el proceso de consulta reenvía el inicio más tarde. Como la pasarela usa nuestro id como clave, un reenvío no crea un segundo cobro.
14. **Confirmaciones.** Llegan por webhook, como las de la CNA: un JWT firmado por la pasarela, con el estado completo de la compra y una versión, y se aplican con un `UPDATE ... WHERE version < $2 AND status = 'PENDING'`. Una firma inválida responde `401`, y un aviso de una compra que no conocemos, `404`. Aprobada y rechazada son finales. Un aviso repetido o viejo no cambia nada y se responde `2xx`. Se reusa el verificador JWT de `platform/` que trae la línea Núcleo.
15. **Entrega.** Cuando la compra pasa a aprobada, las unidades entran al inventario en la misma transacción, así una confirmación duplicada no entrega más unidades (F15, R4, ADR-0002). Cada cambio queda en `operations`, con la pasarela como actor.
16. **Consulta de las pendientes.** Un proceso aparte, con PM2, consulta cada 5 minutos a la pasarela por las compras pendientes de más de 15 minutos, y reenvía el inicio de las que la pasarela no conoce. Los dos tiempos van en `.env`; en la demo se usan valores cortos. La respuesta se aplica con el mismo `UPDATE` condicional que un aviso. Si la pasarela está caída, el circuit breaker corta y se reintenta en la próxima vuelta.
17. **Simulador.** Un proceso aparte, como los de autenticación e IA, que firma sus avisos y muestra pago aprobado, pendiente, rechazado, demora, caída, confirmación duplicada y confirmaciones desordenadas.
18. **Observabilidad (R7).** Cada llamada a la pasarela y cada aviso dejan un log con `service: 'payments'`, `purchaseId`, `operation`, `outcome` y `durationMs`.
19. **Ajustes después del `adr-reviewer`:** una fila de reserva por tirada con su estado, para que un aviso repetido no consuma ni libere dos veces; una compra aprobada se entrega aunque la Skill se haya deshabilitado o vencido mientras estaba pendiente; se acepta que se arme una unidad justo mientras se deshabilita la Skill; una no consumible se compra de a una y una sola vez; la respuesta de la pasarela al inicio se aplica con el mismo `UPDATE` que un aviso; la consulta de las pendientes es un proceso propio en PM2. El criterio cambió a una sola Skill por tirada, y eso reemplaza la lista ordenada de los puntos 1 y 15 de la Revisión.
