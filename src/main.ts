import { mount } from 'svelte'
import './app.css'
import App from './App.svelte'

const app = mount(App, {
  target: document.getElementById('app')!,
})

// Not while developing: there is no worker then. Browsers only allow one over https, or on localhost.
if (import.meta.env.PROD && 'serviceWorker' in navigator)
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('The app will not open offline:', e)))

export default app
