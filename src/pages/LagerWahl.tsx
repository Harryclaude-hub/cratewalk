import { Navigate } from 'react-router-dom'
import { Coffee } from 'lucide-react'
import { AppHeader, Page } from '../components/AppShell'
import { Empty, ErrorBox, Skelett } from '../components/ui'
import { listProjects } from '../lib/api'
import { aufgabenAusLagern } from '../lib/aufgaben'
import { useSprache } from '../lib/i18n'
import { useAsync } from '../lib/util'
import { AufgabeKarte } from './Dashboard'

/* Bestand und Verlauf ohne gemerktes Lager: nur ein Lager geht gleich auf,
 * bei mehreren waehlt man. Frueher landete der Tipp auf der Startseite. */
export default function LagerWahl({ ziel }: { ziel: 'bestand' | 'verlauf' }) {
  const { t } = useSprache()
  const lager = useAsync(listProjects, [])
  const aufgaben = aufgabenAusLagern(lager.data ?? [])
  const titel = t(ziel === 'bestand' ? 'lager.nav_bestand' : 'struktur.verlauf')

  if (lager.data && aufgaben.length === 1) return <Navigate to={`${aufgaben[0].ziel}/${ziel}`} replace />

  return (
    <div className="min-h-screen bg-paper">
      <AppHeader title={titel} subtitle={t('lager.start_welches_lager')} back="/app" />
      <Page>
        {lager.loading ? (
          <Skelett anzahl={3} />
        ) : lager.error ? (
          <ErrorBox error={lager.error} onRetry={lager.reload} />
        ) : aufgaben.length === 0 ? (
          <Empty icon={<Coffee size={30} />} title={t('aufgaben.keine_arbeit')} hint={t('aufgaben.keine_arbeit_hinweis')} />
        ) : (
          <ul className="grid gap-2.5 sm:grid-cols-2">
            {aufgaben.map((a) => (
              <li key={a.id}>
                <AufgabeKarte a={a} ziel={`${a.ziel}/${ziel}`} />
              </li>
            ))}
          </ul>
        )}
      </Page>
    </div>
  )
}
