import js from '@eslint/js'
import pluginVue from 'eslint-plugin-vue'
import { globalIgnores } from 'eslint/config'
import { withVueTs, vueTsConfigs } from '@vue/eslint-config-typescript'

export default withVueTs(
  // some components still use a plain `<script setup>`
  { scriptLangs: ['ts', 'js'], rootDir: import.meta.dirname },
  globalIgnores(['dist/**', 'dist-ssr/**', 'coverage/**']),
  pluginVue.configs['flat/essential'],
  js.configs.recommended,
  // plain .js files keep espree, as with the old .eslintrc.cjs
  { files: ['**/*.{ts,mts,cts,tsx,vue}'], extends: [vueTsConfigs.base] },
  // TypeScript-only overrides of core rules, kept off .vue files as in v13.
  // Not '**/*.ts': withVueTs adds '**/*.vue' to any config listing that glob.
  { files: ['**/*.{ts,mts,cts,tsx}'], extends: [vueTsConfigs.eslintRecommended] },
  {
    files: ['**/*.{ts,mts,cts,tsx,vue}'],
    rules: {
      'no-unused-vars': 'off',
      'no-undef': 'off',
      '@typescript-eslint/no-unused-vars': 'warn',
    },
  },
)
