// The view models of Você, Amigos and Listas (#2155, ADR 0017): what the
// web's Histórico, Feed, Resenhas, Perfil and Listas pages read, and what
// `/api/pessoal/*` returns unchanged to the phone and `/api/tv/perfil` to
// the TV. The server builds each once (frontend/src/platform/lists.ts);
// these types are the contract every host draws from.

/** Someone on a page: her handle and her name, never her e-mail. */
export type SocialPerson = { handle: string; name: string }

/** An admin hid it: only its author and the admins see it, with this. */
export type HiddenView = { on: string; reason: string }

/** One time someone watched a title, as the Feed shows it. `target` is
 * what a Curtida, a comment or a Denúncia names. */
export type WatchView = {
  id: string
  film: string
  title: string
  year: number | null
  kind: 'film' | 'show'
  /** `null` for "não lembro". */
  day: string | null
  /** Where it came from: `app`, `session`, `letterboxd`, `trakt`… */
  source: { kind: string }
  rating: number | null
  text: string | null
  spoiler: boolean
  rewatch: boolean
  target: string
}

/** One time in a Histórico, with its poster. */
export type HistoryWatchView = WatchView & {
  /** Hers, and one she may change from the app. */
  editable: boolean
  /** `private`: "só você". Only she reads a private one. */
  visibility: 'public' | 'private'
  hidden?: HiddenView
  poster: string | null
}

export type HistoryView = {
  items: readonly HistoryWatchView[]
  /** How many watches the viewer sees in all. */
  total: number
  /** The `antes` of the next page; null on the last. */
  next: string | null
}

/** An item's Curtidas and comments as the viewer sees them. */
export type SocialCounts = {
  hearts: number
  comments: number
  /** She hearted it. */
  hearted?: boolean
}

type FeedFilmView = { film: string; title: string; year: number | null }

/** One item of the Feed, with the poster of its film (a Lista's or an
 * import day's first) and its counts when they could be read. */
export type FeedItemView = (
  | { kind: 'watch'; at: string; person: SocialPerson; watch: WatchView }
  | {
      kind: 'imports'
      at: string
      person: SocialPerson
      id: string
      target: string
      source: { kind: string }
      day: string | null
      watches: readonly WatchView[]
    }
  | {
      kind: 'list'
      at: string
      person: SocialPerson
      list: {
        id: string
        title: string
        description: string | null
        ranked: boolean
        /** Not changed since the day it was made. */
        created: boolean
        films: number
        preview: readonly FeedFilmView[]
      }
    }
  | {
      kind: 'session'
      at: string
      person: SocialPerson
      watch: WatchView
      with: { named: readonly SocialPerson[]; you: boolean; others: number }
    }
) & { poster: string | null; counts?: SocialCounts }

export type FeedView = { items: readonly FeedItemView[]; next: string | null }

/** A public Resenha: a Feed watch, and whether among "Populares da semana". */
export type WriteupView = Extract<FeedItemView, { kind: 'watch' }> & {
  popular: boolean
}

export type WriteupsView = {
  items: readonly WriteupView[]
  next: string | null
}

/** A film on a Lista, with the note its owner wrote. */
export type ListItemView = {
  film: string
  title: string
  year: number | null
  note: string | null
}

/** A Lista, as anyone who may see it sees it. */
export type FilmListView = {
  id: string
  owner: string
  title: string
  description: string | null
  ranked: boolean
  visibility: 'public' | 'private'
  editedOn: string
  items: readonly ListItemView[]
  hidden?: HiddenView
}

/** Her Listas, the last edited first. */
export type ListsView = { person: string; lists: readonly FilmListView[] }

/** One Lista opened: whose name, each film's poster and who looks. */
export type ListPageView = {
  list: FilmListView
  name: string
  covers: Readonly<Record<string, string | null>>
  viewer: 'owner' | 'other' | 'visitor'
}

/** A Perfil's header. */
export type ProfileHeadView = {
  handle: string
  name: string
  memberSince: string
  /** `false` only for her own closed Perfil. */
  public: boolean
  /** Only for her: "Mostrar meu Histórico no Perfil". */
  showHistory?: boolean
  counts: {
    lists: number
    followers: number
    following: number
    watched: number
    history: number
  }
  hidden?: HiddenView
}

/** A Perfil as the viewer sees it: the header, the Listas she may see and
 * the Favoritos with their posters. `asFollower`: her own, as one of her
 * followers sees it (`closed` when none does). */
export type ProfileView = {
  profile: ProfileHeadView
  lists: readonly FilmListView[]
  favorites: readonly (FeedFilmView & { poster: string | null })[]
  asFollower?: 'open' | 'closed'
}

/** What the app lays beside a Perfil: whether she follows it, null where
 * the Seguir button has no place (her own Perfil). */
export type ProfileFollow = { follow: { following: boolean } | null }
