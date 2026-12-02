// Lint do Balcão (gates G2, G5 e G11). Rode pelos gates: npm run gates.
import js from '@eslint/js'
import { defineConfig } from 'eslint/config'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import balcao from './scripts/eslint-balcao.mjs'

export default defineConfig(
  {
    ignores: ['**/node_modules/**', '**/dist/**', '.harness/**', 'kit-gates/**', 'blackbox/**', 'scripts/**', '*.config.mjs'],
  },
  {
    // Comentários de supressão não valem: o ESLint ignora e avisa (e aviso reprova a G2).
    linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'error' },
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['api/**/*.{ts,mts}'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['web/src/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['web/*.ts'],
    languageOptions: { globals: globals.node },
  },
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { caughtErrors: 'all', ignoreRestSiblings: false, argsIgnorePattern: '^_' }],
      '@typescript-eslint/ban-ts-comment': [
        'error',
        { 'ts-ignore': true, 'ts-nocheck': true, 'ts-expect-error': true, 'ts-check': false },
      ],
    },
  },
  {
    // G5 e G11: só src/config/ conhece o ambiente e os endereços da cópia.
    files: ['api/src/**/*.{ts,tsx,mts}', 'web/src/**/*.{ts,tsx}'],
    ignores: ['api/src/config/**', 'web/src/config/**'],
    plugins: { balcao },
    rules: {
      'balcao/env-fora-de-config': 'error',
      'balcao/endereco-fixo': 'error',
    },
  },
)
