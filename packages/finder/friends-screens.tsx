import { PartNotOpened } from './not-opened'
import { Tabs, TabsList, TabsTrigger } from './ui/tabs'
import { useCallback, useState, type ReactNode } from 'react'
import { Image, Platform, Pressable, Text, View } from 'react-native'
import { Choice, label } from './access'
import { asset } from './asset'
import { More } from './card-menu'
import { Artwork, body } from './cinema'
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
import { BLOCK_ROW } from './feed-words'
import { useColors } from './palette'
import { useWideRow } from './use-wide-row'
import { Dialog, DialogContent } from './ui/dialog'
import { FOLLOW_ROWS } from './you-words'
import type { FeedItemView, SocialPerson, WriteupView } from './social-views'

type BlockItem = Extract<FeedItemView, { kind: 'block' }>
type ListItem = Extract<FeedItemView, { kind: 'list' }>
type SingleItem = Exclude<FeedItemView, BlockItem>

// Amigos on a phone (#2111, #2155): Seguindo, her Feed, and the Resenhas, as the site shows them, with posters, the
// Curtidas and comments of each; whom she follows and "Encontrar pessoas" wait beside the title (#2987). A name opens that Perfil (Seguir, Denunciar, Bloquear), a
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
      <Text className={label}>{words}</Text>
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

/** A Lista's first films, in the places of a block's row: a tap on them
 * opens it, as its name does. */
function ListPosters({
  films,
  open,
}: {
  films: ListItem['list']['preview']
  open: () => void
}) {
  const wide = useWideRow()
  if (films.length === 0) return null
  return (
    <Pressable
      focusable={false}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      onPress={open}
      className="max-w-[560px] flex-row gap-3 pt-1"
    >
      {Array.from({ length: BLOCK_ROW }, (_, place) => {
        const film = films[place]
        return (
          <View key={place} className="flex-1">
            {film && (
              <Artwork
                film={{
                  id: film.film,
                  title: film.title,
                  poster: film.poster ?? null,
                }}
                lettering={wide || 'small'}
              />
            )}
          </View>
        )
      })}
    </Pressable>
  )
}

/** What opens an item, and what stands beside or under its words: the
 * film's poster, or the Lista's. */
function partsOf(item: SingleItem, nav: SocialNav) {
  if (item.kind !== 'list') {
    const { film, text, rating, spoiler } = item.watch
    const { openTitle } = nav
    return {
      text,
      rating,
      spoiler,
      open: openTitle && (() => openTitle(film)),
      cover: (
        <Cover film={film} title={item.watch.title} poster={item.poster} />
      ),
    }
  }
  const { id, preview, description } = item.list
  const open = () => nav.go({ kind: 'list', id, owner: item.person.handle })
  return {
    text: description,
    spoiler: false,
    open,
    posters: <ListPosters films={preview} open={open} />,
  }
}

function SingleCard({ item, nav }: { item: SingleItem; nav: SocialNav }) {
  const { posters, ...parts } = partsOf(item, nav)
  return (
    <EntryCard
      headline={
        <PersonLine nav={nav} person={item.person} words={feedHeadline(item)} />
      }
      title={itemTitle(item)}
      details={feedDetails(item)}
      {...parts}
    >
      {posters}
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
  feed: 'Seu Feed está vazio. Encontre alguém e siga: o que quem você segue viu e as Listas públicas dela aparecem aqui.',
  writeups:
    'Nenhuma Resenha pública ainda. Quando alguém com Perfil público escreve o que achou de um filme, aparece aqui.',
}

function TabList<T>({
  tab,
  read,
  render,
  empty,
}: {
  tab: Tab
  /** What the empty list offers, under its words. */
  empty?: ReactNode
  read: (before?: string | null) => Promise<Page<T>>
  render: (item: T, index: number) => ReactNode
}) {
  const list = usePages(read)
  const { pages } = list
  return (
    <>
      {pages?.items.length === 0 && (
        <>
          <Text className={body}>{EMPTY[tab]}</Text>
          {empty}
        </>
      )}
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
        <PartNotOpened again={reload}>A busca não abriu.</PartNotOpened>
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

/** The title, and beside it whom she follows and the search for another,
 * out of the Feed's way as on the site. */
function FriendsHead({
  nav,
  searching,
  search,
}: {
  nav: SocialNav
  searching: boolean
  search: () => void
}) {
  const colors = useColors()
  const [open, setOpen] = useState(false)
  return (
    <>
      <View className="flex-row items-center gap-2">
        <View className="flex-1 gap-1">
          <PageTitle>Amigos</PageTitle>
          {/* A device many share says whose. */}
          {nav.paired && <Text className={body}>{nav.actor}</Text>}
        </View>
        <Choice
          quiet
          accessibilityLabel="Mais em Amigos"
          expanded={open}
          onPress={() => setOpen(true)}
        >
          <More bare />
        </Choice>
        {/* The glyph, not its target, ends on the margin. */}
        <View className="-mr-[9px]">
          <Choice
            quiet
            accessibilityLabel="Buscar pessoas"
            expanded={searching}
            onPress={search}
          >
            <Image
              source={asset('search')}
              tintColor={colors.brandInk}
              className="size-6"
            />
          </Choice>
        </View>
      </View>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent side={Platform.isTV ? 'center' : 'bottom'}>
          <View className="gap-3 p-4">
            {(['following', 'followers'] as const).map((side, index) => (
              <ListRow
                key={side}
                title={FOLLOW_ROWS[side]}
                preferred={index === 0}
                onPress={() => {
                  setOpen(false)
                  nav.go({
                    kind: 'follows',
                    handle: nav.me,
                    name: nav.actor,
                    side,
                  })
                }}
              />
            ))}
          </View>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** Amigos: Seguindo (her Feed) or the Resenhas; the search opens over them, and under a Feed with nothing yet. */
export function FriendsSection({ nav }: { nav: SocialNav }) {
  const [tab, setTab] = useState<Tab>('feed')
  const [searching, setSearching] = useState(false)
  return (
    <>
      <FriendsHead
        nav={nav}
        searching={searching}
        search={() => setSearching(!searching)}
      />
      {searching && <FindPeople nav={nav} />}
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
          empty={!searching && <FindPeople nav={nav} />}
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
