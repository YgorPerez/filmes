import { kindsHeld } from '@filmes/engine/title-word'
import { NONE_OF_KINDS, ofKinds, type KindFields } from './kind-choices'
import { KindSeats } from './kind-seats'
import { NotOpened } from './not-opened'
import { editResult, storageFailed } from './edit-feedback'
import { listVersion, newList } from './edits'
import { ListEditor } from './list-editor'
import { NewListHead } from './new-list'
import { CARD_POSTERS, firstFilms, listDetails, NO_LISTS } from './list-card'
import { Button } from './ui/button'
import { useViewport } from './viewport-root'
import { useCallback, useState, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { Choice, dangerLabel, label } from './access'
import { Artwork, body } from './cinema'
import { cn } from './cn'
import { ask } from './question'
import { BackLink, PageTitle, ReadingRow, SectionTitle } from './page-parts'
import { listSaveBody } from './personal'
import { LISTS_OPEN, PROFILE_WORDS } from './profile-words'
import {
  Busy,
  Cover,
  Failed,
  ReactLine,
  card,
  titled,
  useAct,
  useRead,
  type SocialNav,
} from './social-parts'
import type { ListItemView, ListJsonView, ListView } from './social-views'

// The Listas on the phone (#2110, #2155), as "Suas Listas" and the Lista page of the site: hers, which she makes,
// orders, opens to others and deletes here; another's, which she copies and hearts. Who may see what is the engine's.

/** The Listas on a Perfil: the first as cards, the rest once asked. */
export function ProfileLists({
  lists,
  covers,
  open,
}: {
  lists: readonly ListJsonView[]
  covers?: Readonly<Record<string, string | null>>
  open: (list: ListJsonView) => void
}) {
  const [all, setAll] = useState(false)
  return (
    <View className="gap-group">
      <SectionTitle>Listas</SectionTitle>
      <ListCards
        lists={all ? lists : lists.slice(0, LISTS_OPEN)}
        covers={covers}
        open={open}
      />
      {!all && lists.length > LISTS_OPEN && (
        <View className="items-start">
          <Choice onPress={() => setAll(true)}>
            <Text className={label}>
              {PROFILE_WORDS.allLists(lists.length)}
            </Text>
          </Choice>
        </View>
      )}
    </View>
  )
}

/** Her Listas as cards (#2986): one a line on the phone, two on the TV. */
export function ListCards({
  lists,
  covers = {},
  open,
}: {
  lists: readonly ListJsonView[]
  covers?: Readonly<Record<string, string | null>>
  open: (list: ListJsonView) => void
}) {
  const columns = useViewport().width >= 560 ? 2 : 1
  const rows = Array.from(
    { length: Math.ceil(lists.length / columns) },
    (_, row) => lists.slice(row * columns, (row + 1) * columns),
  )
  return (
    <View className="gap-group">
      {rows.map((row) => (
        <View key={row[0]!.id} className="flex-row gap-group">
          {row.map((list) => (
            <ListCard
              key={list.id}
              list={list}
              covers={covers}
              open={() => open(list)}
            />
          ))}
          {row.length < columns && <View className="flex-1" />}
        </View>
      ))}
    </View>
  )
}

/** The posters of its first films side by side, then its name and how many it
 * has. The place of a film it does not have yet is bare card. */
function ListCard({
  list,
  covers,
  open,
}: {
  list: ListJsonView
  covers: Readonly<Record<string, string | null>>
  open: () => void
}) {
  const films = firstFilms(list)
  const details = listDetails(list)
  return (
    <Button
      size="card"
      focusable
      accessibilityLabel={`${list.title}, ${details}`}
      // The ring's 3px go back to the margin, as a row's do.
      className="m-[-3px] max-w-none flex-1 justify-start p-0"
      onPress={open}
    >
      <View className="flex-1 overflow-hidden rounded-[9px] border border-line bg-raised">
        <View className="flex-row gap-px">
          {Array.from({ length: CARD_POSTERS }, (_, place) => {
            const film = films[place]
            return film ? (
              <View key={place} className="flex-1">
                <Artwork
                  square
                  film={{
                    id: film.film,
                    title: film.title,
                    poster: covers[film.film] ?? null,
                  }}
                  lettering
                />
              </View>
            ) : (
              <View key={place} className="aspect-[2/3] flex-1" />
            )
          })}
        </View>
        <View className="gap-0.5 px-3 py-2.5">
          <Text className="text-title-s text-fg" numberOfLines={2}>
            {list.title}
          </Text>
          <Text className="text-body-m text-fg-2">{details}</Text>
        </View>
      </View>
    </Button>
  )
}

export function MyLists({
  nav,
  lists,
  covers,
}: {
  nav: SocialNav
  lists: readonly ListJsonView[]
  covers?: Readonly<Record<string, string | null>>
}) {
  return (
    <>
      <NewListHead
        title="Listas"
        television={false}
        empty={lists.length === 0 ? NO_LISTS : undefined}
        create={async (title) => {
          const made = await nav.account.edits(nav.me).save(newList(title))
          if (editResult(made) && made.listId)
            nav.go({ kind: 'list', id: made.listId, owner: nav.me })
        }}
      />
      <ListCards
        lists={lists}
        covers={covers}
        open={(list) =>
          nav.go({ kind: 'list', id: list.id, owner: list.owner })
        }
      />
    </>
  )
}

function OwnerList({
  view,
  nav,
  reload,
  back,
}: {
  view: ListView
  nav: SocialNav
  reload: () => void
  back: () => void
}) {
  const { list } = view
  const remove = () =>
    ask({
      title: `Excluir "${list.title}"?`,
      text: 'A Lista sai para sempre.',
      answers: [
        {
          text: 'Excluir',
          danger: true,
          onPress: () =>
            void nav.account
              .edits(nav.me)
              .save({
                operation: 'delete',
                list: listSaveBody(list),
                version: listVersion(list),
              })
              .then((done) => {
                if (editResult(done)) back()
              }, storageFailed),
        },
      ],
    })

  return (
    <>
      <ListEditor
        origin={nav.account.origin}
        view={view}
        search={nav.account.listFilms}
        save={async (body) => {
          const result = await nav.account
            .edits(nav.me)
            .save({ version: listVersion(list), list: body })
          if (!editResult(result)) throw new Error('Unconfirmed edit')
          reload()
        }}
      />
      <Choice danger onPress={remove}>
        <Text className={dangerLabel}>Excluir esta Lista</Text>
      </Choice>
    </>
  )
}
/** Another's Lista: "Copiar para mim", which opens her copy. */
function CopyChoice({ view, nav }: { view: ListView; nav: SocialNav }) {
  const act = useAct(nav.account)
  async function copy() {
    const made = await act.run('lista-copiar', { id: view.list.id })
    if (made?.id) nav.go({ kind: 'list', id: made.id, owner: nav.me })
  }
  return (
    <>
      <Choice onPress={() => void copy()}>
        <Text className={label}>Copiar para mim</Text>
      </Choice>
      {act.failed && <Failed>{act.failed}</Failed>}
    </>
  )
}

/** One Lista opened, on the phone and the TV: its owner finds the way to
 * edit it, anyone else the films. What a client offers over it (the editor,
 * the copy, the heart) comes in `actions`. */
export function ListPage({
  me,
  read,
  actions,
  back,
  from,
}: {
  /** Who edits her own Lista here; without it the page only reads. */
  me?: string
  read: () => Promise<ListView>
  actions?: (view: ListView, owner: boolean, reload: () => void) => ReactNode
  back: () => void
  /** The page Voltar goes to. */
  from: string
}) {
  const { value, reload, again } = useRead(read)
  const view = typeof value === 'object' ? value : undefined
  const owner = view?.viewer === 'owner' && view.list.owner === me
  if (value === 'failed') return <NotOpened again={again} />
  return (
    <>
      <BackLink label={from} onPress={back} />
      {value === 'busy' && <Busy />}
      {value === 'missing' && (
        <Failed>Esta Lista não existe mais ou deixou de ser pública.</Failed>
      )}
      {view && (
        <>
          <PageTitle>{view.list.title}</PageTitle>
          <Text className={body}>
            {(owner ? '' : `${view.name} · `) + listDetails(view.list)}
          </Text>
          {!owner && view.list.description && (
            <Text className={body}>{view.list.description}</Text>
          )}
          {actions?.(view, owner, reload)}
          {!owner && <ListFilms view={view} />}
        </>
      )}
    </>
  )
}

/** The titles of a Lista she only reads, cut by the kinds it has (#3189), each with its place in the whole; the TV's
 * remote stops on each. */
function ListFilms({ view: { list, covers } }: { view: ListView }) {
  const [kinds, setKinds] = useState<KindFields>({})
  if (list.items.length === 0)
    return <Text className={body}>Esta Lista ainda não tem títulos.</Text>
  const shown = ofKinds(list.items, kinds)
  return (
    <>
      <KindSeats kinds={kinds} held={kindsHeld(list.items)} go={setKinds} />
      {shown.length === 0 && <Text className={body}>{NONE_OF_KINDS}</Text>}
      {shown.map((item) => (
        <ListedTitle
          key={item.film}
          item={item}
          place={list.ranked ? list.items.indexOf(item) + 1 : null}
          poster={covers[item.film]}
        />
      ))}
    </>
  )
}

function ListedTitle({
  item,
  place,
  poster,
}: {
  item: ListItemView
  /** Its place in a numbered Lista. */
  place: number | null
  poster: string | null | undefined
}) {
  return (
    <ReadingRow accessible={false} className={cn(card, 'p-[9px]')}>
      <Cover film={item.film} title={item.title} poster={poster} />
      <View className="flex-1 gap-1">
        <Text className={label}>
          {place === null ? '' : `${place}. `}
          {titled(item)}
        </Text>
        {item.note && <Text className={body}>{item.note}</Text>}
      </View>
    </ReadingRow>
  )
}

/** One Lista opened at its owner's Perfil, on the phone. */
export function ListScreen({
  nav,
  id,
  owner: person,
  back,
  from,
}: {
  nav: SocialNav
  id: string
  owner: string
  back: () => void
  /** The page Voltar goes to. */
  from: string
}) {
  const read = useCallback(
    () => nav.account.list(id, person),
    [nav.account, id, person],
  )
  return (
    <ListPage
      me={nav.me}
      read={read}
      back={back}
      from={from}
      actions={(view, owner, reload) => (
        <>
          {owner ? (
            <OwnerList view={view} nav={nav} back={back} reload={reload} />
          ) : (
            <CopyChoice view={view} nav={nav} />
          )}
          {view.list.visibility === 'public' && (
            <ReactLine
              nav={nav}
              target={`list:${view.list.id}`}
              title={view.list.title}
              own={owner}
            />
          )}
        </>
      )}
    />
  )
}
