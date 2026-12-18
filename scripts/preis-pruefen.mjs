// Prueft die Preis-Eingabe (src/lib/preis.ts): Euro-Text zu Cent, ohne Rundungs- und Komma-Fehler.
import { centAusText, preisFeld, euroText } from '../src/lib/preis.ts'

let bad = 0
const wahr = (name, ok) => {
  if (!ok) { bad++; console.log('ABWEICHUNG', name) }
}
const gleich = (e, w) => (Number.isNaN(w) ? Number.isNaN(e) : e === w)

const faelle = [
  ['1,50', 150], ['1.50', 150], ['2', 200], ['0,5', 50], ['1.234,50 €', 123450],
  ['', null], ['  ', null], ['abc', NaN], ['-1', NaN], ['1,2,3', NaN],
  ['0', 0], ['1.234', 123400], ['999999,99', 99999999],
]
for (const [eingabe, soll] of faelle) wahr(`centAusText(${JSON.stringify(eingabe)}) = ${soll}`, gleich(centAusText(eingabe), soll))
wahr('preisFeld(150)', preisFeld(150) === '1,50')
wahr('preisFeld(null) leer', preisFeld(null) === '')
wahr('euroText(123450)', euroText(123450) === '1.234,50')
// Hin und zurueck: was angezeigt wird, ergibt beim Eintippen denselben Preis.
for (const c of [0, 5, 99, 100, 123450]) wahr(`Hin und zurueck ${c}`, centAusText(preisFeld(c)) === c)

console.log(bad ? `preis: ${bad} Abweichungen` : `preis: ok (${faelle.length + 7} Faelle)`)
process.exit(bad ? 1 : 0)
