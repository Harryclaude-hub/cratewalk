import { useMemo, useState, type FormEvent } from 'react'
import { Coins, Trash2 } from 'lucide-react'
import { AppHeader, Page } from '../components/AppShell'
import { Button, Card, Empty, ErrorBox, Field, IconButton, Input, SectionTitle, Segmented, Skelett, useToast } from '../components/ui'
import { useProject } from './ProjectLayout'
import { istAdmin, kasseEintragen, kasseLoeschen, listBestand, listEntnahmen, listKasse } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useT } from '../lib/i18n'
import { mengeText } from '../lib/lager'
import { centAusText, euroText } from '../lib/preis'
import { cx, fmtDateTime, useAsync } from '../lib/util'

/* Geld eines Lagers (E113): Was mitgenommen wurde und einen Preis hat, zaehlt
 * als verkauft oder als Spende (Wert, aber kein Geld). Was wirklich
 * eingenommen wurde, steht in der Kasse. Der Unterschied zeigt, ob es stimmt.
 * Gerechnet wird mit dem Preis zur Zeit der Entnahme, nicht mit dem heutigen. */

type Zeitraum = 'monat' | 'vormonat' | 'jahr' | 'alles'

function grenzen(z: Zeitraum): [Date, Date] {
  const j = new Date()
  const y = j.getFullYear()
  const m = j.getMonth()
  if (z === 'monat') return [new Date(y, m, 1), new Date(y, m + 1, 1)]
  if (z === 'vormonat') return [new Date(y, m - 1, 1), new Date(y, m, 1)]
  if (z === 'jahr') return [new Date(y, 0, 1), new Date(y + 1, 0, 1)]
  return [new Date(2000, 0, 1), new Date(y + 1, 0, 1)]
}

interface JeDing {
  id: string
  name: string
  einheit: string
  verkauft: number
  verkauftCent: number
  gespendet: number
  spendeCent: number
}

function Zeile({ wort, betrag, ton }: { wort: string; betrag: string; ton?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 px-4 py-3">
      <span className="min-w-0 text-[0.9375rem]">{wort}</span>
      <span className={cx('shrink-0 text-lg font-bold tabular-nums', ton)} dir="ltr">
        {betrag} €
      </span>
    </div>
  )
}

