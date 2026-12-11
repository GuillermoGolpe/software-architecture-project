# Criterio del equipo

Lo que el equipo entiende del problema y cómo quiere que se resuelva. Lo escribe y lo mantiene el equipo, no el agente.

El agente lo lee antes de proponer cualquier decisión, parte de este criterio y lo cita. Si recomienda algo que lo contradice, tiene que decirlo y justificarlo. Si un área todavía no tiene criterio, primero le pregunta al equipo qué piensa y recién después propone opciones.

Las líneas en *cursiva* son preguntas guía: reemplazalas por las respuestas del equipo.

## El problema en nuestras palabras

### Qué es el sistema

Auramax es un sistema de gestion donde en el se organizan y compiten batallas de aura

Batalla de aura:
- Tiradas
- Competidores (2 o mas)
- Puntajes
- Modalidad
- Reglas particulares

Tirada:
- Descripcion
- Evidencia adicional
- Skills utilizados

Cada tirada se evalua por una IA que corre por separado, y es un servicio al cual llamamos y no controlamos.

Evaluacion de tirada:
- Categoria
- Impacto (positivo o negativo)
- Magnitud (menor, media, alta, epica)
- Nivel de confianza (porcentaje)
- Puntaje sugerido

El calculo del puntaje:

Tirada → Evaluacion IA → Reglas y skills → Moderador interviene (Opcional si el nivel de confianza es bajo) → Evento de aura → Puntaje final.

En el sistema se manejan roles:
- Usuario: puede ver los rankings y las batallas
- Farmeador: participa de las batallas, es aprobado por la CNA (identificado por NNF)
- Organizador: crea y organiza batallas
- Moderador: resuelve tiradas pendientes
- Administrador: gestiona categorias, reglas, skills, y configuraciones generales.

Hay una tienda de skills, donde se pueden comprar skills. Estos son gestionados por una pasarela de pagos externa, intercambiable a futuro. La pasarela debe poder:
- Mostrar pagos aprobados, rechazados, y pendientes.
- Enviar una misma notificacion mas de una vez.

### Qué tiene que salir bien sí o sí

- Registro y login de todos los roles
- Crear batallas, incluir participantes
- Poder hacer tiradas
- Poder usar skills de forma correcta, y se usen si son consumibles
- Que corra el pipeline de la tirada: Tirada → Evaluacion IA → Reglas y skills → Moderador (opcional) → Evento → Puntaje
- Compras de skills, que se hagan, se agreguen al farmeador, que no se produzcan compras dobles ante doble notificacion.
- Que el sistema no dependa de servicios externos. si no funciona la IA, se puede seguir ingresando al sistema y eso. si no funciona la pasarela de pagos, se pueden hacer tiradas, etc.

## Atributos de calidad prioritarios

En orden de prioridad.

### 1. Adecuación funcional

Se debe priorizar la correctitud, completitud y pertinencia del sistema. Este atributo es la base, si no se cumple el sistema no sirve.

### 2. Fiabilidad

El sistema va a sufrir picos de uso en batallas especiales, uso prolongado y constante. Ya que se tratan de batallas oficiales jugadas por farmeadores que son parte de la CNA, no se puede sacrificar la disponibilidad del sistema.

Tambien se usan varios servicios externos (IA, CNA, pasarela de pagos), y el sistema debe funcionar a pesar de que estos esten caidos. Especificamente se deben poder usar las funcionalidades que no dependan de ellos.

### 3. Eficiencia de desempeño

Se pide que el registro de cada tirada siempre sea de <500ms, y la tirada es la funcionalidad principal de este sistema. No es sumamente estricto este tiempo de respuesta, pero es una restriccion fija, por lo cual la debemos tomar en cuenta.

## Criterio por área

Se completa al empezar la etapa de `stages.md` que toca cada área. Para cada una: qué entendemos, qué creemos que conviene y por qué, qué descartamos y qué dudas tenemos. Pueden citar clases o capítulos del libro.

### Estilo arquitectónico, base de datos y framework (etapa 0)

**Estilo:** 

Quiero usar un monolito modular + una arquitectura event-driven para la comunicacion del servicio de la IA, tal que la api pueda responder en <500ms por la tirada, y se envie un evento para la IA que se encola para ejecutar cuando se pueda. El monolito modular permite que sea una arquitectura simple, designando complejidad asincrona con event-driven solo donde es necesario, y permitiendo hacer operaciones CRUD basicas en el resto de los flujos. Usaremos PM2 para manejar varios procesos de esta arquitectura, permitiendo mejor tolerancia a fallos, y mejor mttr.

Los eventos se encolan de forma persistente, para no perder tiradas aceptadas. Empezamos considerando usar Postgres como cola, y dejamos abierta la opción de pasar a Redis con Bull si cambiamos de opinión.

