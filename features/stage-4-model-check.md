# Feature: Modelo de Ollama ausente con el worker andando

- **Etapa:** 4 (continuación)
- **Responsable:** Guillermo
- **Requisitos:** R3 (parte): la IA mal configurada no manda tiradas al moderador

## Idea del equipo

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   Que si el modelo de Ollama desaparece con el worker andando, las tiradas no terminen en revisión manual. Hoy el worker revisa el modelo solo al arrancar, y si después falta, Ollama contesta 404, eso cuenta como respuesta inválida y la tirada va al moderador.

2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   Cuando Ollama contesta 404, el worker vuelve a preguntar si tiene el modelo. Si no lo tiene, lo trata como una caída de la IA, entonces la tirada vuelve a la cola y espera a que alguien lo agarre, y queda un error en el log con el comando para descargarlo.

3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Que nadie se dé cuenta y las tiradas se acumulen en la cola. Queda el error en el log y la cola se ve crecer en Grafana. Que el 404 sea por otra cosa y no por el modelo.

4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Con tests del adaptador de Ollama: un 404 con el modelo ausente es una caída, y con el modelo presente sigue siendo un rechazo.

5. **¿Qué dudas o alternativas consideraron?**

   Revisar el modelo cada cierto tiempo con el worker andando, o que el worker se reinicie si falta el modelo. Y que el simulador de IA no cambie, porque no tiene modelo.

## Revisión del agente

Revisada contra `requirements.md` (F7, F17, R2, R3, R7, R8), `criteria.md`, ADR-0003, ADR-0005, ADR-0006 y la D10 de `features/stage-4-ai-evaluation.md`. `criteria.md` dice que las caídas de la IA no van al moderador, y la idea aplica eso al modelo que falta.

La idea también cubre el otro caso del pendiente de `TODO.md`: Ollama estaba caído cuando arrancó el worker, entonces no se revisó el modelo, y vuelve sin él. La revisión al arrancar (D10.C) se mantiene, porque avisa apenas se levanta el worker.

La D10 descartó contar el 404 como caída porque mezclaba la configuración con una caída y porque el 404 del simulador también contaría. La idea resuelve las dos cosas: solo cuenta como caída si se confirma que falta el modelo, y la pregunta la hace el adaptador de Ollama, así que el simulador no cambia.

### D1. Cómo se sabe que el 404 es por el modelo

**Opciones:**
- **A. Preguntarle a Ollama qué modelos tiene** (`/api/tags`), con la misma función que ya usa la revisión al arrancar. Es una llamada más, solo cuando llega un 404.
- **B. Leer el mensaje del 404**, que dice que no encuentra el modelo. No hace otra llamada, pero depende de un texto de Ollama que puede cambiar entre versiones.
- **C. Revisar el modelo cada cierto tiempo**, como en las alternativas de la idea. Entre una revisión y otra, las tiradas igual van al moderador, y hace llamadas aunque no pase nada.

**Elegida: A.** Es la idea del equipo, reusa lo que ya existe y no deja tiradas yendo al moderador mientras tanto.

### D2. Qué hace el worker si falta el modelo

**Opciones:**
- **A. Detener el worker**, como en las alternativas de la idea. Al reiniciarlo, PM2 vuelve a hacer la revisión al arrancar, que falla, y queda reiniciándolo una y otra vez hasta que alguien descarga el modelo.
- **B. Tratarlo como una caída de la IA.** El adaptador lanza el error dentro de la llamada, así que el componente de ADR-0003 lo reintenta y lo cuenta para el circuit breaker, y la tirada vuelve a la cola sin contar como respuesta inválida. Con el circuito abierto deja de llamar a Ollama por un rato, y si la tirada agota sus intentos el outbox la reenvía más tarde (ADR-0005). Cuando se descarga el modelo, sigue sola.

**Elegida: B.** Es lo que ya pasa con cualquier caída, y no suma otra forma de manejarla.

### D3. Cómo queda el error en el log

El adaptador no tiene logger: los logs de una llamada externa los escribe el componente de ADR-0003, y los de un aviso que falla, la cola.

**Opciones:**
- **A. El mensaje del error lleva el comando para descargar el modelo**, el mismo que ya da la revisión al arrancar, con una sola función para los dos. Queda en el `warn` de cada intento y en el `error` de la cola cuando el aviso agota sus intentos.
- **B. Pasarle el logger al adaptador** para que escriba un `error` propio en cada 404. Sería otra forma de registrar las llamadas externas, y repetiría el error en cada tirada.

**Elegida: A.** Sigue la forma de registrar que ya hay (regla 5 de `AGENTS.md`), y el `error` aparece igual, con el comando.

### D4. Si lleva ADR

ADR-0006, punto 3, dice que un rechazo de la IA (un 4xx) cuenta como respuesta inválida.

**Opciones:**
- **A. Sin ADR, como detalle dentro de ADR-0006.** El punto 7 dice que las caídas no van al moderador, y el modelo que falta no es un rechazo de la tirada sino Ollama que no puede evaluar. Cada adaptador ya decide cómo leer las respuestas de su proveedor (punto 4). La D10 queda completa, sin cambiar lo que eligió.
- **B. Un ADR nuevo** que agregue la excepción al punto 3.

**Elegida: A.** No cambia ninguna decisión del ADR-0006: un 404 con el modelo presente sigue siendo un rechazo.

### Otros puntos

- **Una sola llamada.** La pregunta por los modelos va dentro del mismo intento, con el mismo timeout, para que el componente de ADR-0003 cuente un intento y no dos.
- **Grafana.** La cola que crece se ve en los paneles "Tiradas pendientes" y "Cola de BullMQ" (ADR-0009), y las fallas de la IA en "Errores por servicio externo".
- **Pruebas.** Tests del adaptador con el Ollama falso que ya usan sus tests: un 404 sin el modelo lanza el error con el comando y se reintenta, un 404 con el modelo sigue siendo un rechazo. No va en la demo.

## Acuerdo

Guillermo eligió D1.A, D2.B, D3.A y D4.A. Es un detalle de implementación dentro de ADR-0006, sin ADR nuevo. Se implementa:

- **Cuándo se pregunta:** cuando Ollama contesta 404 a una evaluación, el adaptador de Ollama le pregunta qué modelos tiene (`/api/tags`), dentro del mismo intento y con la misma función que usa la revisión al arrancar.
- **Si falta el modelo:** el adaptador lanza un error con el comando para descargarlo. Es una caída de la IA: el componente de ADR-0003 lo reintenta y lo cuenta para el circuit breaker, la tirada vuelve a la cola y no cuenta como respuesta inválida.
- **Si el modelo está:** el 404 sigue siendo un rechazo, como dice ADR-0006.
- **El mensaje:** una sola función arma el error del modelo que falta, y la usan la revisión al arrancar y el adaptador.
- **Lo que no cambia:** la revisión al arrancar (D10.C) y el simulador de IA.
- **Pruebas:** tests del adaptador con el Ollama falso. Un 404 sin el modelo lanza el error con el comando y se reintenta, y un 404 con el modelo sigue siendo un rechazo.
- **Pendientes:** se marca el ítem de `TODO.md`.
