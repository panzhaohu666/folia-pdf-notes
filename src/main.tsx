import { createRoot } from 'react-dom/client'
import type { Bridge } from '../electron/model'
import App from './App'
import './style.css'

declare global { interface Window { folia: Bridge } }

createRoot(document.getElementById('root')!).render(<App />)
