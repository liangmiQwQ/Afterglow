import { defineConfig, presetIcons, presetWind4 } from 'unocss'

export default defineConfig({
  presets: [
    presetWind4({ preflights: { reset: false } }),
    presetIcons({ extraProperties: { display: 'inline-block', 'flex-shrink': '0' } })
  ],
  content: { pipeline: { include: [/\/src\/.*\.tsx?$/] } }
})
