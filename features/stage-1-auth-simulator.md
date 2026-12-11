# Feature: Simulador de autenticación

- **Etapa:** 1
- **Responsable:** Federico
- **Requisitos:** F1, R3 (parte: el servicio de autenticación caído o lento) y R8. Cubre la tarea 3 de `plan.md`, según ADR-0003 y ADR-0004.

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   resuelve el problema de tener que encontrar y pagar por un servicio externo de autenticacion. de esta forma tambien podemos controlar escenarios falsos donde el servicio se cae, no responde, o algun otro error.
2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   Guarda las cuentas en un archivo. tiene que ser json? no puede ser algo mas simple como un .csv? se puede controlar con un endpoint
3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   que la simulacion no sea correcta, testear la simulacion puede ser un problema, en especial testear que funcionan los distintos modos.
4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Se prueba con pruebas unitarias y de integracion con bruno. La demo se hace con un bruno armado.
5. **¿Qué dudas o alternativas consideraron?**

## Revisión del agente

Qué falta o choca con `requirements.md`, `criteria.md` o los ADRs, y qué cambios sugiere, cada uno con su motivo.

Revisada con el `requirements-analyst` contra `requirements.md`, ADR-0003, ADR-0004 y `AGENTS.md`. Son detalles de implementación dentro de ADR-0003, salvo la carpeta (punto 7).

### 1. JSON o CSV

Pregunta de Federico: ¿tiene que ser JSON, o puede ser un `.csv`?

**Sugerencia:** JSON.
- En Node se lee y se escribe con `JSON.parse` y `JSON.stringify`, sin código ni dependencias extra.
- Un CSV hay que parsearlo a mano o con una librería, y escapar los campos que tengan comas o comillas.
- La cuenta guarda email, `sub`, el hash de la contraseña y su sal: con JSON queda un objeto por cuenta, sin pensar en el formato.

Si preferís CSV, se puede, pero hay que escribir más código y es más fácil equivocarse.

### 2. Cómo se guarda el archivo

**Sugerencias:**
- la ruta va en `.env`, y el archivo está en `.gitignore`. Si no existe, el simulador arranca sin cuentas;
- al arrancar, el simulador carga el archivo en memoria;
- cada registro reescribe el archivo completo, primero en uno temporal que después se renombra. Así un corte a mitad de la escritura no lo deja roto;
- borrar el archivo deja el simulador vacío, lo que sirve para empezar la demo de cero.

### 3. Contraseñas

El simulador hace de servicio real, así que guarda las contraseñas hasheadas.

**Sugerencia:** `scrypt`, que viene en `node:crypto`, con una sal por cuenta. No suma dependencias, como bcrypt o argon2.

### 4. Endpoints y token

**Sugerencias:**
- `POST /accounts`, registro. Cumple el contrato de ADR-0004:
  - un email nuevo crea la cuenta y devuelve su `sub`;
  - el mismo email con la misma contraseña devuelve el mismo `sub`;
  - el mismo email con otra contraseña da `409`;
- `POST /sessions`, ingreso. Con credenciales correctas devuelve el JWT, y con incorrectas, `401`;
- `GET /health`;
- `GET /control/mode` y `PUT /control/mode`, para ver y cambiar el comportamiento (punto 5);
- el JWT se firma con `jose` y `ES256`, y lleva `sub`, `jti`, `iss`, `aud`, `iat` y `exp`. El vencimiento es configurable (por defecto, 15 minutos). No lleva roles (ADR-0003);
- los errores usan el mismo formato `{ "error": { "code", "message" } }`.

### 5. Los modos y el endpoint de control

ADR-0003 dice que el comportamiento se elige "por configuración". El endpoint de control encaja si se lee como configuración que se cambia en ejecución, y el modo inicial sale de `.env`.

**Sugerencias:**
- **un modo global** para el registro y el ingreso:
  - `success`: funciona normal;
  - `reject`: rechaza todo con `401`. Muestra que el backend no reintenta un rechazo;
  - `delay`: responde después de una demora configurable. Muestra el timeout del backend;
  - `down`: corta la conexión sin responder. Muestra los reintentos y el circuit breaker. La caída real se muestra apagando el proceso;
  - `duplicate`.
