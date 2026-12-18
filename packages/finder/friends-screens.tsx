import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { Choice, label, link } from './access'
import { Artwork, body, heading, surface, alert } from './cinema'
import { theme } from './theme'
import {
  appendPage,
  feedDetails,
  feedHeadline,
  heartWords,
  writeupDetails,
  type FeedItemView,
  type PersonalClient,
  type WriteupView,
} from './personal'
import type { SocialPerson } from './social-views'

/** A poster beside a card of the Entrada pessoal: the film's, or none. */
export type CardPoster = { film: string; title: string; poster: string | null }

/** A card of the Entrada pessoal: the poster, a title, the line under it,
 * and what she wrote, the spoiler folded until asked; `actions` under it
 * (Curtir, whose Perfil). */
export function EntryCard({
  headline,
  title,
  details,
  text,
  spoiler,
  poster,
  actions,
}: {
  headline?: string
  title: string
  details: string
  text: string | null
  spoiler: boolean
  poster?: CardPoster | null
  actions?: ReactNode
}) {
  const [shown, setShown] = useState(false)
  return (
    <View
      style={{
        flexDirection: 'row',
        gap: 12,
        padding: 12,
        borderRadius: theme.radius.md,
        backgroundColor: surface,
      }}
    >
      {poster && (
        <View style={{ width: 64 }}>
          <Artwork
            film={{
              id: poster.film,
              title: poster.title,
              poster: poster.poster,
            }}
          />
        </View>
      )}
      <View style={{ flex: 1, gap: 4 }}>
        {headline && <Text className={body}>{headline}</Text>}
        <Text className={label}>{title}</Text>
        {details !== '' && <Text className={body}>{details}</Text>}
        {text && (!spoiler || shown) && <Text className={body}>{text}</Text>}
        {text && spoiler && !shown && (
          <Choice quiet onPress={() => setShown(true)}>
            <Text className={label}>Mostrar spoiler</Text>
          </Choice>
        )}
        {actions}
      </View>
    </View>
  )
}

const titled = (film: { title: string; year: number | null }) =>
  film.year ? `${film.title} (${film.year})` : film.title

/** The titles an item is about: the film, an import day's first two, or the Lista's own title. */
function itemTitle(item: FeedItemView) {
  switch (item.kind) {
    case 'imports': {
      const titles = item.watches.map(titled)
      return titles.length <= 2
        ? titles.join(' e ')
        : `${titles.slice(0, 2).join(', ')} e mais ${titles.length - 2}`
    }
    case 'list':
      return item.list.preview.map(titled).join(', ') || item.list.title
    default:
      return titled(item.watch)
  }
}

/** The film an item's poster shows: its watch's, an import day's or a
 * Lista's first. */
function posterOf(item: FeedItemView): CardPoster | null {
  const film =
    item.kind === 'imports'
      ? item.watches[0]
      : item.kind === 'list'
        ? item.list.preview[0]
        : item.watch
  return film
    ? { film: film.film, title: film.title, poster: item.poster }
    : null
}

/** What a Curtida names on an item. */
const targetOf = (item: FeedItemView) =>
  item.kind === 'list'
    ? `list:${item.list.id}`
    : item.kind === 'imports'
      ? item.target
      : item.watch.target

/** Curtir, as the site's item page: her Curtida on someone else's item,
 * taken back by pressing again. Her own item has none. */
export function HeartButton({
  account,
  target,
  hearted,
}: {
  account: PersonalClient
  target: string
  hearted: boolean
}) {
  const [on, setOn] = useState(hearted)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  async function toggle() {
    setState('busy')
    try {
      await account.heart(target, !on)
      setOn(!on)
      setState('idle')
    } catch {
      setState('failed')
    }
  }
  return (
    <>
      <Choice
        quiet
        selected={on}
        onPress={() => void (state === 'busy' ? undefined : toggle())}
      >
        <Text className={label}>
          {state === 'busy' ? 'Enviando…' : heartWords(on)}
        </Text>
      </Choice>
      {state === 'failed' && (
        <Text accessibilityRole="alert" className={alert}>
          Não deu para curtir. Tente de novo.
        </Text>
      )}
    </>
  )
}

/** Under an item of someone else: Curtir, and the way to her Perfil. */
function ItemActions({
  account,
  item,
  me,
  openProfile,
}: {
  account: PersonalClient
  item: FeedItemView
  me: string
  openProfile: (person: SocialPerson) => void
}) {
  if (item.person.handle === me) return null
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {item.counts && (
        <HeartButton
          account={account}
          target={targetOf(item)}
          hearted={item.counts.hearted === true}
        />
      )}
      <Choice quiet onPress={() => openProfile(item.person)}>
        <Text className={link}>Perfil de {item.person.name}</Text>
      </Choice>
    </View>
  )
}

