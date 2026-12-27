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

const MORE: readonly ReasonLine[] = [
  {
    text: '23 pessoas de gosto parecido deram 8,6 em média a este título.',
    source: 'MovieLens',
  },
  {
    text: 'Você deu 8 a Vila dos Ventos (2019), também com Ana Serra.',
    source: 'Wikidata',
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
        {({ draw }) => draw(null)}
      </TitleSections>
    </ScreenFrame>
  )
}

type Play = {
  canvas: {
    findByText: (text: string) => Promise<HTMLElement>
    findByRole: (
      role: string,
      options: { name: string },
    ) => Promise<HTMLElement>
    queryByText: (text: string) => HTMLElement | null
  }
  userEvent: { click: (element: Element) => Promise<void> }
}

const absent = (canvas: Play['canvas'], words: string) => {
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

export const TVThree = {
  ...tv,
  render: () => <Motivos television shows="three" />,
  play: threeShown,
}

export const TVMoreThanThree = {
  ...tv,
  render: () => <Motivos television shows="more" />,
  play: opensTheRest,
}

export const TVOnlyAgainst = {
  ...tv,
  render: () => <Motivos television shows="against" />,
  play: onlyAgainst,
}

export const TVNoReasons = {
  ...tv,
  render: () => <Motivos television shows="none" />,
  play: noSection,
}
