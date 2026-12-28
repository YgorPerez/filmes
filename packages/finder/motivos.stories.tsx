import { line, noPlayback } from './story-title-list'
import { PREVIEW } from './preview-words'
import { ReasonImages } from './reason-images'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { useStorySimilar } from './story-similar'
import {
  account,
  ANA,
  FILM,
  FILM_PAGE,
  listen,
  REASONS_AGAINST,
  REASONS_FOR,
  titleClient,
  writtenReader,
} from './story-titles'
import { REASONS, reasonSections, type ReasonLine } from './title-reasons'
import { TitleSections } from './title-sections'
import { pageRoom, pageWidth } from './viewport'
import { useViewport } from './viewport-root'

// Her reasons on a title page (#3825) on the phone and the TV: three of a
// side in sight and the rest under a button, and a title only over a side
// that has a reason. The whole page is Screens/Filme.

export default {
  title: 'Screens/Motivos',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const LONG: ReasonLine = {
  text: 'Você deu nota a 12 filmes da série As Extraordinárias Viagens do Capitão Anselmo pelos Mares do Sul e pelas Ilhas que Nenhum Mapa Mostra: média 9,1, 1,6 acima da sua média, e o último deles foi o que você mais recomendou aos seus amigos.',
  source: 'Wikidata',
}

const MORE: readonly ReasonLine[] = [
  {
    text: '23 pessoas de gosto parecido deram 8,6 em média a este título.',
    source: 'MovieLens',
    picture: { kind: 'people' },
  },
  {
    text: 'Você deu 8 a Vila dos Ventos (2019), também com Ana Serra.',
    source: 'Wikidata',
    // TMDB has no photo of her: the title she rated stands in.
    picture: {
      kind: 'person',
      person: 'Q9000015',
      titles: [{ id: 'tt9000606', title: 'Vila dos Ventos (2019)' }],
    },
  },
]

const side = (lines: readonly ReasonLine[], against: boolean) =>
  lines.map((line) => ({ ...line, against }))

const clientWith = (
  lines: readonly (ReasonLine & { against: boolean })[],
  predicted = true,
) => {
  const { breakdown, ...you } = FILM_PAGE.you!
  return titleClient({
    ...FILM_PAGE,
    you: {
      ...you,
      ...(predicted && breakdown && { breakdown }),
      reasons: reasonSections(lines, false),
    },
  })
}

const CLIENTS = {
  three: clientWith(side(REASONS_FOR, false)),
  more: clientWith([
    ...side([...REASONS_FOR, ...MORE], false),
    ...side(REASONS_AGAINST, true),
  ]),
  against: clientWith(side(REASONS_AGAINST, true)),
  none: clientWith([], false),
  icons: clientWith(side([...REASONS_FOR.slice(0, 2), MORE[0]!], false)),
  long: clientWith(side([LONG, ...REASONS_FOR.slice(0, 1)], false)),
}

const press = () => undefined

function Motivos({
  television,
  shows,
}: {
  television: boolean
  shows: keyof typeof CLIENTS
}) {
  const { width } = useViewport()
  const similarList = useStorySimilar({ television })
  return (
    <ScreenFrame television={television} tab="today" scrolls={false}>
      <TitleSections
        title={FILM.title}
        attendees={[ANA.person]}
        rare={() => []}
        account={account}
        name={ANA.name}
        listen={listen}
        reader={writtenReader(television ? undefined : press)}
        person={ANA.person}
        film={FILM.id}
        client={CLIENTS[shows]}
        television={television}
        open={press}
        openName={press}
        explore={press}
        askSimilar={press}
        similarList={similarList}
        room={pageRoom(pageWidth(width, television), television, 'film')}
      >
        {({ draw, list }) => draw(television && list(noPlayback))}
      </TitleSections>
    </ScreenFrame>
  )
}

type Play = {
  canvas: {
    findByText: (text: string) => Promise<HTMLElement>
    findByRole: (
      role: string,
      options: { name: string | RegExp },
    ) => Promise<HTMLElement>
    queryByText: (text: string) => HTMLElement | null
  }
  userEvent: { click: (element: Element) => Promise<void> }
}

const absent = (canvas: Pick<Play['canvas'], 'queryByText'>, words: string) => {
  if (canvas.queryByText(words)) throw new Error('Shows ' + words)
}

const WILL = REASONS.for.title
const MAY_NOT = REASONS.against.title
/** What every page has, with or without a reason. */
const FICHA = 'Ficha técnica'

const threeShown = async ({ canvas }: Play) => {
  const title = await canvas.findByText(WILL)
  for (const { text } of REASONS_FOR) await canvas.findByText(text)
  absent(canvas, MAY_NOT)
  absent(canvas, REASONS.more(1))
  title.scrollIntoView({ block: 'start' })
}

const opensTheRest = async ({ canvas, userEvent }: Play) => {
  const more = await canvas.findByRole('button', { name: REASONS.more(2) })
  absent(canvas, MORE[1]!.text)
  await userEvent.click(more)
  await canvas.findByText(MORE[1]!.text)
  await canvas.findByText(MAY_NOT)
  const title = await canvas.findByText(WILL)
  title.scrollIntoView({ block: 'start' })
}

/** What `found` answers once it answers something: the sheet is outside the
 * canvas. */
async function shown<T>(found: () => T) {
  for (let tries = 0; tries < 100; tries++) {
    const value = found()
    if (value) return value as NonNullable<T>
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error('It never showed')
}

const dialogWith = (words: string) =>
  [...document.querySelectorAll('[role=dialog]')].find((dialog) =>
    dialog.textContent.includes(words),
  )

const heightOf = (card: HTMLElement) => card.getBoundingClientRect().height

/** The card of a long sentence is as tall as the others, and opens it whole
 * with what it joins; Fechar gives the page back. */
const opensWhole = async ({ canvas, userEvent }: Play) => {
  const [long, joined] = await Promise.all([
    canvas.findByRole('button', { name: /^Você deu nota a 12 filmes/ }),
    canvas.findByRole('button', { name: /Ver de onde vem$/ }),
  ])
  if (heightOf(long) !== heightOf(joined)) throw new Error('Cards differ')
  long.scrollIntoView({ block: 'center' })
  await userEvent.click(long)
  const sheet = await shown(() => dialogWith(REASONS.whole))
  if (!sheet.textContent.includes(LONG.text)) throw new Error('Still cut')
  const close = [...sheet.querySelectorAll('[role=button]')].find(
    (button) => button.textContent === PREVIEW.close,
  )
  await userEvent.click(close!)
  await shown(() => !dialogWith(REASONS.whole))
  await userEvent.click(joined)
  await shown(() => dialogWith('Você deu 10 a Cais'))
}

const onlyAgainst = async ({ canvas }: Play) => {
  const title = await canvas.findByText(MAY_NOT)
  await canvas.findByText(REASONS_AGAINST[0]!.text)
  absent(canvas, WILL)
  title.scrollIntoView({ block: 'start' })
}

const noSection = async ({ canvas }: Play) => {
  await canvas.findByText(FICHA)
  absent(canvas, WILL)
  absent(canvas, MAY_NOT)
}

export const PhoneThree = {
  ...phone,
  render: () => <Motivos television={false} shows="three" />,
  play: threeShown,
}

export const PhoneMoreThanThree = {
  ...phone,
  render: () => <Motivos television={false} shows="more" />,
  play: opensTheRest,
}

export const PhoneOnlyAgainst = {
  ...phone,
  render: () => <Motivos television={false} shows="against" />,
  play: onlyAgainst,
}

export const PhoneNoReasons = {
  ...phone,
  render: () => <Motivos television={false} shows="none" />,
  play: noSection,
}

/** TMDB is out: each card has the icon of what it comes from. */
const iconsAlone = (television: boolean) => (
  <ReasonImages value={() => 'data:,'}>
    <Motivos television={television} shows="icons" />
  </ReasonImages>
)

const noImage = async ({ canvas }: Play) => {
  const title = await canvas.findByText(WILL)
  await canvas.findByRole('button', { name: /^23 pessoas/ })
  await shown(() => !document.querySelector('img[src^="data:,"]'))
  title.scrollIntoView({ block: 'start' })
}

export const PhoneNoImages = {
  ...phone,
  render: () => iconsAlone(false),
  play: noImage,
}

const fromList =
  (check: (play: Play) => Promise<void>) => async (play: Play) => {
    await play.canvas.findByText('Parecidos')
    if (check === noSection) {
      absent(play.canvas, 'Por que')
      await play.userEvent.click(line('Sobre'))
    } else {
      await play.userEvent.click(line('Por que'))
    }
    await check(play)
  }

export const TVNoImages = {
  ...tv,
  render: () => iconsAlone(true),
  play: fromList(noImage),
}

export const PhoneOpened = {
  ...phone,
  render: () => <Motivos television={false} shows="long" />,
  play: opensWhole,
}

export const TVOpened = {
  ...tv,
  render: () => <Motivos television shows="long" />,
  play: fromList(opensWhole),
}

export const TVThree = {
  ...tv,
  render: () => <Motivos television shows="three" />,
  play: fromList(threeShown),
}

export const TVMoreThanThree = {
  ...tv,
  render: () => <Motivos television shows="more" />,
  play: fromList(opensTheRest),
}

export const TVOnlyAgainst = {
  ...tv,
  render: () => <Motivos television shows="against" />,
  play: fromList(onlyAgainst),
}

export const TVNoReasons = {
  ...tv,
  render: () => <Motivos television shows="none" />,
  play: fromList(noSection),
}
