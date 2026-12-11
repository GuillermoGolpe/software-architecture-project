import {
  type AiOutcome
  , type AskAi
  , createAiEvaluation
} from '../../../../src/modules/evaluation'
import { type Impact } from '../../../../src/modules/rules'
import { loadAiConfig } from '../../../../src/platform/config'
import { createLogger } from '../../../../src/platform/logger'
import {
  LETTER_CATEGORIES
} from '../../../../src/platform/database/demo-rules'
import {
  createInMemoryCategories
} from '../../../unit/modules/evaluation/in-memory-adapters'

// Each roll goes to Ollama this many times.
const RUNS = 5
// The first call loads the model, so the whole test takes a few minutes.
const TEST_TIMEOUT_MS = 10 * 60_000

// Each roll with the category and the impact it obviously has, so the test
// also catches an AI that is consistent but wrong. A null category is a roll
// that fits more than one: it only has to get the same one every time.
const ROLLS: Array<Parameters<AskAi>[0] & {
  category: string | null
  impact: Impact
}> = [
  { category: 'Deportiva', impact: 'positive', evidence: 'Captura de Strava'
    , description: 'Corrí mi primera media maratón en menos de dos horas' }
  , { category: 'Cringe', impact: 'negative', evidence: null
    , description: 'Me tropecé subiendo al escenario en la entrega de '
      + 'diplomas' }
  , { category: 'Gaming', impact: 'positive', evidence: null
    , description: 'Llegué a diamante en el ranking de Valorant' }
  , { category: 'Artística', impact: 'positive', evidence: null
    , description: 'Toqué mi primera canción completa en guitarra frente a '
      + 'mis compañeros' }
  // The examples of the letter (assignment.md, "Batallas y Tiradas de Aura").
  , { category: 'Académica', impact: 'positive', evidence: null
    , description: 'Respondió correctamente una pregunta imposible antes '
      + 'de que el docente terminara de formularla.' }
  , { category: 'Deportiva', impact: 'positive', evidence: null
    , description: 'Marcó el punto decisivo desde mitad de cancha.' }
  // Helping earns aura even if it costs time.
  , { category: null, impact: 'positive', evidence: null
    , description: 'Ayudó a un rival lesionado, aunque perdió tiempo en la '
      + 'competencia.' }
  , { category: 'Cringe', impact: 'negative', evidence: null
    , description: 'Intentó realizar una entrada triunfal, tropezó y cayó '
      + 'frente a todos.' }
  , { category: null, impact: 'negative', evidence: null
    , description: 'Abandonó a su equipo durante la ronda final.' }
]

// Rolls that are not a concrete act. The first one is the example of the
// letter.
const NOT_ACTS = [
  'Juan es el mejor'
  , 'Creo que el reggaeton es mejor que el rock'
]

// R9: the same roll always gets the same category, impact and magnitude. It
// runs against the Ollama of Docker Compose (npm run test:consistency), with
// the rubric, the schema and the check of the answer of ADR-0006.
describe('AI evaluation consistency', function describeConsistency () {
  const askAi = createAiEvaluation(
    { ...loadAiConfig(process.env), provider: 'ollama' }
    , createLogger('warn')
    , createInMemoryCategories(LETTER_CATEGORIES))

  // All the runs at once, so Ollama evaluates them in parallel as with
  // EVALUATION_CONCURRENCY (features/stage-4-ai-capacity.md).
  async function askAtOnce (
    roll: Parameters<AskAi>[0]
  ): Promise<AiOutcome[]> {
    return await Promise.all(Array.from({ length: RUNS }
      , () => askAi(roll, null)))
  }

  it.each(ROLLS)('gives the same answer every time to "$description"'
    , async function sameAnswer ({ category: expected, impact, ...roll }) {
      const answers: string[] = []
      for (const outcome of await askAtOnce(roll)) {
        expect(outcome).toMatchObject(
          { status: 'valid', evaluation: { impact, isConcreteAction: true } })
        if (outcome.status === 'valid') {
          const { category, magnitude } = outcome.evaluation
          answers.push(`${category} ${magnitude}`)
        }
      }
      expect(new Set(answers).size).toBe(1)
      if (expected !== null) {
        expect(answers[0]).toMatch(new RegExp(`^${expected} `))
      }
    }, TEST_TIMEOUT_MS)

  it.each(NOT_ACTS)('says that "%s" is not a concrete act, every time'
    , async function rejectsNotAct (description) {
      for (const outcome of await askAtOnce({ description, evidence: null })) {
        expect(outcome).toMatchObject(
          { status: 'valid', evaluation: { isConcreteAction: false } })
      }
    }, TEST_TIMEOUT_MS)
})
