import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronRight, Coffee, Package, Plus, ScanLine, Settings2, Warehouse } from 'lucide-react'
import { AppHeader, Page } from '../components/AppShell'
import { InstallCard } from '../components/InstallCard'
import { LagerStatus } from '../components/LagerStatus'
import { StartSuche } from '../components/StartSuche'
import { Button, Empty, ErrorBox, Field, Input, Modal, SectionTitle, Skelett, useToast } from '../components/ui'
import { blProjektAnlegen, istAdmin, listBlProjekte, listProjects } from '../lib/api'
import { ARTEN, aufgabenAusLagern, nachBundesland, type Aufgabe } from '../lib/aufgaben'
import { useAuth } from '../lib/auth'
import { useSprache } from '../lib/i18n'
import { useAsync } from '../lib/util'

/** Kleiner Schnellzugriff neben der Suche, nur am Computer. */
const SCHNELL =
  'knopf inline-flex min-h-10 items-center gap-2 rounded-knopf bg-feld px-4 text-[0.9375rem] font-semibold text-ink hover:brightness-[0.96]'

/* Startseite (E113): oben "Im Lager" (eintragen und gehen) und die Suche,
 * darunter die Aufgaben der Person, nach Bundesland. Heute sind Aufgaben
 * Lager; weitere Arten kommen ueber lib/aufgaben.ts dazu und stehen dann
 * hier von selbst. Wer nur ein Bundesland hat, sieht keine Bundesland-Wahl,
 * nur dessen Aufgaben. Wer gar nichts zugeteilt hat, liest "Gerade ist keine
 * Arbeit offen". */
