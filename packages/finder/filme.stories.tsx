import { Text, View } from 'react-native'
import { Choice, label, Ratings } from './access'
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
import { ActionCell, TitleHeader, TitleSections } from './title-sections'
import { TvAction } from './tv-action'
import { TvBar } from './tv-bar'
import { catalogLayout, pageWidth } from './viewport'
import { useViewport } from './viewport-root'
import { ViewingChoices } from './viewing-choices'

// The title page of a film on the phone and the TV (#2723, path
// `/filme/$id`), in the order of `title-screen.tsx`: the header with the
// IMDb's note and the previsto, the actions two to a row, then the tabs and
// the page's sections
// (title-sections.tsx) as the server built them. The phone plays under the
// header and reads the synopsis after the actions; the TV puts the synopsis
// and Assistir nesta TV in the header and offers Baixar no celular.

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

/** `tvOpen`: Finder is open on a TV that remembers this phone (#3037). */
function Filme({
  television,
  tvOpen = false,
}: {
  television: boolean
  tvOpen?: boolean
}) {
  const { width } = useViewport()
  const { posterWidth } = catalogLayout(
    pageWidth(width, television),
    television,
  )
  return (
    <ScreenFrame
      television={television}
      tab="today"
      layout="film"
      bar={
        tvOpen && (
          <TvBar title="Controlar a TV" detail="TV da sala" open={press} />
        )
      }
    >
      {!television && <BackLink label="Catálogo" onPress={press} />}
      <TitleSections
        title={FILM.title}
        group={false}
        downloads={
          <>
            <ActionCell>
              <DownloadAction
                client={downloads}
                mode="single"
                title={television ? 'Baixar nesta TV' : 'Baixar'}
                description={FILM.title + ' · ' + ANA.name}
                save={done}
              />
            </ActionCell>
            {television && sendToPhone(FILM.id)}
          </>
        }
        registration={
          <Ratings
            viewers={[ANA]}
            save={done}
            frame={(content, open) => (
              <ActionCell open={open}>{content}</ActionCell>
            )}
          />
        }
        account={account}
        name={ANA.name}
        listen={listen}
        person={ANA.person}
        film={FILM.id}
        client={client}
        television={television}
        open={press}
      >
        {(page, actions, tabs) => (
          <>
            <TitleHeader
              film={FILM}
              page={page}
              posterWidth={posterWidth}
              television={television}
              play={
                <View className="flex-row flex-wrap items-center gap-2">
                  <Choice primary preferred onPress={press}>
                    <PlayLabel>
                      {television ? 'Assistir nesta TV' : 'Assistir'}
                    </PlayLabel>
                  </Choice>
                  {tvOpen && <TvAction play={press} />}
                </View>
              }
            />
            {actions}
            {!television && (
              <>
                <SuppliedChoice />
                <Text numberOfLines={6} className="text-body-l text-fg">
                  {FILM.synopsis}
                </Text>
              </>
            )}
            <ViewingChoices person={ANA.person} request={noChoices} />
            {tabs}
          </>
        )}
      </TitleSections>
    </ScreenFrame>
  )
}

type Play = { canvas: { findByText: (text: string) => Promise<HTMLElement> } }

/** The sections come once the page is read. */
const sections = async ({ canvas }: Play) => {
  await canvas.findByText('Parecidos')
}

export const Phone = {
  ...phone,
  render: () => <Filme television={false} />,
  play: sections,
}

/** Finder is open on a TV that remembers this phone (#3037). */
export const PhoneTvOpen = {
  ...phone,
  render: () => <Filme television={false} tvOpen />,
  play: sections,
}

export const TV = { ...tv, render: () => <Filme television />, play: sections }
