import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import { liangmi } from '@liangmi/vp-config'

const chromiumLit = resolve(
  import.meta.dirname,
  '../chromium/src/out/Interface/gen/third_party/lit/v3_0/minified/lit.rollup.js'
)

// Chromium supplies these modules from the same WebUI origin at runtime.
const nativeModules = [
  /^chrome:\/\//,
  './browser.mojom-webui.js',
  './side_panel.js',
  './webview.js'
]

export default liangmi({
  lint: [
    {
      files: ['src/**/*.ts'],
      rules: {
        'max-classes-per-file': ['error', { max: 2 }],
        'typescript/parameter-properties': ['error', { allow: ['private readonly', 'readonly'] }]
      }
    },
    {
      // LivePage updates its public tab and data as Chromium sends changes.
      files: ['src/session.ts'],
      rules: {
        'typescript/parameter-properties': [
          'error',
          { allow: ['private readonly', 'readonly', 'public'] }
        ]
      }
    }
  ],
  test: {
    environment: 'node',
    alias: {
      'chrome://resources/lit/v3_0/lit.rollup.js': existsSync(chromiumLit)
        ? chromiumLit
        : resolve(import.meta.dirname, 'tests/lit.ts')
    }
  },
  build: {
    lib: {
      entry: 'src/afterglow.ts',
      formats: ['es'],
      cssFileName: 'afterglow'
    },
    target: 'esnext',
    rolldownOptions: {
      external: nativeModules,
      makeAbsoluteExternalsRelative: false,
      output: {
        // Chromium reserves a fixed GRIT ID range for this WebUI. Bundle the
        // Local modules into one entry and keep native modules external.
        entryFileNames: 'afterglow.js'
      }
    }
  }
})
