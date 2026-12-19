import { liangmi } from '@liangmi/vp-config'
import uno from 'unocss/vite'
import solid from 'vite-plugin-solid'

export default liangmi({
  lint: [
    { jsPlugins: ['eslint-plugin-solid'] },
    {
      files: ['src/**/*.tsx'],
      rules: {
        'solid/reactivity': 'error',
        'solid/no-destructure': 'error',
        'solid/jsx-no-undef': ['error', { typescriptEnabled: true }],
        'solid/no-react-specific-props': 'error',
        'solid/components-return-once': 'error',
        'solid/prefer-for': 'error',
        'solid/jsx-no-duplicate-props': 'error',
        'solid/validate-jsx-nesting': 'error',
        'solid/no-innerhtml': 'error',
        'solid/jsx-no-script-url': 'error',
        'solid/style-prop': 'error',
        'solid/event-handlers': 'error'
      }
    }
  ],
  base: './',
  plugins: [uno(), solid()],
  build: { target: 'esnext' }
})