export default function Dashboard() {
  const { profile } = useAuth()
  const { t } = useSprache()
  const nav = useNavigate()
  const toast = useToast()
  const bl = useAsync(listBlProjekte, [])
  const lager = useAsync(listProjects, [])
  const admin = useAsync(istAdmin, [])
  const darfAnlegen = admin.data === true

  const [neuOffen, setNeuOffen] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  /** Der Dialog startet immer leer und ohne alten Fehler. */
  function neuOeffnen(v: boolean) {
    setFormError(null)
    if (v) setName('')
    setNeuOffen(v)
  }

  async function anlegen(e: FormEvent) {
    e.preventDefault()
    setFormError(null)
    setBusy(true)
    try {
      const b = await blProjektAnlegen(name.trim())
      toast(t('struktur.bl_angelegt'), 'ok')
      setNeuOffen(false)
      nav(`/app/bl/${b.id}`)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const laden = bl.loading || lager.loading
  const fehler = bl.error ?? lager.error
  const projekte = lager.data ?? []
  const aufgaben = aufgabenAusLagern(projekte)
  /* Admins sehen auch leere Bundeslaender (zum Einrichten), alle anderen nur
   * die, in denen sie etwas zu tun haben. */
  const gruppen = nachBundesland(bl.data ?? [], aufgaben).filter((g) => darfAnlegen || g.aufgaben.length > 0)
  const einzige = gruppen.length === 1

  return (
    <div className="min-h-screen bg-paper">
      {/* Nur ein Logo: das in der Kopfzeile (fuehrt zum Start). */}
      <AppHeader title={null} />

      <Page>
        <p className="t-sub mb-2 px-1">
          {profile?.display_name ? t('umzuege.hallo_name', { name: profile.display_name }) : t('umzuege.hallo')}
        </p>
        {!laden && !fehler && projekte.length > 0 ? <LagerStatus projekte={projekte.map((p) => p.project)} /> : null}

        <StartSuche
          projekte={laden || fehler ? null : projekte.map((p) => p.project)}
          knoepfe={
            <div className="mb-4 hidden items-center gap-2 lg:flex">
              <Link data-tour="start-scannen" to="/app/scan" className={SCHNELL}>
                <ScanLine size={18} /> {t('nav.scannen')}
              </Link>
              <Link
                to={projekte.length === 1 ? `/app/p/${projekte[0].project.id}/bestand` : '/app/bestand'}
                className={SCHNELL}
              >
                <Package size={18} /> {t('lager.nav_bestand')}
              </Link>
            </div>
          }
        >
          {laden ? (
            <Skelett anzahl={3} />
          ) : fehler ? (
            <ErrorBox
              error={fehler}
              onRetry={() => {
                bl.reload()
                lager.reload()
              }}
            />
          ) : aufgaben.length === 0 && !darfAnlegen ? (
            <Empty icon={<Coffee size={30} />} title={t('aufgaben.keine_arbeit')} hint={t('aufgaben.keine_arbeit_hinweis')} />
          ) : gruppen.length === 0 ? (
            <Empty icon={<Warehouse size={30} />} title={t('struktur.bl_leer')} />
          ) : (
            <div className="space-y-6">
              {gruppen.map((g) => (
                <section key={g.bl.id} aria-label={g.bl.name}>
                  <SectionTitle
                    action={
                      darfAnlegen ? (
                        <Link
                          to={`/app/bl/${g.bl.id}`}
                          className="t-sub inline-flex min-h-11 items-center gap-1 font-semibold text-accent-text"
                        >
                          <Settings2 size={15} /> {t('lager.start_verwalten')}
                        </Link>
                      ) : null
                    }
                  >
                    {einzige && !darfAnlegen ? t('aufgaben.deine') : g.bl.name}
                  </SectionTitle>
                  {g.aufgaben.length === 0 ? (
                    <p className="t-sub px-1">{t('struktur.lager_leer')}</p>
                  ) : (
                    <ul className="grid gap-2.5 sm:grid-cols-2">
                      {g.aufgaben.map((a) => (
                        <li key={`${a.art}:${a.id}`}>
                          <AufgabeKarte a={a} />
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              ))}
            </div>
          )}
        </StartSuche>

        <div className="mt-6">
          <InstallCard compact />
        </div>

        {darfAnlegen ? (
          <div className="mt-5">
            <Button data-tour="umzuege-neu" variant="outline" onClick={() => neuOeffnen(true)}>
              <Plus size={18} /> {t('struktur.bl_neu')}
            </Button>
          </div>
        ) : null}
        {admin.error ? (
          <p className="t-sub mt-3 text-danger">{t('lager.admin_pruefen_fehler', { grund: admin.error })}</p>
        ) : null}

        <div className="h-6" />
      </Page>

      <Modal
        open={neuOffen}
        onClose={() => neuOeffnen(false)}
        title={t('struktur.bl_neu')}
        footer={
          <>
            <Button variant="ghost" onClick={() => neuOeffnen(false)}>
              {t('aktion.abbrechen')}
            </Button>
            <Button form="neues-bl" type="submit" loading={busy}>
              {t('aktion.anlegen')}
            </Button>
          </>
        }
      >
        <form id="neues-bl" onSubmit={anlegen} className="space-y-4">
          <Field label={t('begriff.name')} required>
            <Input
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('struktur.bl_name_platzhalter')}
            />
          </Field>
          {formError ? <ErrorBox error={formError} /> : null}
        </form>
      </Modal>
    </div>
  )
}

/** Eine Aufgabe als Karte: Symbol in getoenter Kachel, Name, was man darf. */
export function AufgabeKarte({ a, ziel }: { a: Aufgabe; ziel?: string }) {
  const { t } = useSprache()
  const Icon = ARTEN[a.art].icon
  return (
    <Link
      data-tour="umzuege-karte"
      to={ziel ?? a.ziel}
      className="aufgabe flex min-h-[4.25rem] items-center gap-3 rounded-karte border border-line bg-surface p-2.5 pe-3 shadow-karte transition hover:border-ink/25 active:scale-[0.99]"
    >
      <span className="kachel grid h-12 w-12 shrink-0 place-items-center rounded-kachel bg-tint text-accent-text">
        <Icon size={22} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="t-name block break-words">{a.name}</span>
        <span className="t-sub block truncate">
          {t(ARTEN[a.art].titel)}
          {a.rolle === 'viewer' ? ` · ${t('aufgaben.nur_ansehen')}` : ''}
          {a.notiz ? ` · ${a.notiz}` : ''}
        </span>
      </span>
      <ChevronRight size={20} className="spiegeln shrink-0 text-muted" aria-hidden="true" />
    </Link>
  )
}
