# Proyecto de Arquitectura de Software

> **Nota:** esta es una copia del obligatorio de Arquitectura de Software que hicimos en equipo en la Universidad ORT Uruguay (2026). El repositorio original es privado y pertenece a la organización del curso. La copia tiene la versión final del código, sin el historial de commits ni la letra del obligatorio.

Backend para organizar Batallas de Aura entre Farmeadores habilitados por la CNA. Cada Tirada de Aura la evalúa una IA (Ollama local), y el sistema genera con sus reglas y Skills el Evento de Aura que modifica el puntaje.

Obligatorio de Arquitectura de Software de Guillermo Golpe Pini, Federico Vareika y Felipe Lemos.

En la letra el sistema se llamaba AURAMAX, y el código sigue usando ese nombre, por ejemplo en las métricas, la base de datos y el nombre del paquete.

## Qué hay en el repositorio

| Dónde | Qué |
|---|---|
| `src/` | El backend: un monolito modular con módulos hexagonales (ADR-0001) y los simuladores de los servicios externos (`src/simulators/`) |
| `adr/` | Las decisiones de arquitectura, con su índice en `adr/README.md` |
| `criteria.md` | El criterio del equipo y los atributos de calidad que prioriza |
| `quality-tactics.md` | Las tácticas de cada atributo de calidad y requerimiento, con sus tecnologías y ADRs |
| `features/` | La idea del equipo para cada funcionalidad, antes del código |
| `bruno/` | La colección de API ([Bruno](https://www.usebruno.com/), equivalente a Postman) |
| `load/` | Las pruebas de carga con k6 |
| `monitoring/` | Prometheus y el dashboard de Grafana |
| `test/` | Tests unitarios, de integración y de consistencia de la IA |
| `AGENTS.md` | Cómo trabajamos y las reglas para los agentes de IA, con `.agents/` (skills y subagentes) |
| `requirements.md` | Los requerimientos del obligatorio, resumidos por el equipo |
| `stages.md` | Las etapas del proyecto, con sus planes en `plans/` |
| `patterns.md` | Los patrones del curso y del libro |

## Cómo levantarlo

Necesita Node.js 22 y Docker. PM2 viene como dependencia. Los simuladores quedan corriendo, así que cada uno va en su propia terminal.

```bash
cp .env.example .env               # completar los valores
npm install
npm run auth-keys                  # también cna-keys y payments-keys: copiar las claves a .env
docker compose --profile ai up -d  # Postgres, Redis y Ollama
docker compose exec ollama ollama pull qwen2.5:7b
npm run db:migrate
npm run auth-simulator             # en otra terminal
npm run cna-simulator              # en otra terminal
npm run ai-simulator               # en otra terminal
npm run payments-simulator         # en otra terminal
npm run db:seed                    # datos de la demo (necesita el simulador de autenticación)
npm run pm2:start                  # API, relay del outbox, workers de evaluación y de puntaje, y consulta de las compras pendientes
```

Después:

- `npm test` corre los tests unitarios y de integración, y `npm run lint` el estilo y los límites entre módulos.
- `npm run api-test` corre la colección de Bruno de punta a punta.
- El tramo con Ollama de `npm run api-test` y `npm run test:consistency` conviene correrlos con la placa NVIDIA (`docker-compose.gpu.yml`, se activa descomentando `COMPOSE_PATH_SEPARATOR` y `COMPOSE_FILE` en `.env`): en CPU, una llamada a Ollama puede pasar `AI_TIMEOUT_MS`.
- `docker compose --profile metrics up -d` levanta Prometheus (`:9095`) y Grafana (`:3005`).
- `npm run k6 -- normal.js` corre una prueba de carga, con el perfil `metrics` levantado.

La lista completa de comandos está en `AGENTS.md`, en "Comandos".
