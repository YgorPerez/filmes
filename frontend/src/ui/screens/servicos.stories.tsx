import type { Meta, StoryObj } from '@storybook/react-vite'
import type {
  ServiceView,
  WaitingView,
} from '@filmes/finder/service-connections'
import { ServicesScreen } from '../service-page'
import { onScreen } from './screen.fixture'

// `/servicos` (#4196), as a Dono sees it in the app shell: her Trakt and her Simkl, and the file of her MyAnimeList.

const WAITING: readonly WaitingView[] = [
  {
    key: 'simkl:702',
    kind: 'show',
    name: 'Cidade de Papel: Especiais',
    year: 2019,
    number: '702',
    page: 'https://simkl.com/anime/702/cidade-de-papel-especiais',
    reason: 'special',
    title: null,
    episodes: 0,
  },
  {
    key: 'simkl:501',
    kind: 'show',
    name: 'Vila Serena',
    year: 2019,
    number: '501',
    page: 'https://simkl.com/tv/501/vila-serena',
    reason: 'no_episode',
    title: 'tt9050701',
    episodes: 2,
  },
  {
    key: 'simkl:602',
    kind: 'film',
    name: null,
    year: 2001,
    number: '602',
    page: 'https://simkl.com/movies/602/',
    reason: 'not_in_catalog',
    title: 'tt9000999',
    episodes: 0,
  },
]

const NONE: Omit<ServiceView, 'service'> = {
  way: 'both',
  connected: false,
  remains: false,
  titles: 0,
  own: 0,
  counted: 0,
  waiting: [],
  syncing: false,
  syncedAt: null,
  failed: false,
  waitUntil: null,
  slow: false,
  endsAt: null,
  endsSoon: false,
  stopped: null,
  undo: null,
}
const ON = {
  ...NONE,
  connected: true,
  titles: 1284,
  syncedAt: Date.UTC(2026, 10, 20, 21, 30),
}
const UNDO = {
  until: Date.UTC(2026, 11, 20, 21, 30),
  changes: 87,
  checks: true,
  running: false,
  stayed: 0,
}
const TRAKT: ServiceView = { ...NONE, service: 'trakt' }
const SIMKL: ServiceView = {
  ...ON,
  service: 'simkl',
  own: 3,
  waiting: WAITING,
  undo: UNDO,
}
const KITSU: ServiceView = { ...NONE, service: 'kitsu' }
const FILE: ServiceView = { ...NONE, service: 'myanimelist', way: 'file' }

const open = (services: readonly ServiceView[], child = false) => ({
  status: 'open' as const,
  name: 'Bruno',
  child,
  services: [...services],
})
/** Her Simkl alone, as `change` has it. */
const simkl = (change: Partial<ServiceView>) =>
  open([{ ...SIMKL, waiting: [], undo: null, ...change }])

export default {
  title: 'Screens/Servicos',
  component: ServicesScreen,
  ...onScreen('/servicos'),
  args: {
    page: open([TRAKT, SIMKL, FILE]),
    service: undefined,
    notice: undefined,
    error: undefined,
    inApp: true,
  },
} satisfies Meta<typeof ServicesScreen>

type Story = StoryObj<typeof ServicesScreen>

export const Web: Story = {}

/** She came to connect Trakt: what is read, kept and sent, and the box to
 * tick, after one try without it. */
export const Consent: Story = {
  args: {
    page: open([TRAKT, FILE]),
    service: 'trakt',
    error: 'consentimento',
  },
}

/** The same, for Simkl. */
export const ConsentSimkl: Story = {
  args: {
    page: open([{ ...NONE, service: 'simkl' }]),
    service: 'simkl',
  },
}

/** The same, for AniList: only anime, and what it never touches there. */
export const ConsentAniList: Story = {
  args: {
    page: open([{ ...NONE, service: 'anilist' }]),
    service: 'anilist',
  },
}

const ANILIST: ServiceView = {
  ...ON,
  service: 'anilist',
  titles: 214,
  endsAt: Date.UTC(2027, 10, 20, 21, 30),
}

/** AniList does not renew its access: she reads until when it goes. */
export const AniList: Story = {
  args: { page: open([{ ...ANILIST, undo: UNDO }]) },
}

/** Its last 30 days: she connects again over the one that still works. */
export const AniListEndsSoon: Story = {
  args: { page: open([{ ...ANILIST, endsSoon: true }]) },
}

/** Kitsu, which has no page to ask her: where her password goes, before she
 * types it. */
export const ConsentKitsu: Story = {
  args: { page: open([KITSU]), service: 'kitsu' },
}

/** Kitsu did not take what she typed, and the fields come back empty. */
export const WrongPassword: Story = {
  args: { page: open([KITSU]), service: 'kitsu', error: 'senha' },
}

