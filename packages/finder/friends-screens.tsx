import { Tabs, TabsList, TabsTrigger } from './ui/tabs'
import { useCallback, useState, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { Choice, label, link } from './access'
import { body } from './cinema'
import { cn } from './cn'
import { ListRow, PageTitle } from './page-parts'
import {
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
  HeartLine,
  PagesFoot,
  titled,
  usePages,
  useRead,
  type Page,
  type SocialNav,
} from './social-parts'
import { BlockRow, blockWhen } from './feed-block'
import { FOLLOW_ROWS } from './you-words'
import type { FeedItemView, SocialPerson, WriteupView } from './social-views'

type BlockItem = Extract<FeedItemView, { kind: 'block' }>
type SingleItem = Exclude<FeedItemView, BlockItem>

// Amigos on a phone (#2111, #2155): Seguindo, her Feed, and the Resenhas, as the site shows them, with posters, the
// Curtidas and comments of each, and "Encontrar pessoas". A name opens that Perfil (Seguir, Denunciar, Bloquear), a
// Lista item opens the Lista. The engine decides what she sees (who she follows, Bloqueio, Oculto, `canSee`).

/** What an item is about: the film, or the Lista's own title. */
const itemTitle = (item: SingleItem) =>
  item.kind === 'list' ? item.list.title : titled(item.watch)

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

/** What one Pessoa saw close together (#2960): who and when over a row of posters. */
function BlockCard({ item, nav }: { item: BlockItem; nav: SocialNav }) {
  const words = feedHeadline(item)
  return (
    <View className="rounded-md bg-sunken p-3">
      <PersonLine nav={nav} person={item.person} words={words} />
      <Text className={cn(body, '-mt-2 pb-1')}>{blockWhen(item)}</Text>
      <BlockRow
        block={item}
        nav={nav}
        open={() => nav.go({ kind: 'block', person: item.person, block: item })}
      />
      <HeartLine
        nav={nav}
        target={item.target}
        title={words}
        counts={item.counts}
      />
    </View>
  )
}

function FeedCard({ item, nav }: { item: FeedItemView; nav: SocialNav }) {
  return item.kind === 'block' ? (
    <BlockCard item={item} nav={nav} />
  ) : (
    <SingleCard item={item} nav={nav} />
  )
}

function SingleCard({ item, nav }: { item: SingleItem; nav: SocialNav }) {
  const watch = item.kind === 'list' ? null : item.watch
  const film =
    item.kind === 'list' ? item.list.preview[0]?.film : item.watch.film
  return (
    <EntryCard
      headline={
        <PersonLine nav={nav} person={item.person} words={feedHeadline(item)} />
      }
      title={itemTitle(item)}
      rating={watch?.rating}
      details={feedDetails(item)}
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
      <HeartLine
        nav={nav}
        target={feedTarget(item)}
        title={itemTitle(item)}
        counts={item.counts}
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
      <HeartLine
        nav={nav}
        target={watch.target}
        title={titled(watch)}
        counts={writeup.counts}
      />
    </EntryCard>
  )
}

type Tab = 'feed' | 'writeups'

const EMPTY: Record<Tab, string> = {
  feed: 'Seu Feed está vazio. Encontre alguém acima e siga: o que quem você segue viu e as Listas públicas dela aparecem aqui.',
  writeups:
    'Nenhuma Resenha pública ainda. Quando alguém com Perfil público escreve o que achou de um filme, aparece aqui.',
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
  const list = usePages(read)
  const { pages } = list
  return (
    <>
      {pages?.items.length === 0 && <Text className={body}>{EMPTY[tab]}</Text>}
      {pages?.items.map(render)}
      <PagesFoot list={list} />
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
