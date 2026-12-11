# Feature: Validación de entradas con Zod

- **Etapa:** 9 (línea Carga y validación, `feature/line-load-validation`)
- **Responsable:** Federico
- **Requisitos:** transversal. Toca las entradas de F1, F2, F4, F6, F7, F8, F12, F13, F14, F16, F17, F18 y F19, y R1, R2, R3, R4, R6 y R9. Sin ADR: es una decisión de herramientas (`AGENTS.md`, "Herramientas").

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte. Las respuestas vienen de las preguntas del criterio y de `propose-decision`.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   Libreria porque Zod es una libreria establecida, que da una forma consistente de validar. Le da mejor mantenibilidad al codigo.
2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   Se usa en todos lados donde se deberia usar. No importa que sea un refactor grande.

   Creo que es un cambio bastante directo, no es un cambio de arquitectura, sino uno de implementacion, bastante basico, solo que de gran volumen.
3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.
4. **¿Cómo se prueba y cómo se muestra en la demo?**
5. **¿Qué dudas o alternativas consideraron?**

   Si hacemos la opcion B, perdemos funcionalidad y datos importantes, entonces no vale la pena.

## Revisión del agente

- **El ADR-0006, punto 3,** dice que la respuesta de la IA se valida "con una función propia de `evaluation`, sin librería nueva". La decisión de validar la respuesta sigue igual, pero esa frase queda desactualizada. Se propuso un ADR que la reemplazara; Federico eligió no hacerlo, porque es una decisión de herramientas, y explicarlo en el documento de arquitectura (`TODO.md`).
- **Una migración a medias** dejaría dos formas de validar (regla 5), así que se migra todo en esta tarea.
- **Lo que no cambia:** los errores de la API (`{ error: { code, message } }`, con los códigos que usan los asserts de Bruno), el motivo que vuelve a la IA para que corrija (ADR-0006, punto 7), que un aviso mal armado se cierre sin reintentarse para siempre (ADR-0005) y que un `.env` inválido no deje arrancar el proceso.
- **Lo que no es validación de entrada** y sigue donde está: las reglas del negocio (batalla activa, participante habilitado), la unicidad y las transiciones de Postgres (ADR-0002) y las firmas de `jose`.
- **Las copias que no son la misma regla** no se fusionan: el `readText` de `aura-rolls` acepta la evidencia vacía, y el de `platform/http/body.ts` no.
- **`z.toJSONSchema()`** agrega claves que el JSON escrito a mano no tiene (`$schema`, `additionalProperties`): lo verifican los tests del adaptador de Ollama y el test de consistencia (R9).

## Acuerdo

Opción A de `propose-decision`, elegida por Federico.

- **Zod 4** como dependencia de producción.
- **En el mismo lugar donde ya se valida:** cada `parse*` conserva su nombre, su archivo y su contrato (devuelve el valor tipado, o `null` o el motivo). Por dentro la reemplaza un esquema, y los tipos se infieren del esquema.
- **La respuesta de la IA:** un solo esquema en `evaluation`, del que sale el `format` de Ollama y la validación con el motivo para la IA.
- **En todos lados:** los cuerpos y parámetros HTTP de todos los módulos, los avisos de la cola, de la CNA y de pagos, las respuestas de autenticación y de pagos, `platform/config.ts` y los simuladores. Los helpers escritos a mano y sus copias desaparecen.
- **Con la duplicación de `evaluation`** que estaba en `TODO.md`: `Impact` y `Magnitude` de `rules`, y los helpers de body.
- **Orden:** primero `evaluation`, con la IA, para revisar la forma; después el resto, de a un módulo.
- **Descartadas:** validar en los bordes con un middleware común (opción B), seguir con funciones propias, y Zod solo en las integraciones externas.

### Cómo quedó

- **`src/platform/schemas.ts`:** las piezas que leen igual todos los módulos: `ID` (un UUID de cualquier versión, en minúsculas, con `z.guid()`, porque `z.uuid()` exige la variante RFC y rechazaría ids que se aceptaban) y `parseId`, que reemplaza a `isUuid` y al `toLowerCase()` que lo seguía; `text(max)`, el texto recortado de 1 a `max` caracteres; `DATE`, una fecha en cualquier formato que lea `Date`; y `URL_TEXT`.
- **Cada `parse*`** conserva su nombre y su contrato, y por dentro es `ESQUEMA.safeParse(valor).data ?? null`. Los tipos de las entradas se infieren del esquema (`z.infer`).
- **La respuesta de la IA:** un solo esquema (`answerOf`, que se arma con las categorías de cada pedido). `answerSchema` lo pasa a JSON Schema con `z.toJSONSchema()` para el `format` de Ollama, y `checkAnswer` devuelve el mensaje del primer error, que es el motivo para la IA, con los mismos textos de antes. Se probó contra Ollama real con `qwen2.5:7b`: el `format` generado, con `$schema` y `additionalProperties`, funciona.
- **`.env`:** `readVariable(env, nombre, esquema)` en `platform/config.ts`, con los esquemas `PORT`, `LOG_LEVEL` e `integer(mínimo)`. Lo usan también los simuladores, así que desaparecieron sus copias de `readInteger`, `parseInteger` y `parseOneOf`.
- **Simuladores:** los cuerpos de sus rutas (`readField(cuerpo, campo, esquema)` en `simulators/shared/fields.ts`), el pedido al simulador de IA y el archivo de cuentas del de autenticación. La ruta `/control/delivery` de la CNA y de pagos quedó en `createDeliveryRouter`, porque con el cambio los dos bloques pasaron a ser iguales.
- **Respuestas de servicios externos:** el chat y la lista de modelos de Ollama, los claims del token de login, el estado de un pago y la cuenta que crea el servicio de autenticación.
- **Se borraron** `platform/http/body.ts`, `platform/uuid.ts`, `readJsonField` de `platform/http-client.ts` y `simulators/shared/config.ts`, con sus tests. `evaluation` toma `IMPACTS` y `MAGNITUDES` de `rules`.
- **Un campo suelto** de un cuerpo se lee con `readField(cuerpo, campo, esquema)` de `platform/schemas.ts`, en los módulos y en los simuladores; un cuerpo entero, con su esquema constante.
- **Cambios de comportamiento, todos en el borde:**
  - las claves de idempotencia, los ids de los participantes de una batalla y el `purchaseId` del simulador de pagos se guardan en minúsculas, como los demás ids;
  - un id de participante con espacios alrededor se rechaza (antes se recortaba);
  - unas condiciones de Skill que no son un objeto se rechazan, en lugar de leerse como "sin condiciones";
  - un token bien firmado cuyos `sub`, `jti` o `exp` no tienen el tipo esperado es inválido (antes se convertían a texto);
  - el simulador de la CNA guarda el nombre y las especialidades recortados, y el de IA descarta las claves de más de cada categoría;
  - el error de `/control/delivery` de los simuladores de CNA y pagos lista las entregas que acepta cada uno.
