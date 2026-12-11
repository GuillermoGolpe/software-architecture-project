# Feature: Tiempos de las llamadas externas

- **Etapa:** 4 (continuación)
- **Responsable:** Guillermo
- **Requisitos:** R3 (parte): servicios externos caídos o lentos

## Idea del equipo

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   Que los tiempos de las llamadas externas se configuren de una sola forma. Hoy los de la IA se cambian en la configuración y los de autenticación y la CNA están fijos en el código.

2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   Pasar los de autenticación a la configuración, igual que los de la IA.

3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Que falte un valor o esté mal, entonces que el sistema no arranque, como pasa con la IA. Al traer la rama, el resto del equipo tiene que sumar los valores nuevos a su configuración.

4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Con tests de la configuración, si falta un valor o no es válido, no arranca. No se muestra en la demo.

5. **¿Qué dudas o alternativas consideraron?**

   Dejarlos fijos y escribir por qué son distintos: la IA tarda segundos y depende del modelo y la máquina, y los otros responden rápido.

## Revisión del agente

Revisada contra `requirements.md` (R3), `criteria.md`, ADR-0001, ADR-0003 y ADR-0006. Es un detalle de implementación dentro de ADR-0003, que fija qué hacen el timeout, los reintentos y el circuit breaker pero no de dónde salen sus valores, así que no lleva ADR. La letra no pide que los tiempos se configuren: viene de la regla 5 de `AGENTS.md` (un problema, una forma de resolverlo).

### D1. Dónde van los tiempos de autenticación y de la CNA

La CNA también tiene sus tiempos fijos en el código, así que pasar solo los de autenticación deja igual dos formas.

**Opciones:**
- **A. Dejarlos fijos y escribir por qué.** Los de la IA están en la configuración porque dependen del modelo y de la máquina, y porque el sistema los compara al arrancar con el tiempo de reenvío del outbox (ADR-0006). Los de autenticación y la CNA no tienen ninguna de las dos cosas. El motivo queda escrito junto a cada uno y en ADR-0006 ya está el de la IA.
- **B. Pasar los dos a la configuración**, con los valores de hoy (2 s, 2 reintentos, 200 ms, 3 fallas y 10 s abierto), y tests de un valor que falta o no es válido. Queda una sola forma, a cambio de diez variables más en cada `.env` y de tocar el módulo de Federico.

**Elegida: A.** Las dos formas responden a reglas distintas, que es el caso en que la regla 5 no pide unificar, y no suma configuración que nadie necesita cambiar.

## Acuerdo

Guillermo eligió D1.A. Es un detalle de implementación dentro de ADR-0003. Se implementa:

- **Los tiempos de autenticación y de la CNA quedan fijos en el código**, con los mismos valores.
- **El motivo queda escrito junto a cada uno**, en `http-auth-service.ts` y en `http-cna-service.ts`: a diferencia de los de la IA, no dependen del modelo ni de la máquina, y el chequeo del reenvío del outbox no los usa.
- **El pendiente de `TODO.md`** ("Los tiempos de las llamadas externas se configuran de dos formas") se marca como resuelto.
- **Pruebas:** no cambia el comportamiento, así que no hay tests nuevos. Alcanza con que pasen los actuales, el build y el lint.
