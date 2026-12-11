# ADR-0011 - Skills editables, inventario con contador y foto de la Skill al aplicarla

## Equipo

- Felipe Lemos

## Fuerzas

- **El Administrador crea, modifica, habilita y deshabilita Skills con precio, vigencia, condiciones y efectos, y los cambios no alteran las aplicaciones ya hechas** (F13). La letra dice que cada Skill tiene "nombre, descripción, precio, condiciones de aplicación, vigencia y regla asociada".
- **Una Skill solo se usa si fue adquirida, está vigente y cumple sus condiciones, y cuando corresponde se consume después de aplicarse** (letra, sección "Skills y tienda"; F16, etapa 8). "Una Skill consumible no podrá utilizarse nuevamente."
- **Las notificaciones duplicadas no entregan más unidades de las compradas,** salvo que la compra sea explícitamente de más de una (F15).
- **El evento conserva las Skills, y el historial explica el puntaje con ellas** (F9, F19, R5). La historia no se modifica (ADR-0002).
- **Recibir dos veces una solicitud no duplica entregas ni cambios de estado** (R4), y queda registrado quién modificó cada cosa (R6, ADR-0004).
- **Los ejemplos de la letra:** Double Aura duplica el siguiente evento positivo, Aura Shield reduce el siguiente negativo, Second Chance permite reprocesar una tirada y Anti-Cringe limita una penalización de la categoría Cringe.
- **Criterio del equipo:**
  - "Al crear una skill se le deberá asignar un efecto y un valor. Habrá un catálogo de posibles efectos";
  - "Contaremos con una sola skill por tirada, la cual sera consumida solo si esta vigente, fue adquirirda por el farmeador, esta armada y cumple con las condiciones de uso";
  - "los puntajes se calculan con la skill como estaba al momento de procesar el resultado, y se guarda ese resultado".

**Requisitos relacionados:** F13, F14, F15, R4, R6. Más adelante, F9, F16, F19 y R5.

## Decisión

Nosotros modelaremos las Skills y el inventario así, en un módulo `skills`:

1. **Una Skill es una fila que se edita.** Tiene nombre, descripción, precio (un entero), un período de vigencia (desde y hasta), un efecto del catálogo con su valor, condiciones, si es consumible y si está habilitada. Modificarla es un `UPDATE` de su fila, y cada cambio queda en `operations` (R6). Si es consumible se fija al crearla y no se edita: para cambiarlo, el Administrador crea otra Skill. Así, nadie queda con varias unidades de una Skill que nunca se gasta. Las Skills no se borran.
2. **El catálogo de efectos es cerrado,** con los ejemplos de la letra:
   - multiplicar el valor de un evento positivo (Double Aura, valor 2);
   - reducir un evento negativo en un porcentaje (Aura Shield);
   - limitar una penalización a un máximo (Anti-Cringe);
   - reprocesar una tirada (Second Chance; su uso lo define la etapa 8).

   Agregar una Skill con otro valor no cambia código; agregar un efecto nuevo sí.
3. **Las condiciones son impacto, categoría y magnitud, cada una opcional.** Una Skill sin condición de categoría vale para cualquiera.
4. **La vigencia es el período en que la Skill está en la tienda y se puede usar.** Fuera de él no se compra ni se usa.
5. **Deshabilitada, la Skill es como si no existiera:** no se compra ni se usa, salvo las unidades que ya estaban armadas en una tirada. Al habilitarla de nuevo, los Farmeadores recuperan sus unidades.
6. **El inventario es un contador por Farmeador y Skill,** con las unidades disponibles y las reservadas, y un `CHECK` que impide que sean negativas. Apunta a la Skill, así que las unidades sin usar toman cualquier cambio de la Skill.
   - **Entregar** suma disponibles, en la misma transacción que aprueba la compra (ADR-0012). Se entrega aunque la Skill se haya deshabilitado o vencido mientras el pago estaba pendiente, porque el Farmeador ya pagó.
   - **Armar** una Skill en una tirada (F16, etapa 8) guarda una fila de reserva con la tirada, la Skill y el estado reservada, con un `UNIQUE (roll_id)`, y en la misma transacción descuenta una unidad con `UPDATE ... SET available = available - 1, reserved = reserved + 1 WHERE available >= 1`: la misma unidad no se arma dos veces (R4).
   - **Al procesar la tirada,** la reserva pasa a consumida o a liberada con un `UPDATE ... WHERE roll_id = $1 AND status = 'RESERVED'`, y el contador cambia solo si esa fila cambió. Así, un aviso repetido de "tirada evaluada" (ADR-0005) no consume ni libera dos veces. Se consume si la Skill surte efecto y es consumible. Si no aplica, si no es consumible, o si la IA o el Moderador rechazan la tirada, la reserva se libera y la unidad vuelve a disponibles.
   - **Una Skill no consumible** se compra de a una unidad y una sola vez por Farmeador, porque nunca se gasta.