export default function Geld() {
  const t = useT()
  const toast = useToast()
  const { user } = useAuth()
  const { project, canEdit } = useProject()
  const [zeitraum, setZeitraum] = useState<Zeitraum>('monat')
  const [betrag, setBetrag] = useState('')
  const [notiz, setNotiz] = useState('')
  const [busy, setBusy] = useState(false)
  const [fehler, setFehler] = useState<string | null>(null)
  const admin = useAsync(istAdmin, [])

  const daten = useAsync(async () => {
    const [von, bis] = grenzen(zeitraum)
    const [ent, kasse, bestand] = await Promise.all([
      listEntnahmen(project.id, von, bis),
      listKasse(project.id, von, bis),
      listBestand(project.id),
    ])
    return { ent, kasse, bestand }
  }, [project.id, zeitraum])

  const r = useMemo(() => {
    if (!daten.data) return null
    const dinge = new Map(daten.data.bestand.map((b) => [b.id, b]))
    const je = new Map<string, JeDing>()
    let soll = 0
    let spende = 0
    let ohnePreis = 0
    for (const e of daten.data.ent) {
      if (e.preis_cent == null) {
        ohnePreis++
        continue
      }
      const cent = Math.round(e.menge * e.preis_cent)
      const b = dinge.get(e.bestand_id)
      const z = je.get(e.bestand_id) ?? { id: e.bestand_id, name: b?.name ?? t('geld.unbekannt'), einheit: b?.einheit ?? '', verkauft: 0, verkauftCent: 0, gespendet: 0, spendeCent: 0 }
      if (e.spende) {
        spende += cent
        z.gespendet += e.menge
        z.spendeCent += cent
      } else {
        soll += cent
        z.verkauft += e.menge
        z.verkauftCent += cent
      }
      je.set(e.bestand_id, z)
    }
    const ist = daten.data.kasse.reduce((s, k) => s + k.betrag_cent, 0)
    const zeilen = [...je.values()].sort((a, b) => b.verkauftCent + b.spendeCent - (a.verkauftCent + a.spendeCent))
    return { soll, spende, ist, diff: ist - soll, ohnePreis, zeilen }
  }, [daten.data, t])

  async function eintragen(e: FormEvent) {
    e.preventDefault()
    setFehler(null)
    const cent = centAusText(betrag)
    if (cent == null || Number.isNaN(cent) || cent <= 0) return setFehler(t('geld.betrag_ungueltig'))
    setBusy(true)
    try {
      await kasseEintragen(project.id, cent, notiz)
      toast(t('geld.eingetragen', { betrag: euroText(cent) }), 'ok')
      setBetrag('')
      setNotiz('')
      daten.reload()
    } catch (err) {
      setFehler(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  async function loeschen(id: string) {
    try {
      await kasseLoeschen(id)
      toast(t('geld.geloescht'), 'ok')
      daten.reload()
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error')
    }
  }

  return (
    <>
      <AppHeader title={t('geld.titel')} subtitle={project.name} back={`/app/p/${project.id}`} />
      <Page>
        <Segmented<Zeitraum>
          label={t('geld.zeitraum')}
          value={zeitraum}
          onChange={setZeitraum}
          className="mb-4"
          options={[
            { value: 'monat', label: t('geld.monat') },
            { value: 'vormonat', label: t('geld.vormonat') },
            { value: 'jahr', label: t('geld.jahr') },
            { value: 'alles', label: t('geld.alles') },
          ]}
        />

        {daten.error && !daten.data ? (
          <ErrorBox error={daten.error} onRetry={daten.reload} />
        ) : !r ? (
          <Skelett anzahl={3} />
        ) : (
          <>
            <Card className="divide-y divide-line overflow-hidden">
              <Zeile wort={t('geld.soll')} betrag={euroText(r.soll)} />
              <Zeile wort={t('geld.ist')} betrag={euroText(r.ist)} />
              <div className="flex items-baseline justify-between gap-3 px-4 py-3">
                <span className="min-w-0 font-semibold">{t('geld.diff')}</span>
                <span
                  className={cx('shrink-0 text-lg font-bold', r.diff === 0 ? 'text-ok' : r.diff < 0 ? 'text-danger' : 'text-warn')}
                  dir="auto"
                >
                  {r.diff === 0
                    ? t('geld.stimmt')
                    : r.diff < 0
                      ? t('geld.fehlt', { betrag: euroText(-r.diff) })
                      : t('geld.mehr', { betrag: euroText(r.diff) })}
                </span>
              </div>
              <Zeile wort={t('geld.spende_wert')} betrag={euroText(r.spende)} ton="text-muted" />
            </Card>
            {r.ohnePreis > 0 ? <p className="t-sub mt-2 px-1">{t('geld.ohne_preis', { n: r.ohnePreis })}</p> : null}

            <SectionTitle>{t('geld.kasse')}</SectionTitle>
            {canEdit ? (
              <Card className="mb-3 p-4">
                <form onSubmit={eintragen} className="grid gap-3 sm:grid-cols-[10rem_1fr_auto] sm:items-end">
                  <Field label={t('geld.betrag')}>
                    <Input inputMode="decimal" dir="ltr" value={betrag} onChange={(e) => setBetrag(e.target.value)} placeholder="0,00" />
                  </Field>
                  <Field label={t('geld.notiz')}>
                    <Input value={notiz} maxLength={200} onChange={(e) => setNotiz(e.target.value)} placeholder={t('geld.notiz_beispiel')} />
                  </Field>
                  <Button type="submit" loading={busy}>
                    {t('geld.eintragen')}
                  </Button>
                </form>
                {fehler ? (
                  <p role="alert" className="mt-2 text-sm font-semibold text-danger">
                    {fehler}
                  </p>
                ) : null}
              </Card>
            ) : null}
            {daten.data && daten.data.kasse.length === 0 ? (
              <p className="t-sub px-1">{t('geld.kasse_leer')}</p>
            ) : (
              <Card className="overflow-hidden">
                <ul className="divide-y divide-line">
                  {(daten.data?.kasse ?? []).map((k) => (
                    <li key={k.id} className="flex items-center gap-3 py-2.5 pe-2 ps-4">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{k.notiz || t('geld.kasse')}</span>
                        <span className="t-sub block">{fmtDateTime(k.zeit)}</span>
                      </span>
                      <span className="shrink-0 font-bold tabular-nums" dir="ltr">
                        {euroText(k.betrag_cent)} €
                      </span>
                      {k.user_id === user?.id || admin.data ? (
                        <IconButton label={t('geld.loeschen')} onClick={() => void loeschen(k.id)}>
                          <Trash2 size={17} />
                        </IconButton>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </Card>
            )}

            <SectionTitle>{t('geld.je_ding')}</SectionTitle>
            {r.zeilen.length === 0 ? (
              <Empty icon={<Coins size={30} />} title={t('geld.leer')} hint={t('geld.leer_hinweis')} />
            ) : (
              <Card className="overflow-hidden">
                <ul className="divide-y divide-line">
                  {r.zeilen.map((z) => (
                    <li key={z.id} className="flex items-center gap-3 px-4 py-2.5">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">{z.name}</span>
                        <span className="t-sub block">
                          {[
                            z.verkauft > 0 ? t('geld.zeile_verkauft', { menge: mengeText(z.verkauft), einheit: z.einheit }) : '',
                            z.gespendet > 0 ? t('geld.zeile_gespendet', { menge: mengeText(z.gespendet), einheit: z.einheit }) : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                      <span className="shrink-0 text-end tabular-nums" dir="ltr">
                        <span className="block font-bold">{euroText(z.verkauftCent)} €</span>
                        {z.spendeCent > 0 ? <span className="t-sub block">{euroText(z.spendeCent)} €</span> : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </>
        )}
        <div className="h-6" />
      </Page>
    </>
  )
}
