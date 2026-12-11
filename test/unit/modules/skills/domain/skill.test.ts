import {
  appliesTo
  , applyEffect
  , isOnSale
  , parseNewSkill
  , parseSkillChanges
  , MAX_MULTIPLIER
  , type Skill
} from '../../../../../src/modules/skills/domain/skill'
import {
  MAX_RULE_VALUE
} from '../../../../../src/modules/rules/domain/scoring-rule'
import { INTEGER } from '../../../../../src/platform/schemas'

const DOUBLE_AURA = {
  name: 'Double Aura'
  , description: 'Duplica el siguiente evento positivo'
  , price: 500
  , validFrom: '2026-11-01T00:00:00.000Z'
  , effect: 'MULTIPLY'
  , effectValue: 2
  , conditions: { impact: 'positive' }
  , consumable: true
}

describe('a new Skill', function describeNewSkill () {
  it('reads Double Aura, with the missing conditions as "any"'
    , function readsDoubleAura () {
      expect(parseNewSkill(DOUBLE_AURA)).toEqual({
        ...DOUBLE_AURA
        , validFrom: new Date(DOUBLE_AURA.validFrom)
        , validUntil: null
        , conditions: { category: null, impact: 'positive', magnitude: null }
      })
    })

  it('takes Second Chance without a value', function readsSecondChance () {
    expect(parseNewSkill({ ...DOUBLE_AURA, effect: 'SECOND_CHANCE'
      , effectValue: null, conditions: {} })).not.toBeNull()
  })

  it('keeps the highest rule times the highest multiplier in an INTEGER, the '
    + 'column of the result of an event', function fitsEvent () {
    expect(INTEGER.safeParse(MAX_RULE_VALUE * MAX_MULTIPLIER).success)
      .toBe(true)
    expect(INTEGER.safeParse(-MAX_RULE_VALUE * MAX_MULTIPLIER).success)
      .toBe(true)
  })

  it('takes the highest multiplier', function takesHighestMultiplier () {
    expect(parseNewSkill({ ...DOUBLE_AURA, effectValue: 2_000 }))
      .not.toBeNull()
  })

  it.each([
    ['a multiplier below 2', { effectValue: 1 }]
    , ['a shield over 100%', { effect: 'SHIELD', effectValue: 120
      , conditions: {} }]
    , ['a value for Second Chance', { effect: 'SECOND_CHANCE'
      , conditions: {} }]
    , ['a condition that contradicts the effect'
      , { conditions: { impact: 'negative' } }]
    , ['a period that ends before it starts'
      , { validUntil: '2026-10-01T00:00:00.000Z' }]
    , ['a negative price', { price: -1 }]
    , ['a price too big for the database', { price: 3_000_000_000 }]
    , ['a multiplier over the cap', { effectValue: 2_001 }]
    , ['a multiplier too big for the database'
      , { effectValue: 3_000_000_000 }]
    , ['no consumable', { consumable: undefined }]
    , ['an unknown magnitude', { conditions: { magnitude: 'huge' } }]
  ])('rejects %s', function rejects (name, change) {
    expect(parseNewSkill({ ...DOUBLE_AURA, ...change })).toBeNull()
  })
})

describe('the changes to a Skill', function describeChanges () {
  it('keeps only the fields that came', function keepsSent () {
    expect(parseSkillChanges({ price: 300 })).toEqual({ price: 300 })
  })

  it('rejects a field that is not valid on its own', function rejects () {
    expect(parseSkillChanges({ price: 'free' })).toBeNull()
  })
})

describe('the store', function describeStore () {
  const skill = parseNewSkill({ ...DOUBLE_AURA
    , validUntil: '2026-12-01T00:00:00.000Z' })
  if (skill === null) {
    throw new Error('The example Skill is not valid')
  }
  const onSale: Skill = { ...skill, id: 'id', enabled: true }

  it.each([
    ['before its period', '2026-10-31T23:59:59.000Z', true, false]
    , ['in its period', '2026-11-15T00:00:00.000Z', true, true]
    , ['after its period', '2026-12-01T00:00:00.000Z', true, false]
    , ['disabled in its period', '2026-11-15T00:00:00.000Z', false, false]
  ])('sells a Skill %s: %s', function sells (name, now, enabled, expected) {
    expect(isOnSale({ ...onSale, enabled }, new Date(now))).toBe(expected)
  })
})

describe('applying an armed Skill (F16)', function describeApplying () {
  const now = new Date('2026-11-15T00:00:00.000Z')
  const base: Skill = {
    id: 'id'
    , name: 'Anti-Cringe'
    , description: 'Limita una penalización de Cringe'
    , price: 300
    , validFrom: new Date('2026-11-01T00:00:00.000Z')
    , validUntil: new Date('2026-12-01T00:00:00.000Z')
    , effect: 'CAP'
    , effectValue: 300
    , conditions: { category: 'Cringe', impact: null, magnitude: null }
    , consumable: true
    , enabled: true
  }
  const cringeLoss = { category: 'Cringe', impact: 'negative'
    , magnitude: 'high' } as const

  it('applies when the roll meets every condition', function applies () {
    expect(appliesTo(base, cringeLoss, now)).toBe(true)
  })

  it('applies a disabled Skill, which was already armed (ADR-0011)'
    , function appliesDisabled () {
      expect(appliesTo({ ...base, enabled: false }, cringeLoss, now))
        .toBe(true)
    })

  it.each([
    ['of another category', { ...cringeLoss, category: 'Social' }, base]
    , ['with the impact its effect does not work on'
      , { ...cringeLoss, impact: 'positive' as const }
      , { ...base, conditions: { ...base.conditions, category: null } }]
    , ['of another magnitude', cringeLoss, { ...base
      , conditions: { ...base.conditions, magnitude: 'epic' as const } }]
    , ['after its period', cringeLoss, { ...base
      , validUntil: new Date('2026-11-10T00:00:00.000Z') }]
    , ['before its period', cringeLoss, { ...base
      , validFrom: new Date('2026-11-20T00:00:00.000Z') }]
    , ['as a Second Chance', cringeLoss, { ...base
      , effect: 'SECOND_CHANCE' as const, effectValue: null }]
  ])('does not apply to a roll %s', function doesNotApply (name, roll, skill) {
    expect(appliesTo(skill, roll, now)).toBe(false)
  })

  it.each([
    ['MULTIPLY', 2, 1000, 2000]
    , ['SHIELD', 50, -150, -75]
    , ['SHIELD', 30, -15, -11]
    , ['SHIELD', 50, -15, -8]
    , ['SHIELD', 100, -15, 0]
    , ['CAP', 300, -800, -300]
    , ['CAP', 300, -200, -200]
    , ['CAP', 0, -200, 0]
  ] as const)('%s with %d turns %d into %d', function calculates (
    effect
    , effectValue
    , baseValue
    , result
  ) {
    expect(applyEffect({ ...base, effect, effectValue }, baseValue))
      .toBe(result)
  })
})
