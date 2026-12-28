// The view models of Você, Amigos and Listas (#2155, ADR 0017): what the web's Perfil, Histórico, Feed, Resenhas,
// Listas, follow lists, people search and Curtidas say, built once on the server (frontend/src/platform/lists.ts) and
// read as they came by the web routes and by `/api/pessoal/*` on the phone and the TV. Plain JSON types: each host
// draws them its own way, and the words several hosts say live in `personal.ts`.

import type { ShowState } from './show-state.ts'
import type { TitleKindName } from '@filmes/engine/title-word'
import type { KindFields } from './kind-choices.ts'
import type { DiaryDone, DiaryPost } from './diary.ts'
import type { FriendInviteView } from './friend-invite.ts'
import type { SeenCounts } from './seen-words.ts'
import { DERIVED_RATING } from './show-parts.ts'
import { starsLabel } from './stars.ts'

/** A Pessoa with her own Conta, as a social page names her. */
export type SocialPerson = { readonly handle: string; readonly name: string }

/** An item's Curtidas and comments, as the viewer sees them. */
export type SocialCounts = {
  readonly hearts: number
  readonly comments: number
  /** Whether the reader hearted it; without it, it is hers. */
  readonly hearted?: boolean
}

/** An admin hid it (Oculto): only its author and the admins see it, with this notice. */
export type HiddenNoticeView = { readonly on: string; readonly reason: string }

/** One time someone watched a title, as the Histórico, the Feed and the Resenhas show it. */
export type WatchView = {
  /** The leading Fato's id: what an edit names. */
  readonly id: string
  readonly film: string
  readonly title: string
  readonly secondTitle?: string
  readonly year: number | null
  readonly kind: 'film' | 'show'
  /** The day watched; `null` for "não lembro". */
  readonly day: string | null
  /** `app`, `session`, `letterboxd`, `trakt`… */
  readonly source: { readonly kind: string }
  /** From 1 to 10. */
  readonly rating: number | null
  readonly text: string | null
  readonly spoiler: boolean
  readonly rewatch: boolean
  /** What a Curtida, a comment or a Denúncia names. */
  readonly target: string
}

/** A watch of a Histórico, with its film's poster. */
export type HistoryWatchView = WatchView & {
  /** Hers, and one she may change from here. */
  readonly editable: boolean
  /** `private`: "só você". */
  readonly visibility: 'public' | 'private'
  readonly originalTitle?: string | null
  readonly poster: string | null
  readonly hidden?: HiddenNoticeView
}

/** A page of a Histórico. */
export type HistorySeries = {
  show: string
  title: string
  rating: number | null
  derived: boolean
  seasons: readonly {
    season: number | null
    episodes: readonly {
      episode: string
      code: string | null
      title: string
      source: string
      editable: boolean
      date: string | null
      rating: number | null
    }[]
  }[]
}

export type HistoryView = {
  readonly series?: readonly HistorySeries[]
  readonly items: readonly HistoryWatchView[]
  /** How many watches the viewer sees in all. */
  readonly total: number
  /** What she saw, counted as the viewer may see it. */
  readonly counts: SeenCounts
  /** The kinds worth offering over the whole Diário (#3189); a page kept from before does not say. */
  readonly kinds?: readonly TitleKindName[]
  /** The kinds the page was cut by, which the app writes on it: none, every one. */
  readonly cut?: KindFields
  /** The cursor of the next page; `null` on the last. */
  readonly next: string | null
}

export type FeedFilmView = {
  readonly film: string
  readonly title: string
  readonly secondTitle?: string
  readonly year: number | null
}

/** Who watched a Sessão's film with her, as the reader may know. */
export type CompanyView = {
  readonly named: readonly SocialPerson[]
  readonly you: boolean
  readonly others: number
}

/** What a block says of its films: what one Pessoa saw close together (#2960). */
export type BlockHeadView = {
  readonly id: string
  readonly target: string
  /** How many it has in all. */
  readonly films: number
  /** The first and the last day she watched; `null` when none says. */
  readonly from: string | null
  readonly to: string | null
  /** The import they all came from. */
  readonly source: string | null
}

export type BlockWatchView = WatchView & {
  readonly poster: string | null
  /** `null` out of a Sessão. */
  readonly with: CompanyView | null
}

/** A page of a block's films. */
export type BlockView = {
  readonly author: SocialPerson
  readonly block: BlockHeadView & {
    readonly watches: readonly BlockWatchView[]
    readonly next: string | null
  }
}

