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
import { FIND_PEOPLE } from './find-people'
import { FeedSuggestions } from './find-people-screen'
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
// Curtidas and comments of each; whom she follows and Adicionar (`find-people-screen.tsx`) wait beside the title (#2987, #3200). A name opens that Perfil (Seguir, Denunciar, Bloquear), a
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
  feed: 'Seu Feed está vazio. Use Adicionar para achar alguém e seguir: o que quem você segue viu e as Listas públicas dela aparecem aqui.',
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

/** The title, and beside it whom she follows and Adicionar (#3200), as on
 * the site. */
function FriendsHead({ nav }: { nav: SocialNav }) {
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
        <Choice
          accessibilityLabel={FIND_PEOPLE.add}
          onPress={() => nav.go({ kind: 'people' })}
        >
          <Text className={label}>+ {FIND_PEOPLE.add}</Text>
        </Choice>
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

/** Amigos: Seguindo (her Feed), under whom to follow while she follows few, or the Resenhas. */
export function FriendsSection({ nav }: { nav: SocialNav }) {
  const [tab, setTab] = useState<Tab>('feed')
  /** Each follow from the suggestions reads the Feed again. */
  const [follows, setFollows] = useState(0)
  return (
    <>
      <FriendsHead nav={nav} />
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
        <>
          <FeedSuggestions
            nav={nav}
            onFollow={() => setFollows((n) => n + 1)}
          />
          <TabList
            key={`feed-${follows}`}
            tab="feed"
            read={nav.account.feed}
            render={(item, index) => (
              <FeedCard key={`${item.at}-${index}`} item={item} nav={nav} />
            )}
          />
        </>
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
