import { Tabs, TabsList, TabsTrigger } from './ui/tabs'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { Choice, label, link } from './access'
import { body } from './cinema'
import { ListRow, PageTitle } from './page-parts'
import {
  appendPage,
  countsText,
  feedDetails,
  feedHeadline,
  feedTarget,
  writeupDetails,
} from './personal'
import {
  Busy,
  Cover,
  EntryCard,
  Failed,
  Field,
  ReactLine,
  titled,
  useRead,
  type SocialNav,
} from './social-parts'
import { FOLLOW_ROWS } from './you-words'
import type { FeedItemView, SocialPerson, WriteupView } from './social-views'

// Amigos on a phone (#2111, #2155): Seguindo, her Feed, and the Resenhas, as the site shows them, with posters, the
// Curtidas and comments of each, and "Encontrar pessoas". A name opens that Perfil (Seguir, Denunciar, Bloquear), a
// Lista item opens the Lista. The engine decides what she sees (who she follows, Bloqueio, Oculto, `canSee`).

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
      return item.list.title
    default:
      return titled(item.watch)
  }
}

/** The headline, its name a link to that Perfil. */
function PersonLine({
  nav,
  person,
  words,
}: {
  nav: SocialNav
  person: SocialPerson
  words: string
}) {
  return (
    <Choice
      quiet
      onPress={() => nav.go({ kind: 'profile', handle: person.handle })}
    >
      <Text className={link}>{words}</Text>
    </Choice>
  )
}

function FeedCard({ item, nav }: { item: FeedItemView; nav: SocialNav }) {
  const watch =
    item.kind === 'watch' || item.kind === 'session' ? item.watch : null
  const film =
    watch?.film ??
    (item.kind === 'imports'
      ? item.watches[0]?.film
      : item.kind === 'list'
        ? item.list.preview[0]?.film
        : undefined)
  const counted = countsText(item.counts)
  return (
    <EntryCard
      headline={
        <PersonLine nav={nav} person={item.person} words={feedHeadline(item)} />
      }
      title={itemTitle(item)}
      rating={watch?.rating}
      details={[feedDetails(item), counted].filter(Boolean).join(' · ')}
      text={
        watch?.text ?? (item.kind === 'list' ? item.list.description : null)
      }
      spoiler={watch?.spoiler ?? false}
      cover={
        film ? (
          <Cover film={film} title={itemTitle(item)} poster={item.poster} />
        ) : undefined
      }
    >
      {item.kind === 'list' && (
        <Choice
          quiet
          onPress={() =>
            nav.go({
              kind: 'list',
              id: item.list.id,
              owner: item.person.handle,
            })
          }
        >
          <Text className={link}>Abrir a Lista</Text>
        </Choice>
      )}
      <ReactLine
        nav={nav}
        target={feedTarget(item)}
        title={itemTitle(item)}
        hearts={item.counts?.hearts ?? 0}
        comments={item.counts?.comments ?? 0}
      />
    </EntryCard>
  )
}

function WriteupCard({
  writeup,
  nav,
}: {
  writeup: WriteupView
  nav: SocialNav
}) {
  const { watch } = writeup
  return (
    <EntryCard
      headline={
        writeup.popular ? (
          <Text className={body}>Popular da semana</Text>
        ) : undefined
      }
      title={titled(watch)}
      rating={watch.rating}
      details={writeupDetails(writeup)}
      text={watch.text}
      spoiler={watch.spoiler}
      cover={
        <Cover film={watch.film} title={watch.title} poster={writeup.poster} />
      }
    >
      <PersonLine
        nav={nav}
        person={writeup.person}
        words={`Perfil de ${writeup.person.name}`}
      />
      <ReactLine
        nav={nav}
        target={watch.target}
        title={titled(watch)}
        hearts={writeup.counts?.hearts ?? 0}
        comments={writeup.counts?.comments ?? 0}
      />
    </EntryCard>
  )
}

type Tab = 'feed' | 'writeups'
type Page<T> = { items: readonly T[]; next: string | null }