/** Kitsu is down, which says nothing of her password. */
export const LoginDown: Story = {
  args: { page: open([KITSU]), service: 'kitsu', error: 'indisponivel' },
}

/** Kitsu only counts episodes, and an undo left there what she changed. */
export const Counted: Story = {
  args: {
    page: open([
      {
        ...KITSU,
        connected: true,
        titles: 41,
        syncedAt: ON.syncedAt,
        counted: 2,
        undo: { ...UNDO, changes: 0, stayed: 3 },
      },
    ]),
    service: 'kitsu',
  },
}

/** The first sync, which may take minutes. */
export const Syncing: Story = {
  args: { page: simkl({ titles: 0, own: 0, syncing: true, syncedAt: null }) },
}

/** The last one did not go. */
export const Failed: Story = { args: { page: simkl({ failed: true }) } }

/** Her requests at Simkl ran out. */
export const Limit: Story = {
  args: {
    page: simkl({ failed: true, waitUntil: Date.UTC(2026, 10, 21, 5) }),
  },
}

/** The reading takes longer than the Finder waits, with an undo asked for. */
export const Slow: Story = {
  args: {
    page: simkl({
      failed: true,
      slow: true,
      waitUntil: Date.UTC(2026, 10, 21, 5),
      undo: { ...UNDO, running: true },
    }),
  },
}

/** Too much of her list there is gone at once: it waits for her. */
export const Stopped: Story = {
  args: {
    page: simkl({ stopped: { id: 'one', titles: 312, of: 1284 }, undo: UNDO }),
  },
}

/** She said to keep them. */
export const Answered: Story = {
  args: { page: simkl({}), service: 'simkl', notice: 'mantida' },
}

/** What the Finder sent is going back. */
export const Undoing: Story = {
  args: { page: simkl({ undo: { ...UNDO, running: true } }) },
}

/** The undo ended, and left there what it could not tell from hers. */
export const UndoneInPart: Story = {
  args: {
    page: simkl({ undo: { ...UNDO, changes: 0, stayed: 5 } }),
    service: 'simkl',
  },
}

/** Simkl took the access back: what came stays until she says. */
export const Ended: Story = {
  args: {
    page: open([{ ...NONE, service: 'simkl', titles: 1284, remains: true }]),
  },
}

const MAL: ServiceView = {
  ...ON,
  service: 'myanimelist',
  way: 'write',
  titles: 0,
  undo: { ...UNDO, checks: false },
  sends: { needsFile: false, left: 0, asks: [] },
}

/** Before MyAnimeList, which is only written to (#4199). */
export const ConsentMyAnimeList: Story = {
  args: {
    page: open([{ ...NONE, service: 'myanimelist', way: 'write' }]),
    service: 'myanimelist',
  },
}

/** The same as she finds it: the first button connects (#5146). */
export const OfferMyAnimeList: Story = {
  args: { page: open([{ ...NONE, service: 'myanimelist', way: 'write' }]) },
}

/** Connected, and nothing goes before a file of her list. */
export const NeedsFile: Story = {
  args: {
    page: open([
      {
        ...MAL,
        syncedAt: null,
        undo: null,
        sends: { needsFile: true, left: 0, asks: [] },
      },
    ]),
  },
}

/** Titles her last file did not have: she may have added them there since. */
export const Asks: Story = {
  args: {
    page: open([
      {
        ...MAL,
        sends: {
          needsFile: false,
          left: 40,
          asks: [
            { id: 9001, name: 'Cidade de Vidro', year: 2001 },
            { id: 9002, name: 'Vila Serena', year: 2019 },
            { id: 9003, name: 'Vila Serena', year: 2019 },
          ],
        },
      },
    ]),
  },
}

/** A service the Finder only writes to, whose access is not renewed: no
 * screen of it is on yet (#4200). */
export const WriteOnly: Story = {
  args: {
    page: open([
      {
        ...ON,
        service: 'myanimelist',
        way: 'write',
        titles: 0,
        endsAt: Date.UTC(2026, 11, 20, 21, 30),
        undo: { ...UNDO, checks: false },
      },
    ]),
  },
}

/** All there is with the services off, and what the file brought with no
 * place. */
export const OnlyFile: Story = {
  args: { page: open([{ ...FILE, waiting: WAITING.slice(0, 1) }]) },
}

/** The Finder on her phone opened it, and she goes back there (#4231). */
export const FromApp: Story = { args: { fromApp: true } }

export const Child: Story = { args: { page: open([], true) } }

/** What a child had from before, she may still take out. */
export const ChildConnected: Story = {
  args: {
    page: open([{ ...ON, service: 'trakt' }], true),
  },
}

export const SignedOut: Story = {
  args: { page: { status: 'login' }, inApp: false },
}
