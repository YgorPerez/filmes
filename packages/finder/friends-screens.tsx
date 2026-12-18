import { useCallback, useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { body, heading, surface, alert } from './cinema'
import { theme } from './theme'
import {
  appendPage,
  feedDetails,
  feedHeadline,
  listsOwner,
  writeupDetails,
  type PersonalClient,
  type PersonalFeedItem,
  type PersonalLists,
  type PersonalWriteup,
} from './personal'
import { PersonalListsSection } from './personal-lists'

/** A card of the Entrada pessoal: a title, the line under it, and what she wrote, the spoiler folded until asked. */
export function EntryCard({
  headline,
  title,
  details,
  text,
  spoiler,
}: {
  headline?: string
  title: string
  details: string
  text: string | null
  spoiler: boolean
}) {
  const [shown, setShown] = useState(false)
  return (
    <View
      style={{
        gap: 4,
        padding: 12,
        borderRadius: theme.radius.md,
        backgroundColor: surface,
      }}
    >
      {headline && <Text className={body}>{headline}</Text>}
      <Text className={label}>{title}</Text>
      {details !== '' && <Text className={body}>{details}</Text>}
      {text && (!spoiler || shown) && <Text className={body}>{text}</Text>}
      {text && spoiler && !shown && (
        <Choice quiet onPress={() => setShown(true)}>
          <Text className={label}>Mostrar spoiler</Text>
        </Choice>
      )}
    </View>
  )
}

const titled = (film: { title: string; year: number | null }) =>
  film.year ? `${film.title} (${film.year})` : film.title

/** The titles an item is about: the film, an import day's first two, or the Lista's own title. */
function itemTitle(item: PersonalFeedItem) {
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

type Author = { handle: string; name: string }

function FeedCard({
  item,
  openLists,
}: {
  item: PersonalFeedItem
  openLists: (author: Author) => void
}) {
  const watch =
    item.kind === 'watch' || item.kind === 'session' ? item.watch : null
  const author = listsOwner(item)
  return (
    <>
      <EntryCard
        headline={feedHeadline(item)}
        title={itemTitle(item)}
        details={feedDetails(item)}
        text={
          watch?.text ?? (item.kind === 'list' ? item.list.description : null)
        }
        spoiler={watch?.spoiler ?? false}
      />
      {author && (
        <Choice quiet onPress={() => openLists(author)}>
          <Text className={label}>{author.action}</Text>
        </Choice>
      )}
    </>
  )
}

/** The public Listas of someone from her Feed (#2110), through `?de=`: what she may see is the engine's. */
function AuthorLists({
  account,
  author,
  close,
}: {
  account: PersonalClient
  author: Author
  close: () => void
}) {
  const [lists, setLists] = useState<PersonalLists | 'busy' | 'failed'>('busy')
  useEffect(() => {
    void account.lists(author.handle).then(setLists, () => setLists('failed'))
  }, [account, author.handle])
  return (
    <>
      <Choice quiet onPress={close}>
        <Text className={label}>Voltar a Amigos</Text>
      </Choice>
      {lists === 'busy' && (
        <View
          accessibilityState={{ busy: true }}
          style={{ height: 96, backgroundColor: surface, borderRadius: 8 }}
        />
      )}
      {lists === 'failed' && (
        <Text accessibilityRole="alert" className={alert}>
          Não foi possível abrir as Listas de {author.name}.
        </Text>
      )}
      {typeof lists === 'object' && (
        <PersonalListsSection
          account={account}
          lists={lists}
          owner={author.name}
        />
      )}
    </>
  )
}

function WriteupCard({ writeup }: { writeup: PersonalWriteup }) {
  return (
    <EntryCard
      title={titled(writeup)}
      details={writeupDetails(writeup)}
      text={writeup.text}
      spoiler={writeup.spoiler}
    />
  )
}

type Tab = 'feed' | 'writeups'
type Page<T> = { items: T[]; next: string | null }

const EMPTY: Record<Tab, string> = {
  feed: 'Seu Feed está vazio. Siga alguém pelo Perfil no site: o que quem você segue viu e as Listas públicas dela aparecem aqui.',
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
  render: (item: T, index: number) => React.ReactNode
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

/** Amigos on a phone (#2111): Seguindo, her Feed, and the Resenhas, as the site shows them; a Feed item about a Lista
 * opens the public Listas of whoever made it (#2110). The engine decides what she sees (who she follows, Bloqueio,
 * Oculto, `canSee`); following someone stays on the site. */
export function FriendsSection({ account }: { account: PersonalClient }) {
  const [tab, setTab] = useState<Tab>('feed')
  const [author, setAuthor] = useState<Author | null>(null)
  if (author)
    return (
      <AuthorLists
        account={account}
        author={author}
        close={() => setAuthor(null)}
      />
    )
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
          read={account.feed}
          render={(item, index) => (
            <FeedCard
              key={`${item.at}-${index}`}
              item={item}
              openLists={setAuthor}
            />
          )}
        />
      ) : (
        <TabList
          key="writeups"
          tab="writeups"
          read={account.writeups}
          render={(writeup, index) => (
            <WriteupCard key={`${writeup.film}-${index}`} writeup={writeup} />
          )}
        />
      )}
    </>
  )
}