**Base de datos:** Usemos una sola base desde un principio. Que sea postgres. Tenemos que garantizar la correctitud de los datos, y que no hayan cosas repetidas, lo cual se habla mucho. Quiero que se use sequelize para comunicarse con la base de datos.

Postgres es un buen estandar, y para un proyecto como este, no necesitamos nada mas especializado. Sequelize es el orm dado en el curso.

**Framework HTTP:** Seguimos con express. Express se ve en el curso, y ofrece mucha simpleza. No queremos el bloat ni la arquitectura que fuerzan otros frameworks.

**API:** Debe ser una API REST.

### Recepción de tiradas y picos de carga (F6, R1, R2)

Una tirada se acepta cuando queda guardada en Postgres como pendiente, y ahí se responde con su id, el resultado se consulta después. Antes de guardarla se valida lo que no depende de la IA (formato, batalla activa, que el farmeador participe y esté habilitado, etc). En los picos se sigue aceptando igual, las tiradas esperan en la cola y si hace falta se suman workers con PM2.

Para la cola prefiero Redis con BullMQ, porque ya trae los reintentos y el reparto entre workers, y le saca carga a Postgres. Para no perder tiradas si se cae Redis, la tirada y su aviso se guardan juntos en Postgres (outbox) y otro proceso los pasa a Redis.

No quiero llamar a la IA mientras el farmeador espera ni responder antes de guardar. El riesgo es que en un pico la IA es el cuello de botella y la evaluación se atrasa, pero no se pierden tiradas.

### Evaluación con IA (F7, F17, R9)

Para que la IA evalúe siempre igual, en cada pedido le paso una rúbrica con las categorías, qué significa cada magnitud y algunas tiradas de ejemplo. La respuesta tiene que venir en un JSON fijo y con temperatura 0. Es lo que entiendo que sugiere la letra con las rúbricas y no suma infraestructura. La IA es Ollama local detrás de un puerto, así cambiar de proveedor es escribir otro adaptador, y el simulador usa el mismo puerto, si no consigo buenos resultados con este modelo analizaré modificarlo, pero luego de probarlo bien.

Si la confianza que configura el administrador no llega al mínimo, la tirada va a revisión manual. Si la IA dice con confianza que no es una acción concreta, se rechaza sola. El moderador ve las pendientes y las clasifica o rechaza, y si dos agarran la misma gana el primero.

Descarto RAG (base vectorial y embeddings) y APIs pagas. Me preocupa que un modelo chico conteste fuera de formato, por eso se valida la respuesta y si no sirve cuenta como falla de la IA. También hay que probar bien el mínimo de confianza, si es muy alto a los moderadores les llegan demasiadas tiradas.

### Servicios externos (R3)

*¿Cómo se protege el sistema cuando la CNA, la autenticación, la IA o los pagos fallan o tardan?*

Hacer cierta cantidad de reintentos con timeouts

Para la IA cada llamada usa el mismo componente de la etapa 1 (timeout, reintentos y circuit breaker), así no se la satura si viene fallando. Si igual falla, BullMQ reencola la tirada y la intenta más tarde, cada vez más espaciado. Si está caída mucho tiempo las tiradas esperan en la cola hasta que vuelva, y mientras tanto se puede seguir registrando y moderando. No quiero mandarle al moderador las que fallan por una caída, la moderación es para la baja confianza, si le mando todas las que quedaron encoladas entonces no daría a basto. Con esto pasa que el puntaje tarda más en aparecer, pero no se pierde nada.

### Procesamiento repetido (R4, F2, F10, F15)

*¿Cómo evitamos que una notificación o un evento repetido duplique puntaje, Skills o cambios de estado?*

A la tabla de operaciones se le agrega una columna, IdempotentID, nullable, secondary key. Cuando una operación tiene que ser idempotente, se intenta agregar la fila con este idempotentid, si no se agregan filas, no se hace nada, si se puede agregar la fila, se realiza la operación. Esto hace que el chequeo sea atómico, pero o el proveedor tiene que darnos un idempotentid, o tiene que poder aceptar que nosotros le demos uno, no?

Al final preferimos el versionado: cada notificación trae una versión, y solo se aplica si es mayor que la última guardada.

Si lo repite el usuario, no pasa nada si se duplica el funcionamiento. Solo quiero que se aguanten pedidos duplicados si es a base de re intentos de servicios externos

Si un farmeador manda dos tiradas iguales, son dos solicitudes distintas y no las considero duplicadas, lo que no se puede repetir es la evaluación. La IA responde en la misma llamada, así que su respuesta no llega dos veces, pero el aviso de la cola sí puede llegar repetido si se cae el outbox o un worker a la mitad. Si la tirada ya fue procesada, el segundo aviso se ignora.

