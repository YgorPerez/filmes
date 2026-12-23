// Every story is read after it runs: no screen says a Pessoa's Nota out of
// 10 (map #2937, D18; #2967). A Nota is in stars on every client; the
// engine still writes "deu 9 de 10 a X", so a screen that draws one of its
// lines without `EvidenceText` shows up here. The IMDb's note stays out of 10.

const TEN_SCALE = [
  // "deu 9 de 10 a Cais", "sua nota 8 de 10", "Nota prevista: 8,3 de 10".
  /\b(?:deu|deram|notas?|previst[ao])\b[^.;·]{0,40}?\bde 10\b/giu,
  // "Nota de 1 a 10".
  /\b1 a 10\b/gu,
  // "Nota 8", "sua nota 8,3": a number with no stars and no IMDb after it.
  /\bnota (?:prevista )?(?:10|[1-9])(?:,\d)?(?![\d,+]| de 5 estrelas| estrelas?| ou mais|[^.;]{0,12}IMDb)/giu,
]

/** What a person reads in `root` and what a screen reader hears of it, a
 * block a line. */
function wordsOf(root: HTMLElement) {
  const names = [
    ...root.querySelectorAll('[aria-label], [alt], [placeholder]'),
  ].flatMap((element) =>
    ['aria-label', 'alt', 'placeholder'].map((name) =>
      element.getAttribute(name),
    ),
  )
  return [root.innerText, ...names].filter((text) => text !== null)
}

/** The Notas out of 10 that `root` says. */
export const notasOutOfTen = (root: HTMLElement = document.body) =>
  wordsOf(root).flatMap((text) =>
    TEN_SCALE.flatMap((scale) => text.match(scale) ?? []),
  )