/** One item of her Feed, with the poster of its film (of a Lista or a block, the first one's) and its counts. */
export type FeedItemView = (
  | {
      readonly kind: 'watch'
      readonly at: string
      readonly person: SocialPerson
      readonly watch: WatchView
    }
  | ({
      readonly kind: 'block'
      readonly at: string
      readonly person: SocialPerson
      readonly watches: readonly BlockWatchView[]
    } & BlockHeadView)
  | {
      readonly kind: 'list'
      readonly at: string
      readonly person: SocialPerson
      readonly list: {
        readonly id: string
        readonly title: string
        readonly description: string | null
        readonly ranked: boolean
        /** Not changed since the day it was made. */
        readonly created: boolean
        readonly films: number
        /** Its first films; a page kept from before has no posters. */
        readonly preview: readonly (FeedFilmView & {
          readonly poster?: string | null
        })[]
      }
    }
  | {
      readonly kind: 'session'
      readonly at: string
      readonly person: SocialPerson
      readonly watch: WatchView
      readonly with: CompanyView
    }
) & { readonly poster: string | null; readonly counts?: SocialCounts }

export type FeedView = {
  readonly items: readonly FeedItemView[]
  readonly next: string | null
}

/** A public Resenha: a watch with what she thought, and whether it is among "Populares da semana". */
export type WriteupView = Extract<FeedItemView, { kind: 'watch' }> & {
  readonly popular: boolean
}

export type WriteupsView = {
  readonly items: readonly WriteupView[]
  readonly next: string | null
}

export type ListItemView = {
  readonly film: string
  /** What the title is (#3189); a page kept from before does not say. */
  readonly kind?: 'film' | 'show'
  readonly anime?: true
  readonly title: string
  readonly secondTitle?: string
  readonly year: number | null
  readonly note: string | null
}

/** A Lista as the engine gives it. */
export type ListJsonView = {
  readonly id: string
  readonly owner: string
  readonly title: string
  readonly description: string | null
  readonly ranked: boolean
  readonly visibility: 'public' | 'private'
  readonly editedOn: string
  readonly items: readonly ListItemView[]
  readonly hidden?: HiddenNoticeView
}

/** The Listas of one Perfil she may see: all of hers, the public ones of others. */
export type ListsView = {
  readonly person: string
  readonly lists: readonly ListJsonView[]
}

/** One Lista opened, at its owner's Perfil: its films' posters and who looks (her own she edits, another's she copies). */
export type ListView = {
  readonly list: ListJsonView
  /** The owner's name. */
  readonly name: string
  readonly covers: Readonly<Record<string, string | null>>
  readonly viewer: 'owner' | 'other' | 'visitor'
}

export type FavoriteView = {
  readonly film: string
  readonly title: string
  readonly secondTitle?: string
  readonly year: number | null
  readonly poster: string | null
  /** A series or a film (#3197); a page kept from before does not say. */
  readonly kind?: 'film' | 'show'
}

/** A Perfil as the viewer sees it: the header, her Favoritos, her Listas and, for another's, whether she follows it. */
export type ProfileView = {
  /** A profile of the Casa without a Conta (#3680): it has Listas, and no
   * Perfil nor Amigos. */
  readonly noConta?: true
  readonly profile: {
    readonly handle: string
    readonly name: string
    /** Empty while `noConta`. */
    readonly memberSince: string
    /** `false` only for her own closed Perfil. */
    readonly public: boolean
    readonly showHistory?: boolean
    readonly counts: {
      readonly lists: number
      readonly followers: number
      readonly following: number
      /** Filmes vistos, their Vezes and Séries vistas (`SeenCounts`). */
      readonly watched: number
      readonly history: number
      readonly shows: number
    }
    readonly hidden?: HiddenNoticeView
  }
  readonly lists: readonly ListJsonView[]
  /** The posters of the Listas' cards, by film (#2986); a page kept from
   * before has none. */
  readonly listCovers?: Readonly<Record<string, string | null>>
  readonly favorites: readonly FavoriteView[]
  /** The séries she paused and the ones she left (#4190); absent with none. */
  readonly aside?: Readonly<Record<ShowState, readonly FavoriteView[]>>
  /** The Avatar she chose, only in her own view of it (#2984). */
  readonly avatar?: string
  readonly today?: string
  /** Her own Perfil seen as a follower: `closed` when no one else sees it. */
  readonly asFollower?: 'open' | 'closed'
  /** Whether she follows it; `null` where there is no button (her own, or no Conta). */
  readonly follow: { readonly following: boolean } | null
}

/** A page of who follows a Perfil or whom it follows. */
export type FollowListView = {
  readonly profile: SocialPerson
  readonly list: {
    readonly page: number
    readonly total: number
    readonly more: boolean
    readonly people: readonly (SocialPerson & { readonly since: string })[]
  }
}

/** Adicionar amigos (#3200): the Perfis a text finds or, without one, the ones she shares a Sessão or a Casa with. */
export type ProfileSearchView = {
  readonly query: string
  readonly results: readonly (SocialPerson & { readonly following: boolean })[]
  readonly suggestions: readonly (SocialPerson & {
    /** How many Sessões they were in together. */
    readonly sessions?: number
    /** Whether they share a Casa. */
    readonly household?: boolean
    /** Followed from this list, where she still shows. */
    readonly following?: boolean
  })[]
  /** How many she follows, read with the suggestions; null when it could not be. */
  readonly follows?: number | null
  /** She has no Conta, and only a Conta follows: nothing is searched. */
  readonly noConta?: true
}

