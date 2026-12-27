import { useEffect, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { shortDate } from './dates'
import { reportFailure } from './failure-report'
import { FEED_ITEM } from './feed-words'
import type { EpisodeComment, PersonalClient } from './personal'
import { ask } from './question'
import { Failed, Field, FlagChoices, useAct } from './social-parts'
import { FLAG_REASON_LABELS, type FlagReasonView } from './social-views'
import { Button } from './ui/button'
import { Dialog, DialogContent } from './ui/dialog'
import { Text } from './ui/text'
import { PageFrameContext } from './use-landing'

type Props = {
  account: PersonalClient
  viewer: string
  television: boolean
  code: string
  target: string
}

export function ConversationButton(props: Props) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button focusable onPress={() => setOpen(true)}>
        <Text>Comentários</Text>
      </Button>
      {open && <EpisodeComments {...props} close={() => setOpen(false)} />}
    </>
  )
}

type Actions = { account: PersonalClient; refresh: () => void }

function Composer({
  account,
  refresh,
  target,
  said,
  cancel,
}: Actions & {
  target: string
  said?: EpisodeComment
  cancel?: () => void
}) {
  const [text, write] = useState(said?.text ?? '')
  const [spoiler, mark] = useState(!!said?.spoiler)
  const [busy, wait] = useState(false)
  const act = useAct(account)
  async function save() {
    if (busy) return
    wait(true)
    const done = said
      ? await act.run('comentario-editar', { id: said.id, text, spoiler })
      : await act.run('comentar', { target, text, spoiler })
    wait(false)
    if (!done) return
    write('')
    mark(false)
    cancel?.()
    refresh()
  }
  return (
    <View className="gap-2">
      <Field
        title={said ? 'Editar comentário' : 'Seu comentário'}
        value={text}
        change={write}
        limit={2000}
        multiline
      />
      <Button
        accessibilityRole="checkbox"
        accessibilityState={{ checked: spoiler }}
        selected={spoiler}
        onPress={() => mark(!spoiler)}
      >
        <Text>{spoiler ? '✓ Tem spoiler' : 'Tem spoiler'}</Text>
      </Button>
      {act.failed && <Failed>{act.failed}</Failed>}
      <Button
        variant="primary"
        disabled={busy || !text.trim()}
        onPress={() => void save()}
      >
        <Text>{said ? 'Salvar' : 'Comentar'}</Text>
      </Button>
      {cancel && (
        <Button onPress={cancel}>
          <Text>Cancelar</Text>
        </Button>
      )}
    </View>
  )
}

function Reply({
  account,
  refresh,
  said,
  mine,
  admin,
  television,
}: Actions & {
  said: EpisodeComment
  mine: boolean
  admin: boolean
  television: boolean
}) {
  const [revealed, show] = useState(false)
  const [mode, choose] = useState<'edit' | 'flag' | 'hide'>()
  const act = useAct(account)
  const target = 'comment:' + said.id
  const { id, hearted } = said
  const close = () => choose(undefined)
  const done = (result: unknown) => {
    if (result) {
      close()
      refresh()
    }
  }
  const remove = () =>
    ask({
      title: 'Apagar seu comentário?',
      text: 'Não dá para desfazer.',
      answers: [
        {
          text: 'Apagar',
          danger: true,
          onPress: () => void act.run('comentario-apagar', { id }).then(done),
        },
      ],
    })
  if (mode === 'edit')
    return (
      <Composer
        account={account}
        target={target}
        said={said}
        refresh={refresh}
        cancel={close}
      />
    )
  return (
    <View className="gap-2 border-t border-line pt-3">
      <Text className="text-title-s">
        {said.name} · {shortDate(said.written)}
        {said.edited ? ' · editado' : ''}
      </Text>
      {said.hidden && (
        <Failed>Oculto pela moderação · {said.hidden.reason}</Failed>
      )}
      {said.spoiler && !revealed ? (
        <Button focusable onPress={() => show(true)}>
          <Text>Mostrar spoiler</Text>
        </Button>
      ) : (
        <View focusable={television}>
          <Text className="text-body-m">{said.text}</Text>
        </View>
      )}
      <Text className="text-caption">{FEED_ITEM.hearts(said.hearts ?? 0)}</Text>
      {!television && (
        <View className="flex-row flex-wrap gap-2">
          {mine ? (
            <>
              <Button onPress={() => choose('edit')}>
                <Text>Editar</Text>
              </Button>
              <Button onPress={remove}>
                <Text>Apagar</Text>
              </Button>
            </>
          ) : (
            <>
              <Button
                onPress={() =>
                  void act.run('curtir', { target, on: !hearted }).then(done)
                }
              >
                <Text>{hearted ? 'Descurtir' : 'Curtir'}</Text>
              </Button>
              <Button onPress={() => choose('flag')}>
                <Text>Denunciar</Text>
              </Button>
              {admin && !said.hidden && (
                <Button onPress={() => choose('hide')}>
                  <Text>Ocultar</Text>
                </Button>
              )}
            </>
          )}
        </View>
      )}
      {mode === 'flag' && (
        <FlagChoices target={target} act={act} done={close} />
      )}
      {mode === 'hide' && (
        <>
          <Text>Por que ocultar?</Text>
          {(Object.keys(FLAG_REASON_LABELS) as FlagReasonView[]).map(
            (reason) => (
              <Button
                key={reason}
                onPress={() =>
                  void act.run('comentario-ocultar', { id, reason }).then(done)
                }
              >
                <Text>{FLAG_REASON_LABELS[reason]}</Text>
              </Button>
            ),
          )}
        </>
      )}
      {mode && (
        <Button onPress={close}>
          <Text>Cancelar</Text>
        </Button>
      )}
      {act.failed && <Failed>{act.failed}</Failed>}
    </View>
  )
}

