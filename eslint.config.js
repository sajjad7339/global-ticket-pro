import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'dist-backend/**/*', 'node_modules/**/*', 'backend/node_modules/**/*', 'src/**/*', 'server.ts'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