type Friends = {
  account: PersonalClient
  me: string
  openProfile: (person: SocialPerson) => void
}

function FeedCard({ item, ...friends }: Friends & { item: FeedItemView }) {
  const watch =
    item.kind === 'watch' || item.kind === 'session' ? item.watch : null
  return (
    <EntryCard
      headline={feedHeadline(item)}
      title={itemTitle(item)}
      details={feedDetails(item)}
      text={
        watch?.text ?? (item.kind === 'list' ? item.list.description : null)
      }
      spoiler={watch?.spoiler ?? false}
      poster={posterOf(item)}
      actions={<ItemActions item={item} {...friends} />}
    />
  )
}

function WriteupCard({
  writeup,
  ...friends
}: Friends & { writeup: WriteupView }) {
  return (
    <EntryCard
      title={titled(writeup.watch)}
      details={writeupDetails(writeup)}
      text={writeup.watch.text}
      spoiler={writeup.watch.spoiler}
      poster={posterOf(writeup)}
      actions={<ItemActions item={writeup} {...friends} />}
    />
  )
}

type Tab = 'feed' | 'writeups'
type Page<T> = { items: readonly T[]; next: string | null }

const EMPTY: Record<Tab, string> = {
  feed: 'Seu Feed está vazio. Siga alguém pelo Perfil: o que quem você segue viu e as Listas públicas dela aparecem aqui.',
  writeups:
    'Nenhuma Resenha pública ainda. Quando alguém com Perfil público escreve o que achou de um filme, aparece aqui.',
}

/** One tab's pages, read through her Conta: the first on open, the next on "Carregar mais". */
function usePages<T>(read: (before?: string | null) => Promise<Page<T>>) {
  const [pages, setPages] = useState<Page<T> | null>(null)
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed'>('busy')
  // The tab is keyed, so a new tab starts from no page and 'busy'.
  const fetchPage = useCallback(
    (shown: Page<T> | null) =>
      read(shown?.next).then(
        (page) => {
          setPages(appendPage(shown, page))
          setStatus('idle')
        },
        () => setStatus('failed'),
      ),
    [read],
  )
  useEffect(() => {
    void fetchPage(null)
  }, [fetchPage])
  const more = () => {
    setStatus('busy')
    void fetchPage(pages)
  }
  return { pages, status, more }
}

function TabList<T>({
  tab,
  read,
  render,
}: {
  tab: Tab
  read: (before?: string | null) => Promise<Page<T>>
  render: (item: T, index: number) => ReactNode
}) {
  const { pages, status, more } = usePages(read)
  return (
    <>
      {pages?.items.length === 0 && <Text className={body}>{EMPTY[tab]}</Text>}
      {pages?.items.map(render)}
      {status === 'busy' && (
        <View
          accessibilityState={{ busy: true }}
          style={{ height: 96, backgroundColor: surface, borderRadius: 8 }}
        />
      )}
      {status === 'failed' && (
        <Text accessibilityRole="alert" className={alert}>
          Não deu para trazer mais.
        </Text>
      )}
      {status !== 'busy' && (pages === null || pages.next) && (
        <Choice onPress={more}>
          <Text className={label}>
            {status === 'failed' ? 'Tentar de novo' : 'Carregar mais'}
          </Text>
        </Choice>
      )}
    </>
  )
}

/** Amigos on a phone (#2111, #2155): Seguindo, her Feed, and the Resenhas,
 * as the site shows them, with posters and Curtir; each item opens the
 * Perfil of whoever it is about. The engine decides what she sees (who she
 * follows, Bloqueio, Oculto, `canSee`). */
export function FriendsSection(friends: Friends) {
  const [tab, setTab] = useState<Tab>('feed')
  return (
    <>
      <Text accessibilityRole="header" className={heading}>
        Amigos
      </Text>
      <View
        accessibilityRole="tablist"
        style={{ flexDirection: 'row', gap: 8 }}
      >
        <Choice selected={tab === 'feed'} onPress={() => setTab('feed')}>
          <Text className={label}>Seguindo</Text>
        </Choice>
        <Choice
          selected={tab === 'writeups'}
          onPress={() => setTab('writeups')}
        >
          <Text className={label}>Resenhas</Text>
        </Choice>
      </View>
      {tab === 'feed' ? (
        <TabList
          key="feed"
          tab="feed"
          read={friends.account.feed}
          render={(item, index) => (
            <FeedCard key={`${item.at}-${index}`} item={item} {...friends} />
          )}
        />
      ) : (
        <TabList
          key="writeups"
          tab="writeups"
          read={friends.account.writeups}
          render={(writeup, index) => (
            <WriteupCard
              key={`${writeup.watch.film}-${index}`}
              writeup={writeup}
              {...friends}
            />
          )}
        />
      )}
    </>
  )
}
