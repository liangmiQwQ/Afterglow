import { liangmi } from '@liangmi/vp-config'

// Chromium supplies these modules from the same WebUI origin at runtime.
const nativeModules = [
  /^chrome:\/\//,
  './browser.mojom-webui.js',
  './side_panel.js',
  './webview.js'
]

export default liangmi({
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