export type CommentView = {
  readonly id: string
  readonly author: string
  readonly name: string
  readonly text: string
  readonly written: string
  readonly edited: string | null
  readonly hidden?: HiddenNoticeView
}

export type EpisodeComment = CommentView & {
  target: string
  watched?: boolean
  spoiler?: boolean
  hearts?: number
  hearted?: boolean
}

export type EpisodeConversation = {
  target: string
  page: number
  watched: boolean
  admin: boolean
  total: number
  more: boolean
  comments: readonly EpisodeComment[]
}

/** A unique place survives an id change. Where it cannot identify an episode, only its id can. */
export const episodeCommentTarget = (
  show: string,
  item: {
    episode: string
    season: number | null
    number: number | null
    ambiguous?: boolean
  },
) =>
  item.ambiguous || item.season === null || item.number === null
    ? 'episode:' + item.episode
    : `episode:${show}.${item.season}.${item.number}`

export const EPISODE_COMMENTS = {
  title: 'Comentários',
  failed: 'Não foi possível abrir os comentários.',
  more: 'Mais comentários',
  warning:
    'Você ainda não viu este episódio. A conversa pode contar o que acontece.',
  reveal: 'Mostrar mesmo assim',
}

/** An item's Curtidas and comments, and who may do what with them. */
export type ReactionsView = {
  readonly target: string
  /** The item's author, who removes any comment on it. */
  readonly owner: string
  readonly viewer: string | null
  readonly hearts: number
  readonly hearted: boolean
  readonly total: number
  readonly comments: readonly CommentView[]
  readonly more: boolean
}

/** The reasons of a Denúncia, as the engine names them, with the site's words. */
export const FLAG_REASON_LABELS = {
  spam: 'Spam',
  harassment: 'Assédio',
  hate: 'Discurso de ódio',
  sexual: 'Conteúdo sexual',
  spoiler: 'Spoiler sem aviso',
  copyright: 'Direito autoral',
  other: 'Outro',
} as const

export type FlagReasonView = keyof typeof FLAG_REASON_LABELS

/** What a phone may do from Você, Amigos and Listas, and what each takes: the same engine operations the site's forms
 * run, as her Conta. */
export type SocialActions = {
  seguir: { handle: string; on: boolean }
  /** Her Convite de amizade (#3201), made when she has none; `open` opens her
   * Perfil first, which a paired TV may not. */
  'convite-criar': { open: boolean }
  'convite-cancelar': Record<string, never>
  curtir: { target: string; on: boolean }
  comentar: { target: string; text: string; spoiler?: boolean }
  'comentario-editar': { id: string; text: string; spoiler: boolean }
  'comentario-ocultar': { id: string; reason: FlagReasonView }
  'comentario-apagar': { id: string }
  /** `film`: the title it starts with. */
  'lista-criar': { title: string; film?: string }
  'lista-salvar': {
    id: string
    title: string
    description: string | null
    ranked: boolean
    visibility: 'public' | 'private'
    items: { film: string; note: string | null }[]
  }
  'lista-excluir': { id: string }
  'lista-copiar': { id: string }
  denunciar: { target: string; reason: FlagReasonView; text?: string }
  bloquear: { handle: string }
  /** Her Favoritos (#3197): the whole list, in its new order. */
  favoritos: { films: readonly string[] }
  /** Edits or removes an entry of her Diário (#2983). */
  diario: DiaryPost
}

export type SocialAction = keyof SocialActions

/** What an action answers: done (a new Lista's id when it made one), or the engine's refusal code. */
export type SocialActionResult =
  | {
      ok: true
      id?: string
      warning?: DiaryDone['warning']
      invite?: FriendInviteView
    }
  | { error: string }

export function seriesLabel(item: HistorySeries) {
  if (item.rating === null) return item.title
  return (
    item.title +
    ' · ' +
    (item.derived ? DERIVED_RATING : 'Nota da série') +
    ' · ' +
    starsLabel(item.rating)
  )
}
export function seasonLabel(group: HistorySeries['seasons'][number]) {
  const count = group.episodes.length
  return (
    (group.season === null ? 'Sem temporada' : 'Temporada ' + group.season) +
    ' · ' +
    count +
    (count === 1 ? ' episódio visto' : ' episódios vistos')
  )
}
export function episodeLabel(
  item: HistorySeries['seasons'][number]['episodes'][number],
) {
  return [
    item.code,
    item.title,
    item.date?.split('-').reverse().join('/') ?? 'Sem data',
    item.rating !== null && starsLabel(item.rating),
    item.source,
    !item.editable && 'Somente leitura',
  ]
    .filter(Boolean)
    .join(' · ')
}
