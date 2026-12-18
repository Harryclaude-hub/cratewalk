import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Bell, BellOff, Camera, LogOut, ShieldCheck, Trash2 } from 'lucide-react'
import { AppHeader, Page } from '../components/AppShell'
import { Geraete } from '../components/Geraete'
import { InstallCard } from '../components/InstallCard'
import { ALLE_DESIGNS, MODE_KEY, useTheme } from '../components/ThemeToggle'
import {
  Avatar,
  Button,
  Card,
  ErrorBox,
  Field,
  Input,
  Loading,
  PasswordInput,
  Switch,
  useToast,
} from '../components/ui'
import { STUFEN, STUFE_SYMBOL, useMotion, type Stufe } from '../lib/bewegung'
import { displayNameOf, useAuth } from '../lib/auth'
import { getPrefs, istAdmin, setPrefs } from '../lib/api'
import { profilBildEntfernen, profilBildHochladen, useBildAdresse } from '../lib/media'
import { useT } from '../lib/i18n'
import { emailAnzeige, istInternesKonto, passwortPruefen } from '../lib/konto'
import { passwortFehlerSatz } from '../lib/passwort'
import { disablePush, enablePush, pushState, type PushState } from '../lib/push'
import type { NotificationPrefs } from '../lib/types'

/* Nicht der fertige Satz, sondern der Schluessel dazu. So steht der Text
 * im Woerterbuch und wechselt mit der Sprache mit. */
const PUSH_KEY: Record<PushState, string> = {
  unsupported: 'einstellungen.push_unsupported',
  'no-key': 'einstellungen.push_no_key',
  denied: 'einstellungen.push_denied',
  default: 'einstellungen.push_default',
  'granted-off': 'einstellungen.push_granted_off',
  'granted-on': 'einstellungen.push_granted_on',
}

/* Die Namen der Bewegungsstufen stehen hier und nicht in motion.tsx, damit
 * die Designschicht ohne Woerterbuch auskommt und loeschbar bleibt. */
const BEWEGUNG_KEY: Record<Stufe, string> = {
  ruhig: 'einstellungen.bewegung_ruhig',
  normal: 'einstellungen.bewegung_normal',
  voll: 'einstellungen.bewegung_voll',
}

/* Eigene Abschnittsueberschrift, weil die Einstellungen die einzige Seite
 * sind, auf der man sich durch lauter kleine Schalter liest. Da darf die
 * Ueberschrift nicht kleiner sein als das, was darunter steht. */
function Abschnitt({ children }: { children: ReactNode }) {
  return <h2 className="mb-3 text-xl font-black tracking-tight">{children}</h2>
}

/** Farbprobe je Design: Grund, Karte, Schrift, Hauptknopf (Werte aus
 *  src/index.css und src/design/themen.css). Nur Anzeige. System zeigt
 *  hell und dunkel. */
const DESIGN_PROBE: Record<(typeof ALLE_DESIGNS)[number], string[]> = {
  system: ['#f4eee3', '#1c1814', '#ad560c'],
  light: ['#f4eee3', '#fcf9f3', '#1f1b15', '#ad560c'],
  dark: ['#1c1814', '#262119', '#f1ebe0', '#f6a860'],
  kontrast: ['#ffffff', '#ececec', '#000000', '#8a3200'],
  salbei: ['#eef1ea', '#f9fbf6', '#18201a', '#36623f'],
  ozean: ['#ecf1f6', '#f8fafd', '#121b26', '#1f5b8f'],
  nacht: ['#0f1622', '#172131', '#e8eef7', '#7fb6f0'],
  graphit: ['#161718', '#202223', '#eceeef', '#5fd0c0'],
}

