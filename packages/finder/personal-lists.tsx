import { editResult, storageFailed } from './edit-feedback'
import { listVersion, newList } from './edits'
import { CreateList, ListEditor } from './list-editor'
import { useCallback } from 'react'
import { Alert, Text, View } from 'react-native'
import { Choice, dangerLabel, label } from './access'
import { body } from './cinema'
import { BackLink, ListRow, PageTitle } from './page-parts'
import { listDetails, listSaveBody, listsWords } from './personal'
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
import type { ListJsonView, ListView } from './social-views'

// The Listas on the phone (#2110, #2155), as "Suas Listas" and the Lista page of the site: hers, which she makes,
// orders, opens to others and deletes here; another's, which she copies and hearts. Who may see what is the engine's.

/** The Listas of a Perfil as rows, on the phone and the TV; each opens the Lista. `owner` names whose they are, null
 * for hers. */
export function ListRows({
  open,
  lists,
  owner = null,
  preferred = false,
}: {
  open: (list: ListJsonView) => void
  lists: readonly ListJsonView[]
  owner?: string | null
  /** The TV's focus lands on the first one when the page opens. */
  preferred?: boolean
}) {
  if (lists.length === 0)
    return <Text className={body}>{listsWords(owner).empty}</Text>
  return (
    <>
      {lists.map((list, index) => (
        <ListRow
          key={list.id}
          title={list.title}
          detail={listDetails(list)}
          preferred={preferred && index === 0}
          onPress={() => open(list)}
        />
      ))}
    </>
  )
}

export function NewList({ nav, actor }: { nav: SocialNav; actor: string }) {
  return (
    <CreateList
      actor={actor}
      create={async (title) => {
        const made = await nav.account.edits(nav.me).save(newList(title))
        if (editResult(made) && made.listId)
          nav.go({ kind: 'list', id: made.listId, owner: nav.me })
      }}
    />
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
    Alert.alert(`Excluir "${list.title}"?`, 'A Lista sai para sempre.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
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
    ])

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

function OpenList({
  view,
  nav,
  reload,
  back,
  from,
}: {
  view: ListView
  nav: SocialNav
  reload: () => void
  back: () => void
  /** The page Voltar goes to. */
  from: string
}) {
  const { list } = view
  const owner = view.viewer === 'owner' && list.owner === nav.me
  return (
    <>
      <BackLink label={from} onPress={back} />
      <PageTitle>{list.title}</PageTitle>
      <Text className={body}>
        {owner ? listDetails(list) : `${view.name} · ${listDetails(list)}`}
      </Text>
      {!owner && list.description && (
        <Text className={body}>{list.description}</Text>
      )}
      {owner && <OwnerList view={view} nav={nav} back={back} reload={reload} />}
      {!owner && <CopyChoice view={view} nav={nav} />}
      {list.visibility === 'public' && (
        <ReactLine
          nav={nav}
          target={`list:${list.id}`}
          title={list.title}
          hearts={0}
          comments={0}
        />
      )}
      {!owner && list.items.length === 0 && (
        <Text className={body}>Esta Lista ainda não tem filmes.</Text>
      )}
      {!owner &&
        list.items.map((item, index) => (
          <View key={item.film} className={card}>
            <Cover
              film={item.film}
              title={item.title}
              poster={view.covers[item.film]}
            />
            <View className="flex-1 gap-1">
              <Text className={label}>
                {list.ranked ? `${index + 1}. ` : ''}
                {titled(item)}
              </Text>
              {item.note && <Text className={body}>{item.note}</Text>}
            </View>
          </View>
        ))}
    </>
  )
}

/** One Lista opened at its owner's Perfil. */
export function ListScreen({
  nav,
  id,
  owner,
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
    () => nav.account.list(id, owner),
    [nav.account, id, owner],
  )
  const { value, reload } = useRead(read)
  if (typeof value === 'object')
    return (
      <OpenList
        view={value}
        nav={nav}
        reload={reload}
        back={back}
        from={from}
      />
    )
  return (
    <>
      <BackLink label={from} onPress={back} />
      {value === 'busy' && <Busy />}
      {value === 'missing' && (
        <Failed>Esta Lista não existe mais ou deixou de ser pública.</Failed>
      )}
      {value === 'failed' && (
        <Failed>Não foi possível abrir a Lista. Tente de novo.</Failed>
      )}
    </>
  )
}