7. **El evento guarda una foto de la Skill** (efecto, valor y condiciones) como estaba al aplicarla, en una tabla de historia del módulo dueño de los eventos (`scoring`, etapas 5 y 8), que la recibe de `skills` por su interfaz pública (ADR-0001, ADR-0002). Así, modificar la Skill después no cambia lo aplicado (F13, R5).
8. **Se valida al procesar.** La vigencia, las condiciones y si es consumible se evalúan cuando se procesa la tirada, no cuando se arma, como dice el criterio ("la skill como estaba al momento de procesar el resultado"). Una Skill armada que venció antes de procesar la tirada no surte efecto y su reserva se libera. Si está habilitada no se vuelve a mirar: una unidad ya armada se usa aunque la Skill se haya deshabilitado (punto 5).
9. **Solo el Administrador** crea, modifica, habilita y deshabilita Skills (`403` para el resto). Cualquier usuario logueado ve la tienda: las Skills habilitadas y vigentes.

En esta etapa se implementan el catálogo, la administración (F13) y el inventario con la entrega (F15). Armar, reservar, aplicar y guardar la foto son de F16 y F9, en la etapa 8, sobre este mismo modelo.

## Justificación

Elegimos una Skill editable porque es la idea del equipo: si el Administrador corrige una Skill, las unidades que un Farmeador todavía no usó tienen que tomar el cambio. F13 solo protege las aplicaciones ya hechas, y eso lo resuelve la foto que guarda el evento, que además es lo que dice el criterio ("la skill como estaba al momento de procesar el resultado"). Versionar la Skill daría el mismo resultado para lo aplicado, pero dejaría las unidades compradas con la versión vieja.

El inventario es un contador porque las operaciones que importan (entregar, reservar, consumir, liberar) son cambios de una fila con un `UPDATE` condicional, y la base garantiza que nunca se reserve ni se consuma de más (ADR-0002, R4). Reservar al armar evita que una sola unidad se arme en dos tiradas pendientes a la vez, y liberar cuando no se aplica cumple la letra: la Skill se consume "luego de su aplicación".

El catálogo de efectos es cerrado porque cada efecto es una forma de calcular, y eso es código. Lo configurable sin código es el valor, las condiciones, el precio y la vigencia (criterio).

Suposiciones:
- La letra no dice si la vigencia es de la Skill o de cada unidad comprada. Es de la Skill: el período en que está en la tienda y se puede usar.
- La letra no pide borrar Skills. No se borran: deshabilitar cumple ese papel (regla 4).
- La letra no dice qué pasa con las unidades de una Skill deshabilitada. No se usan, salvo las ya armadas, y vuelven al habilitarla. Lo decidió el equipo.
- "Cuando corresponda, será consumida" implica que hay Skills no consumibles. Una no consumible vuelve al inventario después de cada uso.
- La letra no dice cuántas Skills se arman por tirada. Se arma una sola (criterio).

### Impacto en los atributos de calidad (ISO/IEC 25010:2023)