type Page = Awaited<ReturnType<PersonalClient['conversation']>>

export function EpisodeComments({
  account,
  viewer,
  television,
  code,
  target,
  close,
}: Props & { close: () => void }) {
  const [page, setPage] = useState<Page>()
  const [loading, load] = useState(true)
  const [failed, fail] = useState(false)
  const [query, setQuery] = useState({ reveal: false, number: 1 })
  const refresh = () => {
    fail(false)
    load(true)
    setQuery({ ...query, number: 1 })
  }
  useEffect(() => {
    let current = true
    void account.conversation(target, query.reveal, query.number).then(
      (result) => {
        if (!current) return
        load(false)
        setPage((previous) =>
          previous && query.number > 1 && (result.watched || query.reveal)
            ? {
                ...result,
                comments: [...previous.comments, ...result.comments],
              }
            : result,
        )
      },
      (error: unknown) => {
        reportFailure({ operation: 'page', error }, [viewer])
        if (current) fail(true)
      },
    )
    return () => {
      current = false
    }
  }, [account, query, target, viewer])
  return (
    <Dialog open onOpenChange={(open) => open || close()}>
      <DialogContent
        side={television ? 'center' : 'bottom'}
        className={television ? 'max-w-3xl' : undefined}
      >
        <PageFrameContext value={null}>
          <ScrollView
            className="grow-0"
            keyboardShouldPersistTaps="handled"
            contentContainerClassName="gap-3 p-4"
          >
            <Text accessibilityRole="header" className="text-title-m">
              Comentários · {code}
            </Text>
            {failed ? (
              <>
                <Failed>Não foi possível abrir os comentários.</Failed>
                <Button focusable onPress={refresh}>
                  <Text>Tentar de novo</Text>
                </Button>
              </>
            ) : !page ? (
              <Text>Carregando…</Text>
            ) : (
              <>
                <Text>{FEED_ITEM.comments(page.total)}</Text>
                {!page.watched && !query.reveal ? (
                  <>
                    <Text>
                      Você ainda não viu este episódio. A conversa pode contar o
                      que acontece.
                    </Text>
                    <Button
                      focusable
                      hasTVPreferredFocus={television}
                      onPress={() => {
                        setPage(undefined)
                        setQuery({ reveal: true, number: 1 })
                      }}
                    >
                      <Text>Mostrar mesmo assim</Text>
                    </Button>
                  </>
                ) : (
                  <>
                    {television && (
                      <Text>
                        Para escrever no celular, abra a série, toque em ⋯ no
                        episódio {code} e escolha Comentários.
                      </Text>
                    )}
                    {page.comments.map((said) => (
                      <Reply
                        key={said.id}
                        account={account}
                        said={said}
                        mine={viewer === said.author}
                        admin={page.admin}
                        refresh={refresh}
                        television={television}
                      />
                    ))}
                    {page.more && (
                      <Button
                        focusable
                        disabled={loading}
                        onPress={() => {
                          load(true)
                          setQuery({ ...query, number: query.number + 1 })
                        }}
                      >
                        <Text>Mais comentários</Text>
                      </Button>
                    )}
                    {!television && (
                      <Composer
                        account={account}
                        target={target}
                        refresh={refresh}
                      />
                    )}
                  </>
                )}
              </>
            )}
            <Button focusable variant="quiet" onPress={close}>
              <Text>Fechar</Text>
            </Button>
          </ScrollView>
        </PageFrameContext>
      </DialogContent>
    </Dialog>
  )
}