export default function Settings() {
  const { user, profile, updateProfile, passwortAendern, signOut } = useAuth()
  const { mode, setMode } = useTheme()
  const { stufe, setStufe } = useMotion()
  const toast = useToast()
  const nav = useNavigate()
  const t = useT()
  const [admin, setAdmin] = useState(false)
  // Startpasswort vom Admin: bis ein eigenes gesetzt ist, gibt die App nur diese Seite frei (Gate in App.tsx).
  const zwang = user?.user_metadata?.passwort_aendern === true
  const [zwangErledigt, setZwangErledigt] = useState(false)
  const anzeigeName = emailAnzeige(user?.email)
  const intern = istInternesKonto(user?.email)
  useEffect(() => {
    let alive = true
    istAdmin()
      .then((ja) => alive && setAdmin(ja))
      .catch((err: unknown) => console.warn('[einstellungen] Admin nicht geprueft:', err instanceof Error ? err.message : err))
    return () => {
      alive = false
    }
  }, [])

  const [name, setName] = useState(profile?.display_name ?? '')
  const [password, setPassword] = useState('')
  const [passwordNochmal, setPasswordNochmal] = useState('')
  const [passFehler, setPassFehler] = useState<string | null>(null)
  // Nach dem Aendern gehen alle drei Augen wieder zu.
  const [verbergen, setVerbergen] = useState(0)
  const [busyName, setBusyName] = useState(false)
  const [busyBild, setBusyBild] = useState(false)
  const profilBild = useBildAdresse('avatars', profile?.avatar_path)

  /** Neues Profilbild (E113): erst hochladen, dann am Profil merken, dann das
   *  alte wegraeumen. Klappt das Merken nicht, geht das neue wieder weg. */
  async function bildSetzen(file: File | undefined) {
    if (!file || !user) return
    setBusyBild(true)
    const alt = profile?.avatar_path ?? null
    let neu: string | null = null
    try {
      neu = await profilBildHochladen(user.id, file)
      await updateProfile({ avatar_path: neu })
      if (alt) void profilBildEntfernen(alt)
      toast(t('einstellungen.bild_gespeichert'), 'ok')
    } catch (err) {
      if (neu) void profilBildEntfernen(neu)
      toast(err instanceof Error ? err.message : String(err), 'error')
    } finally {
      setBusyBild(false)
    }
  }

  async function bildWeg() {
    const alt = profile?.avatar_path
    if (!alt) return
    setBusyBild(true)
    try {
      await updateProfile({ avatar_path: null })
      void profilBildEntfernen(alt)
      toast(t('einstellungen.bild_entfernt'), 'ok')
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error')
    } finally {
      setBusyBild(false)
    }
  }
  const [busyPass, setBusyPass] = useState(false)
  const [push, setPush] = useState<PushState>('default')
  const [prefs, setPrefsState] = useState<NotificationPrefs | null>(null)
  const [prefsError, setPrefsError] = useState<string | null>(null)
  const [prefsLoading, setPrefsLoading] = useState(true)

  // Erst wenn der Merker in der Sitzung wirklich gefallen ist, geht es weiter (sonst schickt das Gate zurueck).
  useEffect(() => {
    if (zwangErledigt && !zwang) nav('/app', { replace: true })
  }, [zwangErledigt, zwang, nav])

  useEffect(() => {
    setName(profile?.display_name ?? '')
  }, [profile?.display_name])

  useEffect(() => {
    // Schlaegt die Abfrage fehl, stuende hier sonst stillschweigend
    // "Noch nicht erlaubt.", obwohl gar nichts geprueft werden konnte.
    pushState()
      .then(setPush)
      .catch((err) => toast(err instanceof Error ? err.message : String(err), 'error'))
  }, [toast])

  const loadPrefs = useCallback(() => {
    if (!user) return
    setPrefsLoading(true)
    setPrefsError(null)
    getPrefs(user.id)
      .then(setPrefsState)
      .catch((err) => setPrefsError(err instanceof Error ? err.message : String(err)))
      .finally(() => setPrefsLoading(false))
  }, [user])

  useEffect(() => {
    loadPrefs()
  }, [loadPrefs])

  /* Passwort aendern: nur das neue, zweimal (das aktuelle gibt es hier nicht
   * mehr, E110). Danach werden alle
   * anderen Geraete abgemeldet; klappt das nicht, sagt der Hinweis das,
   * statt es zu behaupten (rot und laenger sichtbar). */
  async function passwortSpeichern(e: FormEvent) {
    e.preventDefault()
    setPassFehler(null)
    const pf = passwortPruefen(password, [profile?.display_name ?? '', anzeigeName, anzeigeName.split('@')[0]].filter(Boolean))
    if (pf) {
      setPassFehler(passwortFehlerSatz(pf))
      return
    }
    if (password !== passwordNochmal) {
      setPassFehler(t('konto.passwoerter_ungleich'))
      return
    }
    setBusyPass(true)
    try {
      const r = await passwortAendern(password)
      // Der Merker "Startpasswort" faellt in passwortAendern im selben Aufruf.
      if (zwang) setZwangErledigt(true)
      setPassword('')
      setPasswordNochmal('')
      setVerbergen((n) => n + 1)
      if (r.andereAbgemeldet) toast(t('einstellungen.passwort_geaendert'), 'ok')
      else toast(t('einstellungen.passwort_geaendert_andere_offen'), 'error')
    } catch (err) {
      setPassFehler(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyPass(false)
    }
  }

  async function savePrefs(patch: Partial<NotificationPrefs>) {
    if (!user || !prefs) return
    const before = prefs
    setPrefsState({ ...prefs, ...patch })
    try {
      await setPrefs(user.id, patch)
    } catch (err) {
      setPrefsState(before)
      toast(err instanceof Error ? err.message : String(err), 'error')
    }
  }

  return (
    <div className="min-h-screen bg-paper">
      <AppHeader title={t('einstellungen.titel')} back="/app" />
      <Page>
        {zwang ? (
          <div role="alert" className="mb-6 rounded-2xl border-2 p-4" style={{ borderColor: 'var(--warn)' }}>
            <p className="t-name-lg">{t('einstellungen.zwang_titel')}</p>
            <p className="t-sub mt-1">{t('einstellungen.zwang_text')}</p>
          </div>
        ) : null}
        {/* Profil */}
        <Abschnitt>{t('einstellungen.profil')}</Abschnitt>
        <Card className="mb-8 p-4">
          <div className="mb-5 flex items-center gap-3">
            <label className="relative shrink-0 cursor-pointer rounded-full focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent">
              <Avatar name={displayNameOf(profile, anzeigeName || '?')} src={profilBild} size={64} />
              <span className="absolute -bottom-0.5 -end-0.5 grid h-6 w-6 place-items-center rounded-full border-2 border-surface bg-accent text-accent-ink">
                <Camera size={13} aria-hidden="true" />
              </span>
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                aria-label={t('einstellungen.bild_waehlen')}
                disabled={busyBild}
                onChange={(e) => {
                  void bildSetzen(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </label>
            <div className="min-w-0 flex-1">
              <p className="t-name-lg truncate">
                {displayNameOf(profile, t('einstellungen.ohne_namen'))}
              </p>
              {/* Die Adresse selbst bleibt von links nach rechts, auch im
                  arabischen Satz. */}
              <p className="t-sub truncate" dir="ltr">
                {intern ? `${t('einstellungen.benutzername')}: ${anzeigeName}` : anzeigeName}
              </p>
              <p className="t-sub mt-0.5">{busyBild ? t('einstellungen.bild_laedt') : t('einstellungen.bild_hinweis')}</p>
            </div>
            {profile?.avatar_path ? (
              <Button size="sm" variant="ghost" aria-label={t('einstellungen.bild_entfernen')} disabled={busyBild} onClick={() => void bildWeg()}>
                <Trash2 size={16} />
              </Button>
            ) : null}
          </div>

          <Field
            label={t('einstellungen.anzeigename')}
            hint={t('einstellungen.anzeigename_hinweis')}
          >
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('einstellungen.name_platzhalter')}
              />
              <Button
                size="lg"
                className="w-full justify-center sm:w-auto"
                loading={busyName}
                disabled={name.trim() === (profile?.display_name ?? '')}
                onClick={async () => {
                  setBusyName(true)
                  try {
                    await updateProfile({ display_name: name.trim() || null })
                    toast(t('einstellungen.name_gespeichert'), 'ok')
                  } catch (err) {
                    toast(err instanceof Error ? err.message : String(err), 'error')
                  } finally {
                    setBusyName(false)
                  }
                }}
              >
                {t('aktion.speichern')}
              </Button>
            </div>
          </Field>

        </Card>

        {/* Sicherheit */}
        <Abschnitt>{t('einstellungen.passwort')}</Abschnitt>
        <Card className="mb-8 p-4">
          <form onSubmit={passwortSpeichern} className="space-y-4">
            {/* Fuer Passwort-Manager: zu welchem Konto das Passwort gehoert. */}
            <input
              type="text"
              name="username"
              autoComplete="username"
              value={anzeigeName}
              readOnly
              hidden
            />
            <Field
              label={t('einstellungen.neues_passwort')}
              hint={t('einstellungen.passwort_hinweis')}
            >
              <PasswordInput
                value={password}
                autoComplete="new-password"
                required
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t('einstellungen.neues_passwort')}
                verbergen={verbergen}
                anzeigbar={false}
              />
            </Field>
            <Field label={t('einstellungen.passwort_wiederholen')}>
              <PasswordInput
                value={passwordNochmal}
                autoComplete="new-password"
                required
                onChange={(e) => setPasswordNochmal(e.target.value)}
                verbergen={verbergen}
                anzeigbar={false}
              />
            </Field>
            {passFehler ? <ErrorBox error={passFehler} /> : null}
            <Button
              type="submit"
              size="lg"
              className="w-full justify-center sm:w-auto"
              loading={busyPass}
            >
              {t('einstellungen.aendern')}
            </Button>
          </form>
          <p className="mt-4 flex items-start gap-2 text-sm text-muted">
            <ShieldCheck size={16} className="mt-0.5 shrink-0" />
            {t('einstellungen.passwort_nie_sichtbar')} {t('einstellungen.sicherheit_hinweis')}
          </p>
        </Card>

        {/* Geraete: wo ist dieses Konto angemeldet (0063) */}
        <Abschnitt>{t('geraete.titel')}</Abschnitt>
        <Card className="mb-8 p-4">
          <Geraete />
        </Card>

        {/* Benachrichtigungen */}
        <Abschnitt>{t('einstellungen.benachrichtigungen')}</Abschnitt>
        <Card className="mb-8 p-4">
          <div className="mb-4">
            <p className="t-name">{t('einstellungen.dieses_geraet')}</p>
            <p className="t-sub mt-1">{t(PUSH_KEY[push])}</p>
            <div className="mt-3">
              {push === 'granted-on' ? (
                <Button
                  variant="outline"
                  size="lg"
                  className="w-full justify-center sm:w-auto"
                  onClick={async () => {
                    try {
                      setPush(await disablePush())
                      toast(t('einstellungen.push_aus'), 'ok')
                    } catch (err) {
                      toast(err instanceof Error ? err.message : String(err), 'error')
                    }
                  }}
                >
                  <BellOff size={18} /> {t('einstellungen.ausschalten')}
                </Button>
              ) : (
                <Button
                  size="lg"
                  className="w-full justify-center sm:w-auto"
                  disabled={push === 'unsupported' || push === 'no-key' || push === 'denied'}
                  onClick={async () => {
                    try {
                      setPush(await enablePush())
                      toast(t('einstellungen.push_an'), 'ok')
                    } catch (err) {
                      toast(err instanceof Error ? err.message : String(err), 'error')
                    }
                  }}
                >
                  <Bell size={18} /> {t('einstellungen.einschalten')}
                </Button>
              )}
            </div>
          </div>

          {/* Laedt, Fehler, Daten. Ein leerer Block waere hier nicht zu deuten. */}
          <div className="border-t border-line pt-1">
            {prefsLoading ? (
              <Loading label={t('einstellungen.laedt')} />
            ) : prefsError ? (
              <div className="py-3">
                <ErrorBox error={prefsError} onRetry={loadPrefs} />
              </div>
            ) : prefs ? (
              <>
                <Switch
                  checked={prefs.items}
                  onChange={(v) => void savePrefs({ items: v })}
                  label={t('einstellungen.kisten')}
                  hint={t('einstellungen.kisten_hinweis')}
                />
              </>
            ) : null}
          </div>
        </Card>

        {/* Darstellung */}
        <Abschnitt>{t('einstellungen.darstellung')}</Abschnitt>
        <Card data-tour="profil-aussehen" className="mb-8 p-4">
          {/* Acht Designs (E76) in einem gleichmaessigen Raster, je mit
              kleiner Farbprobe: Grund, Karte, Schrift, Hauptknopf. */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {ALLE_DESIGNS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                aria-pressed={mode === m}
                className={`flex min-h-14 min-w-0 flex-col items-center justify-center gap-1.5 rounded-xl border-2 px-2 py-2.5 text-base font-bold leading-tight transition ${
                  mode === m ? 'border-ink bg-ink text-paper' : 'border-line hover:bg-raised'
                }`}
              >
                <span className="flex gap-1" aria-hidden="true">
                  {DESIGN_PROBE[m].map((farbe, i) => (
                    <span key={i} className="h-3.5 w-3.5 rounded-full border border-black/20" style={{ background: farbe }} />
                  ))}
                </span>
                <span className="max-w-full truncate">{t(MODE_KEY[m])}</span>
              </button>
            ))}
          </div>

          {/* Bewegung. Reine Optik, kostet aber Akku, darum abschaltbar. */}
          <div className="mt-5 border-t-2 border-line pt-4">
            <p className="t-name">{t('einstellungen.bewegung')}</p>
            <p className="t-sub mt-1">{t(`${BEWEGUNG_KEY[stufe]}_hinweis`)}</p>
            <div data-tour="profil-bewegung" className="mt-3 flex gap-2">
              {STUFEN.map((s) => {
                const Symbol = STUFE_SYMBOL[s]
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStufe(s)}
                    aria-pressed={stufe === s}
                    className={`flex min-w-0 flex-1 flex-col items-center gap-1.5 rounded-xl border-2 px-2 py-3 text-base font-bold transition ${
                      stufe === s ? 'border-ink bg-ink text-paper' : 'border-line hover:bg-raised'
                    }`}
                  >
                    <Symbol size={20} />
                    {t(BEWEGUNG_KEY[s])}
                  </button>
                )
              })}
            </div>
          </div>
        </Card>

        {/* App */}
        <Abschnitt>{t('einstellungen.app')}</Abschnitt>
        <div className="mb-8">
          <InstallCard />
        </div>

        {admin ? (
          <Link to="/app/admin" className="mb-4 block">
            <Button data-tour="profil-admin" variant="outline" size="lg" className="w-full justify-center sm:w-auto">
              <ShieldCheck size={18} /> {t('admin.titel')}
            </Button>
          </Link>
        ) : null}

        <Button data-tour="profil-abmelden"
          variant="outline"
          size="lg"
          className="w-full justify-center sm:w-auto"
          onClick={async () => {
            await signOut()
            nav('/')
          }}
        >
          {/* Der Pfeil zeigt aus der Tuer heraus, also dreht er im
              Arabischen mit. Gleich gehandhabt wie in Team.tsx. */}
          <LogOut size={18} className="spiegeln" /> {t('einstellungen.abmelden')}
        </Button>

        <p className="mt-8 text-center text-sm text-muted">{t('einstellungen.fusszeile')}</p>
        {/* Luft fuer die untere Navigationsleiste */}
        <div className="h-10" />
      </Page>
    </div>
  )
}
