import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles/tokens.css'
import './styles/base.css'
import './styles/components.css'
import './styles/workspace.css'
import './styles/reader.css'
import './styles/editor.css'
import './styles/vault.css'
import { workspace } from './workspace/store'

// Open the local vault and return to the manuscript that was open last time.
// Started before the first render so nothing can be opened into the wrong place.
void workspace.boot()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

