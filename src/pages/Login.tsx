import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Button, ErrorBox, Field, Input, PasswordInput } from '../components/ui'
import { useAuth } from '../lib/auth'
import { useT } from '../lib/i18n'
import { getLastProject } from '../lib/lastProject'
import { DEMO_PASSWORD } from '../demo/client'

/* Die Startseite ist absichtlich leer: nur die Anmeldung, ohne Logo und
 * Namen (Produktentscheidung). Konten gibt es nur vom Admin, darum fehlen
 * Registrieren und Werbetext. */
function zielNachAnmeldung(from: string | null): string {
  if (from) return from
  const last = getLastProject()
  return last ? `/app/p/${last}` : '/app'
}

export default function Login() {
  const { signIn, session, ready } = useAuth()
  const nav = useNavigate()
  const loc = useLocation()
  const t = useT()
  const from = (loc.state as { from?: string } | null)?.from ?? null

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (ready && session) return <Navigate to={zielNachAnmeldung(from)} replace />

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await signIn(email, password)
      nav(zielNachAnmeldung(from), { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  async function demoAnmelden(login: string) {
    setError(null)
    setBusy(true)
    try {
      await signIn(login, DEMO_PASSWORD)
      nav(zielNachAnmeldung(from), { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="anmeldung safe-top flex min-h-screen items-center justify-center bg-paper px-5 pb-16">
      <div className="w-full max-w-sm">
        <h1 className="sr-only">{t('konto.anmelden')}</h1>
        <form onSubmit={onSubmit} className="space-y-4 sm:rounded-[24px] sm:bg-surface sm:p-7 sm:shadow-karte">
          <Field label={t('konto.login')}>
            <Input
              type="text"
              dir="ltr"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label={t('konto.passwort')}>
            <PasswordInput
              anzeigbar={false}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          {error ? <ErrorBox error={error} /> : null}
          <Button type="submit" full size="lg" loading={busy}>
            {t('konto.anmelden')}
          </Button>
        </form>
        <div className="mt-6 space-y-2 rounded-[20px] border border-line bg-surface p-4 text-center" data-demo-login>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Demo, no sign-up needed</p>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => demoAnmelden('dana')}>Dana, Admin</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => demoAnmelden('mika')}>Mika, Member</Button>
          </div>
          <p className="text-xs text-muted">All data is invented and lives in this browser only.</p>
        </div>
      </div>
    </main>
  )
}