Para evitar duplicados, haría que cada operación tenga una clave única del negocio que se proteja con UNIQUE, y con transiciones de estado condicionales que chequeen el status cuando se haga un update. Si el aviso es repetido, no se hace nada y se responde OK para que deje de reintentar. A diferencia de lo que decidimos para el resto, en las compras sí protegería también los pedidos repetidos del usuario, porque un doble clic serían dos cobros.

### Puntaje, reglas y trazabilidad (F8, F9, F10, F18, F19, R5)

*¿Cómo se guarda un evento para poder explicarlo después? ¿Cómo conviven las versiones de reglas? ¿Cómo se corrige sin borrar historia?*

Se guardarán todas las referencias a los valores y parámetros usados. Por ejemplo, los ids de la tirada, la evaluación, la versión de las reglas (los ids de las reglas utilizadas) y las skills utilizadas. También el resultado, el valor base y cualquier modificador.

La regla tendrá el formato (categoría, impacto, magnitud) → valor. Podrán existir reglas con la misma combinación de elementos de su contenido. Las reglas nunca se borran, para que haya trazabilidad: solo se desactivan, dejándolas no vigentes. Cada conjunto de reglas elegidas para una batalla sería una versión de las reglas. Las reglas no se editan: para cambiar un valor, se apaga la regla y se crea una nueva. Al procesar el evento se aplica la regla de la batalla, que estará vigente, que coincida con su combinación. No se podrá dejar no vigente una regla mientras esté en uso en una batalla, por lo que las reglas de una batalla en curso siempre estarán vigentes.

Para corregir sin borrar historial, lo que haremos será realizar un nuevo movimiento que compense el movimiento que se quiere corregir, sin alterar el movimiento original.

### Skills y pagos (F13 a F16)

*¿Cómo se aplica una Skill a un evento? ¿Cuándo entra al inventario una compra?*

Al crear una skill se le deberá asignar un efecto y un valor. Habrá un catálogo de posibles efectos, y el valor sería un parámetro que cuantificaría el efecto, como multiplicar por 2. Esto permitiría agregar skills sin cambiar código, al poder combinar efectos con distintos valores.

Contaremos con una sola skill por tirada, la cual sera consumida solo si esta vigente, fue adquirirda por el farmeador, esta armada y cumple con las condiciones de uso. Por ejemplo, un multiplicador de aura no debería aplicarse si el resultado es pérdida de aura, y un escudo protector que reduce la pérdida no debería aplicarse si se gana aura.

Los eventos viejos no cambian aunque se modifique la skill: los puntajes se calculan con la skill como estaba al momento de procesar el resultado, y se guarda ese resultado.

La compra debería entrar al inventario una vez que llegue la confirmación del pago, pero se debería consultar a la pasarela de pagos, ya que no puede quedar colgada con algún pago pendiente. A diferencia de la CNA, acá hay plata de por medio, entonces si el farmeador pagó y no recibe la skill, es peor que una habilitación demorada. La consulta es para las compras que quedan pendientes mucho tiempo, por ejemplo si se perdió la notificación o la pasarela estuvo caída.

### Consultas y rankings (F11, F12)

*¿Los rankings se calculan al consultar o se mantienen actualizados? ¿Qué atraso es aceptable?*

Los rankings los vamos a mantener actualizados, tanto el por batalla como el global. En cada transacción se actualiza el puntaje por batalla, y un trigger en la base actualiza el global a partir de ese cambio, así las dos tablas no se pueden desincronizar, tampoco con las correcciones de las impugnaciones. Esto hará que consultar los rankings sea muy rápido.

El retraso esperado es ninguno, ya que el puntaje cambia en la misma transacción que el evento. El retraso que se puede esperar es el del evento mismo, pero no el de la consulta.

No se puede updatear rankings directamente post evento? Sin tener que subir cosas a un outbox o algo. A fin y a cabo es llamar a un módulo y si hay un cambio de líder se crea un aura moment.

Scoring define los aura moments. De esta forma no se necesita listener y es todo directo.

Los rankings pueden vivir en el modulo de farmeadores, donde un farmeador tiene un score, y ranking.

Creo que algo que podemos hacer mejor es acordar las interfaces/contratos entre las dependencias de las etapas. Por ejemplo, si la etapa 6 depende de un modulo "x" de la etapa 8, quiero acordar la interfaz que va a usar el modulo "x", asi la etapa 6 se puede desarrollar usando mocks o simuladores del modulo "x". Y a la vez, se puede desarrollar la etapa 8 para que cumpla la funcionalidad definida. Alcanza con los adaptadores.

*¿Cómo se define cada Aura Moment, y qué pasa con las compensaciones?*

