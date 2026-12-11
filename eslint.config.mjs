// Enforces the npm coding style and the rules in AGENTS.md. Each style rule
// of AGENTS.md has an example in test/fixtures/lint/ and a test for it.
import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import stylistic from '@stylistic/eslint-plugin'
import checkFile from 'eslint-plugin-check-file'

const UNDEFINED_ASSIGNMENT =
  "AssignmentExpression[right.type='Identifier'][right.name='undefined']"

export default tseslint.config(
  { ignores: ['dist/', 'coverage/', 'test/fixtures/'] }
  , js.configs.recommended
  , ...tseslint.configs.recommendedTypeChecked
  , {
    files: ['**/*.ts']
    , languageOptions: {
      parserOptions: {
        projectService: true
        , tsconfigRootDir: import.meta.dirname
      }
    }
    , plugins: { '@stylistic': stylistic, 'check-file': checkFile }
    , rules: {
      '@stylistic/indent': ['error', 2]
      , '@stylistic/max-len': ['error', { code: 80, ignoreUrls: true }]
      , '@stylistic/semi': ['error', 'never'
        , { beforeStatementContinuationChars: 'always' }]
      , 'no-unexpected-multiline': 'error'
      , '@stylistic/quotes': ['error', 'single', { avoidEscape: true }]
      , '@stylistic/comma-style': ['error', 'first']
      , '@stylistic/comma-dangle': ['error', 'never']
      , '@stylistic/member-delimiter-style': ['error', {
        multiline: { delimiter: 'none' }
        , singleline: { delimiter: 'comma', requireLast: false }
      }]
      , '@stylistic/brace-style': ['error', '1tbs']
      , '@stylistic/space-before-function-paren': ['error', 'always']
      , '@stylistic/keyword-spacing': 'error'
      , '@stylistic/object-curly-spacing': ['error', 'always']
      , '@stylistic/no-trailing-spaces': 'error'
      , '@stylistic/eol-last': 'error'
      , '@typescript-eslint/naming-convention': ['error'
        , { selector: 'default', format: ['camelCase'] }
        , { selector: 'variable', format: ['camelCase', 'UPPER_CASE'] }
        , { selector: 'typeLike', format: ['PascalCase'] }
        , { selector: 'enumMember', format: ['UPPER_CASE'] }
        , { selector: 'objectLiteralProperty', format: null }
        , { selector: 'import', format: null }]
      , 'check-file/filename-naming-convention': ['error'
        , { '**/*.ts': 'KEBAB_CASE' }
        , { ignoreMiddleExtensions: true }]
      , 'check-file/folder-naming-convention': ['error'
        , { '{src,test}/**/': 'KEBAB_CASE' }]
      // Named functions keep stack traces readable (npm coding style). Arrow
      // functions are allowed (features/stage-0-project-setup.md).
      , 'func-names': ['error', 'always']
      , 'no-restricted-syntax': ['error', {
        selector: UNDEFINED_ASSIGNMENT
        , message: 'Use null for an intentionally empty value.'
      }]
      , 'no-undef-init': 'error'
      , '@typescript-eslint/only-throw-error': 'error'
      , '@typescript-eslint/no-explicit-any': 'error'
      , '@typescript-eslint/no-floating-promises': 'error'
      , '@typescript-eslint/no-unused-vars': 'error'
      // ADR-0002: the schema only changes through versioned migrations.
      , 'no-restricted-properties': ['error', {
        property: 'sync'
        , message: 'Use a versioned migration instead of sync() (ADR-0002).'
      }]
    }
  }
  // sequelize-cli applies migrations and seeders in file name order, so their
  // names start with a timestamp (AGENTS.md, "Herramientas").
  , {
    files: ['src/platform/database/migrations/*.ts'
      , 'src/platform/database/seeders/*.ts']
    , rules: {
      'check-file/filename-naming-convention': ['error'
        , { '**/*.ts': '+([0-9])-+([a-z0-9])*(-+([a-z0-9]))' }
        , { ignoreMiddleExtensions: true }]
    }
  }
)