const EMPTY: Record<Tab, string> = {
  feed: 'Seu Feed está vazio. Encontre alguém acima e siga: o que quem você segue viu e as Listas públicas dela aparecem aqui.',
  writeups:
    'Nenhuma Resenha pública ainda. Quando alguém com Perfil público escreve o que achou de um filme, aparece aqui.',
}

/** One tab's pages, read through her Conta: the first on open, the next on "Carregar mais". */
function usePages<T>(read: (before?: string | null) => Promise<Page<T>>) {
  const [pages, setPages] = useState<Page<T> | null>(null)
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed'>('busy')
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
      {status === 'busy' && <Busy />}
      {status === 'failed' && <Failed>Não deu para trazer mais.</Failed>}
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

/** "Encontrar pessoas": the Perfis a name finds, or, without one, the ones she shares a Sessão or a Casa with. */
function FindPeople({ nav }: { nav: SocialNav }) {
  const [text, setText] = useState('')
  const [asked, setAsked] = useState('')
  const read = useCallback(
    () => nav.account.people(asked),
    [nav.account, asked],
  )
  const { value, reload } = useRead(read)
  const found =
    typeof value === 'object'
      ? asked.trim()
        ? value.results
        : value.suggestions
      : []
  return (
    <View style={{ gap: 8 }}>
      <Field
        title="Encontrar pessoas"
        value={text}
        change={setText}
        limit={64}
      />
      <Choice onPress={() => (text === asked ? reload() : setAsked(text))}>
        <Text className={label}>Buscar</Text>
      </Choice>
      {value === 'busy' && <Busy />}
      {value === 'failed' && (
        <Failed>A busca falhou. Tente buscar de novo.</Failed>
      )}
      {asked.trim() !== '' &&
        typeof value === 'object' &&
        found.length === 0 && (
          <Text className={body}>Ninguém com esse nome.</Text>
        )}
      {found.map((person) => (
        <ListRow
          key={person.handle}
          title={person.name}
          onPress={() => nav.go({ kind: 'profile', handle: person.handle })}
        />
      ))}
    </View>
  )
}

/** Amigos: Encontrar pessoas, then Seguindo (her Feed) or the Resenhas. */
export function FriendsSection({ nav }: { nav: SocialNav }) {
  const [tab, setTab] = useState<Tab>('feed')
  return (
    <>
      <PageTitle>Amigos</PageTitle>
      <Text className={body}>Agindo como {nav.actor}</Text>
      <View className="gap-2">
        {(['following', 'followers'] as const).map((side) => (
          <ListRow
            key={side}
            title={FOLLOW_ROWS[side]}
            onPress={() =>
              nav.go({
                kind: 'follows',
                handle: nav.me,
                name: nav.actor,
                side,
              })
            }
          />
        ))}
      </View>
      <FindPeople nav={nav} />
      <Tabs
        value={tab}
        onValueChange={(value) =>
          setTab(value === 'writeups' ? 'writeups' : 'feed')
        }
      >
        <TabsList className="flex-nowrap">
          <TabsTrigger value="feed">
            <Text className={label}>{tab === 'feed' ? '✓ ' : ''}Seguindo</Text>
          </TabsTrigger>
          <TabsTrigger value="writeups">
            <Text className={label}>
              {tab === 'writeups' ? '✓ ' : ''}Resenhas
            </Text>
          </TabsTrigger>
        </TabsList>
      </Tabs>
      {tab === 'feed' ? (
        <TabList
          key="feed"
          tab="feed"
          read={nav.account.feed}
          render={(item, index) => (
            <FeedCard key={`${item.at}-${index}`} item={item} nav={nav} />
          )}
        />
      ) : (
        <TabList
          key="writeups"
          tab="writeups"
          read={nav.account.writeups}
          render={(writeup, index) => (
            <WriteupCard
              key={`${writeup.watch.id}-${index}`}
              writeup={writeup}
              nav={nav}
            />
          )}
        />
      )}
    </>
  )
}
