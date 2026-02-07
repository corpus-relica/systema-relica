module.exports = {
  parser: '@typescript-eslint/parser',
  parserOptions: {
    project: 'tsconfig.json',
    tsconfigRootDir: __dirname,
    sourceType: 'module',
  },
  plugins: [
    '@typescript-eslint/eslint-plugin',
    'boundaries',
  ],
  extends: [
    'plugin:@typescript-eslint/recommended',
    'plugin:boundaries/recommended',
  ],
  root: true,
  env: {
    node: true,
    jest: true,
  },
  ignorePatterns: ['.eslintrc.js', 'dist', 'node_modules'],
  rules: {
    '@typescript-eslint/interface-name-prefix': 'off',
    '@typescript-eslint/explicit-function-return-type': 'off',
    '@typescript-eslint/explicit-module-boundary-types': 'off',
    '@typescript-eslint/no-explicit-any': 'off',
    'boundaries/element-types': [
      'error',
      {
        default: 'disallow',
        rules: [
          {
            from: 'gateway',
            allow: ['orchestration', 'types'],
          },
          {
            from: 'orchestration',
            allow: ['domains', 'foundation', 'types'],
          },
          {
            from: 'domains',
            allow: ['foundation', 'types'],
          },
          {
            from: 'foundation',
            allow: ['types'],
          },
        ],
      },
    ],
  },
  settings: {
    'boundaries/elements': [
      {
        type: 'gateway',
        pattern: 'src/websocket/**/*',
      },
      {
        type: 'orchestration',
        pattern: 'src/orchestration/**/*',
      },
      {
        type: 'domains',
        pattern: 'src/(physical-object|aspect|role|relation|occurrence|temporal|model-retrieval|validation)/**/*',
      },
      {
        type: 'foundation',
        pattern: 'src/foundation/**/*',
      },
      {
        type: 'types',
        pattern: 'src/types/**/*',
      },
    ],
  },
};