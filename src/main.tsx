import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'

/* Die Designschicht (src/design/*.css) haengt sich ohne festen Import ein.
   Fehlt der Ordner, liefert glob nichts, und die App laeuft schlicht weiter.
   buehne.css gehoert nur zur abgeschalteten Startseite und laedt mit ihr. */
import.meta.glob(['./design/*.css', '!./design/buehne.css'], { eager: true })

/* Theme so frueh wie moeglich setzen, damit nichts weiss aufblitzt. */
try {
  const stored = localStorage.getItem('cratewalk.theme')
  const mode = stored ? (JSON.parse(stored) as string) : 'system'
  // Dunkle Designs (E76) wie in ThemeToggle.tsx; hier nur das Setzen.
  const dark =
    mode === 'dark' ||
    mode === 'nacht' ||
    mode === 'graphit' ||
    (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
  if (['kontrast', 'salbei', 'ozean', 'nacht', 'graphit'].includes(mode)) document.documentElement.dataset.theme = mode
} catch {
  /* kein Zugriff auf localStorage, dann eben helles Theme */
}

/* Bewegungsstufe genauso frueh setzen wie das Theme, sonst blitzt beim
   Start kurz die falsche Stufe auf.
   Die Stufen und der Schluessel stehen in src/lib/bewegung.ts. Hier steht
   absichtlich nur das Setzen des Attributs, damit diese Datei an nichts
   haengt. */
try {
  const m = localStorage.getItem('cratewalk.motion')
  document.documentElement.dataset.motion = m === 'ruhig' || m === 'voll' ? m : 'normal'
} catch {
  document.documentElement.dataset.motion = 'normal'
}

/* Sprache und Leserichtung genauso frueh setzen wie Theme und Bewegung.
   Die Werte stehen in src/lib/i18n. Hier absichtlich nur das Setzen der
   Attribute, damit diese Datei nicht am Woerterbuch haengt. */
try {
  const gespeichert = localStorage.getItem('cratewalk.lang')
  const l =
    gespeichert === 'ar' || gespeichert === 'de'
      ? gespeichert
      : navigator.language?.toLowerCase().startsWith('ar')
        ? 'ar'
        : 'de'
  document.documentElement.lang = l
  document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr'
} catch {
  document.documentElement.lang = 'de'
  document.documentElement.dir = 'ltr'
}

/* Nach einem neuen Stand gibt es die alten Programmteile nicht mehr: ein Tipp
   auf Geld, Admin oder Grundriss taete dann nichts. Einmal neu laden holt den
   neuen Stand (hoechstens alle 10 Sekunden, damit nichts im Kreis laeuft). */
window.addEventListener('vite:preloadError', () => {
  const zuletzt = Number(sessionStorage.getItem('cratewalk.neu_geladen'))
  if (Date.now() - zuletzt < 10_000) return
  sessionStorage.setItem('cratewalk.neu_geladen', String(Date.now()))
  location.reload()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const base = import.meta.env.BASE_URL || '/'
    navigator.serviceWorker
      .register(`${base}sw.js`, { scope: base })
      .catch((err) => console.warn('[sw] Registrierung fehlgeschlagen:', err))
  })
}