Cambio de líder, empate, remontada, pérdida extraordinaria y récord se calculan mirando la tabla, así que los dispara cualquier cambio que cumpla la condición, sea una tirada normal, una compensación o el evento nuevo de un Second Chance. Quedan visibles siempre, aunque después se corrija el evento que los generó, porque alguien que estaba mirando la tabla en vivo los habría visto en ese momento. La tabla son los Farmeadores que ya tiraron: el que no tiró no cuenta. El cambio de líder es pasar a ser el único líder; el empate, que aparezca un empate nuevo en la punta; la remontada, pasar de negativo a positivo; la pérdida extraordinaria, restar lo mismo o más que la regla más negativa de la batalla; y el récord, igualar o superar el puntaje acumulado más alto de la batalla.

La racha positiva es distinta, porque se calcula con el historial de tiradas: cuenta solo los eventos válidos, los que no fueron corregidos por Second Chance ni por una impugnación. Son 3 eventos válidos positivos seguidos, y al consultar la batalla no se muestra una racha si después se corrigió alguno de sus eventos. Los Aura Moments se guardan como historia y no se modifican.

*¿Quién agrega las lecturas de F19 en `aura-rolls`, `evaluation` y `rules`?*

Que las agregue quien haga f19.

*¿Cómo se organiza en ramas la convergencia, con las etapas 8, 6 y 9 en paralelo?*

Quiero que funcionen como líneas.

*¿Quiénes aparecen en el ranking de una batalla?*

El ranking muestra solo a los que ya tiraron, para mantener la coherencia con los Aura Moments. El que todavía no tiró forma parte de la batalla, pero es como que todavía no compitió, así que no está en el ranking. Igual se pueden obtener los dos datos: los participantes totales y el ranking con los que tiraron.

*¿Dónde vive una regla de negocio que necesitan dos módulos, como la numeración de un ranking con empates?*

en scoring, que es dueño de los puntajes

*¿El historial de un Farmeador muestra todos sus cambios o solo los últimos?*

Quiero poder ver todos en esa consulta especialmente. Capaz que se puede ir pidiendo de a tandas, como lo hacen las listas infinitas como el feed de YouTube para darte "todo"?

*¿Quién puede ver una tirada y una impugnación?*

A menos que lo pida la letra, me parece bien que las tiradas las pueda ver cualquiera con login. lo mismo con las impugnacioknes

### Seguridad y observabilidad (R6, R7)

*¿Cómo se controla el acceso por rol? ¿Qué se registra y dónde se ven las métricas?*

el login ya no se perderia si se cae el servicio

una persona puede tener varios roles, pensando especialmente en el usuario que es farmeador pero tambien quiere ser usuario normal. los roles son asignados por un administrador, y el primer usuario registrado es un administrador por defecto. prefiero tener un registro a modo de "logs" de todas las operaciones.

prefiero que las operaciones esten en una tabla "global" "operations" o algo asi q sea append-only.

Prefiero el JWT, ya hicimos trabajo con eso en la etapa anterior, y es la forma de verificar que la notificación es del CNA

Quién registró cada tirada y quién la moderó también queda en operations.

Quiero ver las metricas en grafana, consultando a prometheus.

Sin login, solo monitoreo

Quiero que se puedan ver graficas en el tiempo, esa es la pregunta?

Tiradas por minuto: ambas, y quiero poder separar por categoria, y graficar la diferencia entre ambas. Tiempo de evaluación: ambas, y quiero poder comparar de la misma manera. Tiradas pendientes: si, pero quiero poder separarlas, de igual manera que las dos anteriores.

Lo que quería decir de "categoría" es que se registre en Prometheus cosas como "tirada registrada", "tirada aceptada", de tal manera que se pueda visualizar en la gráfica estos "tipos" de forma separada, se pueda visualizar "tiradas registradas - tiradas aceptadas", cosas así. Lo mismo para el resto. No quise decir categoría en el sentido de categoría de una tirada (como pide la letra). También quiero dejar claro que quiero usar k6 para simular y testear distintos tipos de cargas. Esto es importante y debe ser agregado desde ya.

*¿Qué tiene que decir el health check?*

el health que mire Postgres

### Validación de entradas

*¿Cómo se validan las entradas: con una librería o con funciones propias, y hasta dónde?*

Libreria porque Zod es una libreria establecida, que da una forma consistente de validar. Le da mejor mantenibilidad al codigo.

Se usa en todos lados donde se deberia usar. No importa que sea un refactor grande.

Creo que es un cambio bastante directo, no es un cambio de arquitectura, sino uno de implementacion, bastante basico, solo que de gran volumen.

## Lo que no queremos

Todas las tecnologias que vayamos a usar, las tenes que consultar antes conmigo, o yo te las tengo que proponer. Lo que se suele hacer es una arquitectura minima, que tenemos que ir armando y agregando piezas.

## Riesgos que vemos

Tenemos riesgo grande que los servicios externos fallen, como la IA, el CNA, o la pasarela de pagos.
