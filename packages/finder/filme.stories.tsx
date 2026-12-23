import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { DownloadAction } from './downloads'
import { BackLink } from './page-parts'
import { PlayLabel } from './play-action'
import { phoneDestination } from './send-to-phone'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import {
  account,
  ANA,
  downloads,
  FILM,
  FILM_PAGE,
  listen,
  noChoices,
  titleClient,
} from './story-titles'
import { SuppliedChoice } from './supplied-choice'
import type { RareActions } from './title-actions'
import { TitleHeader } from './title-header'
import { TitleSections } from './title-sections'
import { catalogLayout, pageWidth } from './viewport'
import { useViewport } from './viewport-root'
import { ViewingChoices } from './viewing-choices'

// The title page of a film on the phone and the TV (#2723, path
// `/filme/$id`), in the order of `title-screen.tsx`: the header with the
// IMDb's note and the previsto, Assistir, her marks and her stars (#2948),
// with the rare actions in the ⋯, then the tabs and the page's sections
// (title-sections.tsx) as the server built them. The phone plays under the
// header and reads the synopsis after her stars; the TV puts them all beside
// the poster and offers Baixar no celular.

export default {
  title: 'Screens/Filme',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined
const done = async () => undefined

const client = titleClient(FILM_PAGE)

/** Baixar no celular asks nothing before she presses it. */
const sendToPhone = phoneDestination(
  'casa-demo',
  ANA.person,
  (words, run) => (
    <Choice onPress={run}>
      <Text className={label}>{words}</Text>
    </Choice>
  ),
  async () => ({ name: ANA.name, phones: [], items: [] }),
)

/** What the ⋯ holds beside Nunca mais. */
const rareFor =
  (television: boolean): RareActions =>
  (menu) => [
    <DownloadAction
      key="baixar"
      client={downloads}
      mode="single"
      title={television ? 'Baixar nesta TV' : 'Baixar'}
      description={FILM.title + ' · ' + ANA.name}
      save={done}
    />,
    television ? (
      sendToPhone(FILM.id)
    ) : (
      <SuppliedChoice key="proprio" menu={menu} />
    ),
  ]

function Filme({ television }: { television: boolean }) {
  const { width } = useViewport()
  const { posterWidth } = catalogLayout(
    pageWidth(width, television),
    television,
  )
  return (
    <ScreenFrame television={television} tab="today" layout="film">
      <TitleSections
        title={FILM.title}
        group={false}
        rare={rareFor(television)}
        watched={done}
        account={account}
        name={ANA.name}
        listen={listen}
        person={ANA.person}
        film={FILM.id}
        client={client}
        television={television}
        open={press}
      >
        {(page, actions, tabs, more) => (
          <>
            {!television && (
              <View className="flex-row items-center justify-between">
                <BackLink label="Catálogo" onPress={press} />
                {more}
              </View>
            )}
            <TitleHeader
              film={FILM}
              page={page}
              posterWidth={posterWidth}
              television={television}
              more={more}
              actions={actions}
              play={
                <Choice primary preferred onPress={press}>
                  <PlayLabel>
                    {television ? 'Assistir nesta TV' : 'Assistir'}
                  </PlayLabel>
                </Choice>
              }
            />
            {!television && (
              <Text numberOfLines={6} className="text-body-l text-fg">
                {FILM.synopsis}
              </Text>
            )}
            <ViewingChoices person={ANA.person} request={noChoices} />
            {tabs}
          </>
        )}
      </TitleSections>
    </ScreenFrame>
  )
}

type Play = {
  canvas: {
    findByText: (text: string) => Promise<HTMLElement>
    getByLabelText: (text: string) => HTMLElement
  }
  userEvent: { click: (element: HTMLElement) => Promise<void> }
}

/** The sections come once the page is read. */
const sections = async ({ canvas }: Play) => {
  await canvas.findByText('Parecidos')
}

/** A button by its name; the ⋯'s are in a Modal, outside the canvas. */
function button(words: string) {
  const found = [
    ...document.querySelectorAll<HTMLElement>('[role="button"]'),
  ].find(
    (node) => (node.getAttribute('aria-label') ?? node.textContent) === words,
  )
  if (!found) throw new Error('No ' + words)
  return found
}

/** Her marks and her stars, all in view without scrolling. */
async function firstScreen(play: Play) {
  await sections(play)
  const tab = await play.canvas.findByText('Início')
  const fold = tab.getBoundingClientRect().top
  for (const words of ['Assistir', 'Minha lista', 'Já vi', '5 de 5 estrelas'])
    if (button(words).getBoundingClientRect().bottom > fold)
      throw new Error(words + ' is under the fold')
}

export const Phone = {
  ...phone,
  render: () => <Filme television={false} />,
  play: firstScreen,
}

/** The ⋯: what the page seldom needs. */
export const PhoneMenu = {
  ...phone,
  render: () => <Filme television={false} />,
  play: async (play: Play) => {
    await sections(play)
    await play.userEvent.click(play.canvas.getByLabelText('Mais opções'))
    await new Promise(requestAnimationFrame)
    for (const words of [
      'Baixar',
      'Usar arquivo ou link próprio',
      'Nunca mais',
    ])
      button(words)
  },
}

export const TV = { ...tv, render: () => <Filme television />, play: sections }
