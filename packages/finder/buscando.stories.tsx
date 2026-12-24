import { AskScreen } from './ask-screen'
import type { FilterNavigation } from './filter-navigation'
import type { FindOptions } from './filter-page'
import { ListPage, ListScreen } from './personal-lists'
import { ListEditor } from './list-editor'
import type { PersonalClient } from './personal'
import { Filtros } from './story-filters'
import { find as shown, press } from './story-press'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { storySessions } from './story-sessions'
import { ACCOUNT, ORIGIN } from './story-you'

// A search on its way (#3370), on the phone and the TV: a page of Filtros,
// Parecido com and a Lista, from the first letter to the answer.

export default {
  title: 'Screens/Buscando',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const nothing = () => undefined
const never = () => new Promise<never>(nothing)
const lost = async () => {
  throw new Error('offline')
}

const PEOPLE: FilterNavigation = { level: 'facet', facet: 'com' }
const TAGS: FilterNavigation = { level: 'facet', facet: 'tag' }
const FIND_PEOPLE = 'Buscar pessoa, saga ou estúdio'
const FIND_TITLE = 'Buscar um título'
const FIND_FOR_LIST = 'Título para a Lista'

type Play = {
  userEvent: {
    click: (element: Element) => Promise<void>
    type: (element: Element, text: string) => Promise<void>
  }
}

/** Types in the field; on the TV, OK opens it first. */
const types =
  (television: boolean, field: string, text: string) =>
  async ({ userEvent }: Play) => {
    if (television) await press(userEvent)(field)
    await userEvent.type(await shown('input', field), text)
  }

const waits = () => shown('[aria-label]', 'Buscando…')

/** What the last text found is gone, and its shapes are in its place. */
const leaves =
  (television: boolean, field: string, text: string, found: string) =>
  async (play: Play) => {
    await types(television, field, text)(play)
    await shown('[role=button]', found)
    await play.userEvent.type(await shown('input', field), 'zz')
    await waits()
    if (document.querySelector(`[aria-label="${found}"]`))
      throw new Error(found + ' still answers')
  }

/** Answers `text` alone: any other text waits. */
const only =
  (text: string): FindOptions =>
  async (key, asked) =>
    asked !== text
      ? never()
      : key === 'com'
        ? [{ value: 'Q1', label: 'Fernanda Torres' }]
        : []

const filters = (
  television: boolean,
  start: FilterNavigation,
  find: FindOptions,
) => ({
  ...(television ? tv : phone),
  render: () => <Filtros television={television} start={start} find={find} />,
})

export const PhonePeople = {
  ...filters(false, PEOPLE, only('fern')),
  play: leaves(false, FIND_PEOPLE, 'fern', 'Fernanda Torres'),
}
export const TVPeople = {
  ...filters(true, PEOPLE, only('fern')),
  play: leaves(true, FIND_PEOPLE, 'fern', 'Fernanda Torres'),
}
/** The tags the page lists stay, and the shapes follow them. */
export const PhoneTags = {
  ...filters(false, TAGS, never),
  play: async (play: Play) => {
    await types(false, 'Buscar tag', 'lo')(play)
    await waits()
    await shown('[role=button]', 'loop temporal')
  },
}
export const PhoneOffline = {
  ...filters(false, PEOPLE, lost),
  play: async (play: Play) => {
    await types(false, FIND_PEOPLE, 'fern')(play)
    await shown('[role=alert]', 'Não deu para buscar agora.')
  },
}

const FILMS: Awaited<ReturnType<PersonalClient['listFilms']>> = [
  { id: 'tt0317248', title: 'Cidade de Deus', year: 2002, kind: 'film' },
  { id: 'tt0140888', title: 'Central do Brasil', year: 1998, kind: 'film' },
]
const findFilms = async (text: string) => (text === 'cid' ? FILMS : never())

const similar = (television: boolean) => ({
  ...(television ? tv : phone),
  render: () => (
    <ScreenFrame
      television={television}
      tab={television ? undefined : 'sessions'}
      scrolls={false}
    >
      <AskScreen
        tv={television}
        access={{
          ...storySessions({}),
          search: async (_person, text) => findFilms(text),
        }}
        profiles={[{ person: 'ana', name: 'Ana' }]}
        viewers={['ana']}
        chosen="ana"
        back={nothing}
        backLabel="Início"
        open={nothing}
      />
    </ScreenFrame>
  ),
  play: async (play: Play) => {
    await press(play.userEvent)('Buscar, Parecido com')
    await leaves(television, FIND_TITLE, 'cid', 'Cidade de Deus (2002)')(play)
  },
})

export const PhoneSimilar = similar(false)
export const TVSimilar = similar(true)

const LISTS: PersonalClient = { ...ACCOUNT, listFilms: findFilms }

export const PhoneList = {
  ...phone,
  render: () => (
    <ScreenFrame television={false} tab="you">
      <ListScreen
        nav={{ account: LISTS, me: 'ana', actor: 'ana', go: nothing }}
        id="a1b2c3d4e5"
        owner="ana"
        from="Listas"
        back={nothing}
      />
    </ScreenFrame>
  ),
  play: leaves(false, FIND_FOR_LIST, 'cid', 'Cidade de Deus (2002)'),
}

const readList = () => ACCOUNT.list('a1b2c3d4e5', 'ana')

export const TVList = {
  ...tv,
  render: () => (
    <ScreenFrame television tab="you">
      <ListPage
        me="ana"
        read={readList}
        actions={(view) => (
          <ListEditor
            tv
            origin={ORIGIN}
            view={view}
            search={findFilms}
            save={async () => undefined}
          />
        )}
        from="Listas"
        back={nothing}
      />
    </ScreenFrame>
  ),
  play: leaves(true, FIND_FOR_LIST, 'cid', 'Cidade de Deus (2002)'),
}
