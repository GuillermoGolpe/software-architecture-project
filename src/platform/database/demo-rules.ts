import type { Sequelize } from 'sequelize'
import {
  DEMO_ACTIVE_BATTLE_ID
  , DEMO_FINISHED_BATTLE_ID
  , DEMO_RULE_IDS
} from './demo-ids'

// The categories that the letter names, with the description the AI reads
// in the rubric (ADR-0006). Without them the AI would get no category and
// every evaluation would be invalid.
export const LETTER_CATEGORIES = [
  { name: 'Académica', description: 'estudio, exámenes, cursos y logros '
    + 'de la facultad o el colegio' }
  , { name: 'Deportiva', description: 'deportes, entrenamiento y actividad '
    + 'física' }
  , { name: 'Social', description: 'trato con otras personas: ayudar, '
    + 'organizar, hacer amigos o quedar mal con alguien' }
  , { name: 'Artística', description: 'música, dibujo, escritura, baile y '
    + 'otras formas de arte' }
  , { name: 'Gaming', description: 'videojuegos, partidas y logros dentro '
    + 'de un juego' }
  , { name: 'Competitiva', description: 'torneos y competencias fuera de los '
    + 'videojuegos, contra otras personas' }
  , { name: 'Cringe', description: 'situaciones vergonzosas o incómodas que '
    + 'hacen perder aura' }
]

// The letter's example first: Deportiva + Positivo + Épica = 1.000 Aura.
const DEMO_RULES = [
  [DEMO_RULE_IDS.sportsEpic, 'Deportiva', 'positive', 'epic', 1000]
  , [DEMO_RULE_IDS.sportsMinor, 'Deportiva', 'positive', 'minor', 100]
  , [DEMO_RULE_IDS.academicHigh, 'Académica', 'positive', 'high', 500]
  , [DEMO_RULE_IDS.cringeMedium, 'Cringe', 'negative', 'medium', -200]
] as const

// Running it again changes nothing (R4). The demo battles take the rules that
// the battles seeder gives them, as battles does when it creates a battle, and
// the finished one has already released them. So the demo can show that a
// rule in use is not switched off.
export async function seedDemoRules (database: Sequelize): Promise<void> {
  await database.transaction(async function saveRules (transaction) {
    for (const { name, description } of LETTER_CATEGORIES) {
      await database.query(`INSERT INTO categories (name, description)
        VALUES ($1, $2) ON CONFLICT DO NOTHING`
      , { bind: [name, description], transaction })
    }
    for (const [id, category, impact, magnitude, value] of DEMO_RULES) {
      await database.query(`INSERT INTO scoring_rules
        (id, category, impact, magnitude, value) VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT DO NOTHING`
      , { bind: [id, category, impact, magnitude, value], transaction })
    }
    for (const [battleId, releasedAt] of [[DEMO_ACTIVE_BATTLE_ID, null]
      , [DEMO_FINISHED_BATTLE_ID, new Date()]] as const) {
      await database.query(`INSERT INTO scoring_rule_uses
          (battle_id, rule_id, category, impact, magnitude, released_at)
        SELECT $1, id, category, impact, magnitude, $3
        FROM scoring_rules WHERE id = ANY($2::uuid[])
        ON CONFLICT DO NOTHING`
      , { bind: [battleId, Object.values(DEMO_RULE_IDS), releasedAt]
        , transaction })
    }
  })
}
