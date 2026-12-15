import js from '@eslint/js';
import globals from 'globals';
import pluginVue from 'eslint-plugin-vue';
import tseslint from 'typescript-eslint';

const sharedRules = {
  'no-console': 'off',
  '@typescript-eslint/no-explicit-any': 'off',
  '@typescript-eslint/no-unused-vars': [
    'error',
    { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
  ],
  '@typescript-eslint/no-empty-object-type': 'off',
  '@typescript-eslint/no-require-imports': 'off',
  'no-empty': ['error', { allowEmptyCatch: false }],
};

/** ESLint flat config for Node / NestJS / shared TypeScript packages. */
export function nodeConfig({ test = false } = {}) {
  return tseslint.config(
    { ignores: ['dist/**', 'node_modules/**', 'coverage/**', '.nuxt/**', '.output/**', 'uploads/**'] },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    {
      languageOptions: {
        globals: { ...globals.node, ...(test ? globals.vitest : {}) },
      },
      rules: sharedRules,
    },
  );
}

/** ESLint flat config for Nuxt / Vue 3 applications. */
export function vueConfig() {
  return tseslint.config(
    { ignores: ['dist/**', 'node_modules/**', '.nuxt/**', '.output/**', 'coverage/**', 'public/**'] },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    ...pluginVue.configs['flat/recommended'],
    {
      languageOptions: {
        globals: { ...globals.browser, ...globals.node },
        parserOptions: {
          parser: tseslint.parser,
          extraFileExtensions: ['.vue'],
          sourceType: 'module',
        },
      },
      rules: {
        ...sharedRules,
        // Nuxt auto-imports (ref, computed, useFetch, …) are resolved by the Nuxt type checker,
        // so the core no-undef rule cannot see them and is disabled for TS/Vue sources.
        'no-undef': 'off',
        'vue/multi-word-component-names': 'off',
        'vue/max-attributes-per-line': 'off',
        'vue/singleline-html-element-content-newline': 'off',
        'vue/html-self-closing': 'off',
        'vue/attributes-order': 'off',
        'vue/require-default-prop': 'off',
        'vue/first-attribute-linebreak': 'off',
        'vue/html-indent': 'off',
        'vue/html-closing-bracket-newline': 'off',
      },
    },
    {
      // UiIcon renders a static, compile-time constant icon map via v-html; no user input reaches it.
      files: ['**/components/UiIcon.vue'],
      rules: { 'vue/no-v-html': 'off' },
    },
  );
}
