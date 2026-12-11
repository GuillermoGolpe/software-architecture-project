import { QueryTypes, type Sequelize, type Transaction } from 'sequelize'
import { recordOperation } from '../../../../platform/operations'
import {
  closeNotice as closeOutboxNotice
  , publishNotice
} from '../../../../platform/queue/outbox'
import type {
  EvaluationStore
  , FindEvaluations
  , LastAiAnswer
  , RecordedEvaluation
} from '../../application/ports'
import { ROLL_EVALUATED_NOTICE } from '../../domain/ai-evaluation'

// The evaluations, the invalid answers and the decisions of the moderators
// are only inserted, never changed (ADR-0002, ADR-0006).
export function createPostgresEvaluationStore (
  database: Sequelize
): EvaluationStore {
  async function selectOne<Row extends object> (
    sql: string
    , bind: unknown[] = []
  ): Promise<Row> {
    const [row]: Array<Row | undefined> = await database.query<Row>(sql
      , { bind, type: QueryTypes.SELECT })
    if (row === undefined) {
      throw new Error(`No row for: ${sql.trim()}`)
    }
    return row
  }

  return {
    runInTransaction: async function runInTransaction (work) {
      return await database.transaction(work)
    }
    , findConfidenceThreshold: async function findConfidenceThreshold () {
      const { threshold } = await selectOne<{ threshold: number }>(
        'SELECT confidence_threshold AS threshold FROM evaluation_settings')
      return threshold
    }
    , changeConfidenceThreshold: async function changeConfidenceThreshold (
      change
    ) {
      await database.transaction(async function save (transaction) {
        const [, changed] = await database.query(
          'UPDATE evaluation_settings SET confidence_threshold = $1'
          , { bind: [change.value], transaction, type: QueryTypes.UPDATE })
        // Never an operation without its change (ADR-0004).
        if (changed !== 1) {
          throw new Error('evaluation_settings has no row')
        }
        await recordOperation(database, transaction, {
          actor: { type: 'user', id: change.adminId }
          , action: 'CONFIDENCE_THRESHOLD_CHANGED'
          , entityType: 'evaluation-settings'
          , entityId: 'confidence-threshold'
          , requestId: change.requestId
        })
      })
    }
    // Only the answers after the last closing of the roll, by the AI or a
    // moderator: a roll that Second Chance reprocesses starts again from
    // zero, and is not sent the reason of an old answer (ADR-0016, point 2).
    , findInvalidAnswers: async function findInvalidAnswers (rollId) {
      return await selectOne(`
        SELECT count(*)::int AS count
          , (array_agg(reason ORDER BY answered_at DESC))[1] AS "lastReason"
        FROM ai_invalid_answers
        WHERE roll_id = $1 AND answered_at > GREATEST(
          (SELECT max(evaluated_at) FROM ai_evaluations WHERE roll_id = $1)
          , (SELECT max(decided_at) FROM moderation_decisions
            WHERE roll_id = $1)
          , '-infinity'::timestamptz)
      `, [rollId])
    }
    , saveInvalidAnswer: async function saveInvalidAnswer (answer) {
      await database.query(`
        INSERT INTO ai_invalid_answers (roll_id, reason, rubric_version)
        VALUES ($1, $2, $3)
      `, { bind: [answer.rollId, answer.reason, answer.rubricVersion] })
    }
    , saveEvaluation: async function saveEvaluation (saved, transaction) {
      const { evaluation } = saved
      const [{ id }] = await database.query<{ id: string }>(`
        INSERT INTO ai_evaluations (roll_id, decision, category, impact
          , magnitude, confidence, suggested_score, is_concrete_action
          , confidence_threshold, rubric_version, categories)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        RETURNING id
      `, {
        bind: [saved.rollId, saved.decision, evaluation.category
          , evaluation.impact, evaluation.magnitude, evaluation.confidence
          , evaluation.suggestedScore, evaluation.isConcreteAction
          , saved.confidenceThreshold, saved.rubricVersion
          , JSON.stringify(saved.categories)]
        , transaction: transaction as Transaction
        , type: QueryTypes.SELECT
      })
      return id
    }
    , publishRollEvaluated: async function publishRollEvaluated (
      notice
      , transaction
    ) {
      await publishNotice(database, transaction as Transaction
        , { type: ROLL_EVALUATED_NOTICE, payload: { ...notice } })
    }
    , closeNotice: async function closeNotice (noticeId, transaction) {
      return await closeOutboxNotice(database, transaction as Transaction
        , noticeId)
    }
    , findLastAiAnswers: async function findLastAiAnswers (rollIds) {
      return await database.query<LastAiAnswer>(`
        SELECT asked.roll_id AS "rollId"
          , (SELECT jsonb_build_object('category', category
              , 'impact', impact, 'magnitude', magnitude
              , 'confidence', confidence)
            FROM ai_evaluations WHERE roll_id = asked.roll_id
            ORDER BY evaluated_at DESC LIMIT 1) AS "lastEvaluation"
          , ARRAY(SELECT reason FROM ai_invalid_answers
            WHERE roll_id = asked.roll_id
            ORDER BY answered_at) AS "invalidReasons"
        FROM unnest($1::uuid[]) WITH ORDINALITY AS asked (roll_id, position)
        ORDER BY asked.position
      `, { bind: [rollIds], type: QueryTypes.SELECT })
    }
    , saveModerationDecision: async function saveModerationDecision (
      decision
      , transaction
    ) {
      const { outcome } = decision
      const classification = outcome.decision === 'CLASSIFIED'
        ? outcome.classification
        : null
      const sqlTransaction = transaction as Transaction
      const [{ id }] = await database.query<{ id: string }>(`
        INSERT INTO moderation_decisions (roll_id, moderator_id, decision
          , category, impact, magnitude, reason)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING id
      `, {
        bind: [decision.rollId, decision.moderatorId, outcome.decision
          , classification?.category ?? null, classification?.impact ?? null
          , classification?.magnitude ?? null
          , outcome.decision === 'REJECTED' ? outcome.reason : null]
        , transaction: sqlTransaction
        , type: QueryTypes.SELECT
      })
      await recordOperation(database, sqlTransaction, {
        actor: { type: 'user', id: decision.moderatorId }
        , action: outcome.decision === 'CLASSIFIED'
          ? 'ROLL_CLASSIFIED'
          : 'ROLL_REJECTED'
        , entityType: 'aura-roll'
        , entityId: decision.rollId
        , requestId: decision.requestId
      })
      return id
    }
  }
}

const CLASSIFICATION_COLUMNS = `id, roll_id AS "rollId", category, impact
  , magnitude`

// The evaluations that other modules explain, by id: the ones of the AI and
// the classifications of the Moderators (F19, ADR-0014).
export function createEvaluationsReading (
  database: Sequelize
): FindEvaluations {
  async function select (sql: string, ids: string[])
    : Promise<RecordedEvaluation[]> {
    return await database.query<RecordedEvaluation>(sql
      , { bind: [ids], type: QueryTypes.SELECT })
  }

  return async function findEvaluations (ids) {
    const [byAi, byModerators] = await Promise.all([
      select(`SELECT 'ai' AS "by", ${CLASSIFICATION_COLUMNS}, confidence
        , suggested_score AS "suggestedScore", evaluated_at AS "evaluatedAt"
        FROM ai_evaluations WHERE id = ANY($1::uuid[])`, ids)
      , select(`SELECT 'moderator' AS "by", ${CLASSIFICATION_COLUMNS}
        , moderator_id AS "moderatorId", decided_at AS "evaluatedAt"
        FROM moderation_decisions
        WHERE id = ANY($1::uuid[]) AND decision = 'CLASSIFIED'`, ids)
    ])
    return [...byAi, ...byModerators]
  }
}
