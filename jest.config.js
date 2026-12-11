// jose ships only as ES modules, so Jest compiles it to CommonJS like our
// own code. Jest matches transform keys against the native path, so the
// separators accept both / and \ (Windows). Jest normalizes the separators of
// transformIgnorePatterns by itself, so that pattern keeps /.
const TRANSFORM = {
  '^.+\\.ts$': 'ts-jest'
  , '^.+[/\\\\]node_modules[/\\\\]jose[/\\\\].+\\.js$': [
    'ts-jest'
    , { tsconfig: { allowJs: true } }
  ]
}
const TRANSFORM_IGNORE_PATTERNS = ['/node_modules/(?!jose/)']

module.exports = {
  projects: [
    {
      displayName: 'unit'
      , testMatch: ['<rootDir>/test/unit/**/*.test.ts']
      , transform: TRANSFORM
      , transformIgnorePatterns: TRANSFORM_IGNORE_PATTERNS
    }
    , {
      displayName: 'integration'
      , testMatch: ['<rootDir>/test/integration/**/*.test.ts']
      , transform: TRANSFORM
      , transformIgnorePatterns: TRANSFORM_IGNORE_PATTERNS
      , globalSetup: '<rootDir>/test/integration/global-setup.ts'
    }
    // Against Ollama, apart from npm test because it needs the model and
    // takes minutes (R9, ADR-0006).
    , {
      displayName: 'consistency'
      , testMatch: ['<rootDir>/test/consistency/**/*.test.ts']
      , transform: TRANSFORM
      , transformIgnorePatterns: TRANSFORM_IGNORE_PATTERNS
    }
  ]
}
