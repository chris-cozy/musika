import { createRoot } from 'react-dom/client'
import { App } from './App'
import { companionWindow, initialize } from './store'
import { Companion } from './mascot/Companion'
if (companionWindow) {
  document.body.classList.add('companion-window')
  document.title = 'Mika · Musika'
}
createRoot(document.getElementById('root')!).render(companionWindow ? <Companion /> : <App />)
void initialize()
