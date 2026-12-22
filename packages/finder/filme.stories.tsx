import { Text, View } from 'react-native'
import { Choice, label, link, Ratings } from './access'
import { TitleCard } from './cinema'
import { DownloadAction, DownloadDestination } from './downloads'
import { PlayLabel } from './play-action'
import { FilmIdentity } from './screens'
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
import { titleFacts } from './title-facts'
import { TitleSections } from './title-sections'
import { catalogLayout, pageWidth } from './viewport'
import { useViewport } from './viewport-root'
import { ViewingChoices } from './viewing-choices'

// The title page of a film on the phone and the TV (#2723, path
// `/filme/$id`), in the order of the `shelf` view's `if (film)` in
// `index.tsx`: the poster beside the title and its facts, then the page's
// sections (title-sections.tsx) as the server built them. The phone plays
// and downloads under the header, registers the assistida among the
// sections and reads the synopsis there; the TV puts the synopsis and
// Assistir nesta TV in the header and offers Baixar no celular and the
// Notas of who watched.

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

function Filme({ television }: { television: boolean }) {
  const { width } = useViewport()
  const { posterWidth } = catalogLayout(
    pageWidth(width, television),
    television,
  )
  const viewers = [ANA]
  const ratings = <Ratings viewers={viewers} save={done} />
  return (
    <ScreenFrame television={television} tab="today" layout="film">
      {!television && (
        <Choice quiet onPress={press}>
          <Text className={link}>Voltar ao catálogo</Text>
        </Choice>
      )}
      <View style={{ flexDirection: 'row', gap: 16 }}>
        <View style={{ width: posterWidth }}>
          <TitleCard film={FILM} caption={false} />
        </View>
        <FilmIdentity
          heading="h1"
          film={{
            ...FILM,
            facts: [titleFacts(FILM), FILM.genres?.join(', ')]
              .filter(Boolean)
              .join(' · '),
          }}
        >
          {television && (
            <>
              <Text
                numberOfLines={4}
                className="my-2 max-w-[540px] font-regular text-body-l text-fg leading-[24px]"
              >
                {FILM.synopsis}
              </Text>
              <Choice primary preferred onPress={press}>
                <PlayLabel>Assistir nesta TV</PlayLabel>
              </Choice>
            </>
          )}
        </FilmIdentity>
      </View>
      <DownloadDestination
        client={downloads}
        viewer={ANA.name}
        television={television}
      />
      <View className="gap-2">
        <View className="flex-row flex-wrap gap-2">
          {!television && (
            <Choice primary onPress={press}>
              <PlayLabel>Assistir</PlayLabel>
            </Choice>
          )}
          <DownloadAction
            client={downloads}
            mode="single"
            title={television ? 'Baixar nesta TV' : 'Baixar'}
            description={FILM.title + ' · ' + ANA.name}
            save={done}
          />
        </View>
      </View>
      {!television && <SuppliedChoice />}
      {television && sendToPhone(FILM.id)}
      {television && ratings}
      {!television && (
        <Text numberOfLines={6} className="text-body-l text-fg">
          {FILM.synopsis}
        </Text>
      )}
      <ViewingChoices person={ANA.person} request={noChoices} />
      <TitleSections
        title={FILM.title}
        group={false}
        registration={!television && ratings}
        account={account}
        name={ANA.name}
        listen={listen}
        person={ANA.person}
        film={FILM.id}
        client={client}
        television={television}
        open={press}
      >
        {(_, actions) => actions}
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

export const TV = { ...tv, render: () => <Filme television />, play: sections }