| Característica | Efecto | Justificación |
|---|---|---|
| Adecuación funcional | + | Cubre F13 con todos sus atributos, y lo aplicado no cambia gracias a la foto del evento (F13, F16). Las unidades sin usar toman las correcciones del Administrador. |
| Eficiencia de desempeño | + | Reservar, consumir y liberar son un `UPDATE` por clave, dentro del procesamiento del evento (R2). |
| Compatibilidad | = | Coexiste con los demás módulos en la misma base y la misma transacción, sin integraciones externas (ADR-0001). |
| Capacidad de interacción | − | El Farmeador puede tener unidades pagadas que no puede usar, si la Skill se deshabilita o vence (F14, F15). A cambio, el Administrador ve una sola Skill, sin versiones, y el Farmeador no pierde una unidad que no surtió efecto. |
| Fiabilidad | + | El `UPDATE` condicional y el `CHECK` impiden entregar, reservar o consumir de más, también con pedidos repetidos o concurrentes (R4, F15). |
| Seguridad | + | Solo el Administrador cambia Skills, y cada cambio queda en `operations` (R6). |
| Mantenibilidad | + | Es el modelo más simple que cumple F13: una fila por Skill y un contador por Farmeador. |
| Flexibilidad | + | Se agregan Skills con otros valores, condiciones, precios y vigencias sin cambiar código (criterio). Un efecto nuevo sí requiere código. |
| Protección (safety) | = | Sin impacto. |

## Estado

Aceptada. Reemplazada en parte por el ADR-0016: el efecto Second Chance no se edita (punto 4 del ADR-0016).

## Consecuencias

- Se adoptó por: lo aplicado no cambia y las unidades sin usar toman las correcciones (F13).
- Se adoptó por: no se entregan, reservan ni consumen unidades de más, ni con avisos repetidos (F15, R4).
- Se adoptó por: el Farmeador no pierde una Skill que no surtió efecto.
- Se adoptó a pesar de: la fila de la Skill no guarda su historia. Qué cambió y quién lo cambió queda en `operations`, y lo aplicado queda en la foto del evento.
- Se adoptó a pesar de: un efecto nuevo requiere código.
- Se adoptó a pesar de: una Skill no consumible tiene una sola unidad, y la reserva la bloquea, así que no se puede armar en dos tiradas pendientes a la vez aunque nunca se gaste.
- Se adoptó a pesar de: deshabilitar una Skill deja sin uso unidades que el Farmeador pagó, hasta que se habilite de nuevo.
- Se adoptó a pesar de: una compra aprobada después de que la Skill venció entrega unidades que ya no se pueden usar.
- Riesgo: armar verifica que la Skill esté habilitada en otra fila, así que se puede armar una unidad justo mientras el Administrador la deshabilita. Se acepta: es una sola unidad, y el punto 5 ya permite usar las unidades armadas.
- Riesgo: la foto de la Skill la guarda el evento de la etapa 8. Si se olvida, una Skill modificada cambia cómo se explica un evento viejo (F19).
- Contempla a futuro: armar y reservar al registrar la tirada, y aplicar, consumir o liberar al procesarla (F16, F9, etapa 8). Second Chance se define en la etapa 8.
- Se implementa ahora (etapa 7): el módulo `skills` con sus tablas, la administración del Administrador (F13), la tienda, el inventario y la entrega dentro del módulo, en la misma transacción que aprueba la compra (F15), con sus tests.

### Opción rechazada: Skills versionadas

Cada modificación crearía una versión nueva, y el inventario y los eventos apuntarían a la versión. Lo aplicado tampoco cambiaría, pero las unidades compradas quedarían con la versión vieja, en contra de la idea del equipo, y el Administrador vería muchas versiones de cada Skill.

### Opción rechazada: inventario como movimientos

El inventario sería una tabla append-only de altas, reservas, consumos y liberaciones, y el saldo se calcularía sumándolas. Daría la historia completa de cada unidad, pero cada consulta de saldo sumaría movimientos, y evitar un saldo negativo con pedidos concurrentes exigiría bloquear antes de insertar. La historia que pide la letra ya queda en `operations` y en la foto del evento.

## Material de referencia

- Letra del obligatorio, sección "3. Skills y tienda", y F10 a F12 del cuerpo.
- ADR-0001, ADR-0002 y ADR-0004.
- [Documentación de PostgreSQL: `UPDATE`](https://www.postgresql.org/docs/current/sql-update.html) y [restricciones `CHECK`](https://www.postgresql.org/docs/current/ddl-constraints.html).
- `features/stage-7-skills-payments.md`: la idea de Felipe, la revisión del agente y el acuerdo.
- Plantilla basada en [ADR-template de Paulo Merson](https://github.com/pmerson/ADR-template/blob/master/ADR-template_es-ES.md).
