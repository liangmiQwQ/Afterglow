import { batch } from 'solid-js'
import { render } from 'solid-js/web'

import '@fontsource-variable/inter/standard.css'
import 'virtual:uno.css'
import './style.css'
import { keydown, listen } from './actions'
import { App } from './App'

globalThis.desktop.listen(message => batch(() => listen(message)))
globalThis.addEventListener('keydown', event => batch(() => keydown(event)))
render(() => <App />, document.querySelector('#app')!)