- **qué es `duplicate`:** la letra no lo define para la autenticación, porque es un servicio síncrono. Sugiero el caso real que motiva R4: el simulador **procesa el pedido pero se pierde la respuesta**. El backend reintenta, y el simulador ve el mismo pedido dos veces. Para el registro, el reintento devuelve el mismo `sub` y no se duplica nada (ADR-0004). Es justo el caso del registro en dos lugares que dejó ADR-0003.
- **para que no quede trabado en un modo** (tu punto 3):
  - al reiniciar, vuelve al modo de `.env`;
  - `GET /control/mode` muestra el modo actual;
  - la colección de la demo termina volviendo a `success`.

### 6. Claves

La respuesta no dice cómo se generan.

**Sugerencia:** un script, por ejemplo `npm run auth-keys`, que genera el par `ES256` con `node:crypto` y **muestra en pantalla** las dos líneas para `.env`, en base64: la privada para el simulador y la pública para el backend. El script no escribe el `.env`, que es de cada uno. `.env.example` documenta las variables sin valores reales.

### 7. Dónde va el código

Ningún ADR fija la carpeta del simulador.

**Opciones:**
- **`src/simulators/auth/`:** compila junto con el backend, con el mismo `tsconfig` y el mismo lint, y queda en `dist/simulators/auth/`. Una regla de `dependency-cruiser` impide que el backend importe el simulador y que el simulador importe los módulos. El simulador puede usar `src/platform/`, por ejemplo el logger y la lectura de la configuración, para no duplicarlos.
- **`simulators/auth/`, en la raíz:** queda más separado, pero necesita su propio `tsconfig` y su propio build.

**Sugerencia:** `src/simulators/auth/`, anotado en "Carpetas" de `AGENTS.md`.

### 8. Probar la simulación (tu punto 3)

**Sugerencias:**
- **tests unitarios del simulador**, con `supertest` sobre su app, sin red:
  - uno por modo;
  - el contrato de registro;
  - el ingreso correcto e incorrecto;
  - que el JWT se verifica con la clave pública y lleva los claims;
  - que las contraseñas se guardan hasheadas;
  - que el archivo se escribe y se vuelve a cargar;
- la integración del backend con el simulador (timeouts, reintentos y circuit breaker) es de la tarea 5;
- **en Bruno:** una carpeta `bruno/simulators/auth/` con el registro, el ingreso y el cambio de modo, con sus asserts.

### 9. Qué puede salir mal, además de lo que anotaste

| Caso | Qué pasa |
|---|---|
| Faltan las claves o la del backend no corresponde a la del simulador | El simulador no arranca si falta su clave. Si no corresponden, todos los tokens fallan con `401`, que es lo que tiene que pasar |
| Archivo corrupto | El simulador no arranca y dice por qué, en vez de empezar vacío sin avisar |
| Modo o demora inválidos en el control | `400` |
| Contraseñas o tokens en los logs | Nunca: `redact` de Pino, como en el backend |

## Acuerdo

Lo que se implementa, después de revisar la idea entre los dos. Si incluye una decisión de arquitectura, va el ADR.

Federico aprobó la revisión: JSON, la definición de `duplicate` y la carpeta `src/simulators/auth/`. Son detalles de implementación dentro de ADR-0003. Se implementa:

- **Cuentas:**
  - se guardan en un archivo JSON cuya ruta va en `.env` y que está fuera de git;
  - se cargan al arrancar, y cada escritura pasa por un archivo temporal;
  - las contraseñas se guardan con `scrypt` de `node:crypto` y una sal por cuenta.
- **Endpoints:**
  - `POST /accounts`, con el contrato de registro de ADR-0004;
  - `POST /sessions`, que devuelve un JWT `ES256` firmado con `jose`, con `sub`, `jti`, `iss`, `aud`, `iat` y `exp`;
  - `GET /health`;
  - `GET` y `PUT /control/mode`.
- **Modos:** globales, para el registro y el ingreso.
  - `success`, `reject`, `delay` y `down`;
  - `duplicate`: procesa el pedido y pierde la respuesta, así que el reintento llega dos veces.

  El modo inicial sale de `.env`, y al reiniciar el simulador vuelve a él.
- **Claves:** `npm run auth-keys` muestra las dos líneas para `.env`.
- **Carpeta:** `src/simulators/auth/`, con reglas de `dependency-cruiser` en los dos sentidos, anotada en "Carpetas" de `AGENTS.md`.
- **Pruebas:** tests unitarios por modo y del contrato. En Bruno, la carpeta `bruno/simulators/auth/`.
