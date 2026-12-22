import optionsContract from './download-options.json' with { type: 'json' }
import { EstimateBar } from './estimate-bar'
import { useEffect, useState } from 'react'
import { useColors } from './palette'
import { Platform, ScrollView, Text, View } from 'react-native'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from './ui/alert-dialog'
import { Switch } from './ui/switch'
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group'
import { libraryGroups } from './client'
import type {
  Download,
  DownloadMode,
  DownloadOptions,
  finderClient,
} from './client'

import { Choice, label } from './access'
import { heading, body, alert } from './cinema'

function qualityLabel(quality: number) {
  return quality ? quality + 'p' : 'Padrão'
}
function Action({
  title,
  run,
  selected,
  short,
}: {
  title: string
  run: () => void
  selected?: boolean
  /** The word on the button when `title` stays only for the screen reader. */
  short?: string
}) {
  return (
    <Choice
      selected={selected}
      onPress={run}
      accessibilityLabel={short && title}
    >
      <Text className={label}>
        {selected && '✓ '}
        {short ?? title}
      </Text>
    </Choice>
  )
}

const waiting = new Map(Object.entries(optionsContract.waiting))

export function DownloadDestination({
  client,
  viewer,
  television = Platform.isTV,
}: {
  client: OptionsClient
  viewer?: string
  /** The device it names; a story says which. */
  television?: boolean
}) {
  const [space, setSpace] =
    useState<Awaited<ReturnType<OptionsClient['downloadSpace']>>>()
  useEffect(() => {
    let active = true
    void client.downloadSpace().then(
      (value) => {
        if (active) setSpace(value)
      },
      () => {
        if (active) setSpace('unsupported')
      },
    )
    return () => {
      active = false
    }
  }, [client])
  return (
    <View className="gap-1">
      <Text className={label}>
        {television ? 'Nesta TV' : 'Neste celular'} · Armazenamento interno
        {viewer && ' · ' + viewer}
      </Text>
      <Text className={body}>
        {space === undefined
          ? 'Consultando espaço…'
          : space === 'unsupported'
            ? 'Download local indisponível. Abra o Finder em um celular Android compatível.'
            : typeof space === 'number'
              ? Math.floor(space / 1000000).toLocaleString('pt-BR') +
                ' MB livres'
              : 'Até 1 MB livre. Remova downloads ou use outro celular.'}
      </Text>
      <Text className={body}>
        O cache é temporário. Para assistir sem internet, confira se o título
        aparece como baixado.
      </Text>
    </View>
  )
}

export function Library({
  name,
  films,
  retry,
  discard,
  play,
}: {
  name: string
  films: Download[]
  discard: (id: string, saved: boolean) => Promise<unknown>
  retry: (id: string) => Promise<void>
  play: (id: string) => void
}) {
  const color = useColors()
  const [error, fail] = useState('')
  function action(film: Download, text: string, run: () => Promise<unknown>) {
    return (
      <Action
        title={text + ' · ' + film.title}
        short={text}
        run={() => {
          fail('')
          void run().catch(() =>
            fail('Não foi possível concluir a ação em ' + film.title + '.'),
          )
        }}
      />
    )
  }
  return (
    <>
      <Text accessibilityRole="header" className={heading}>
        Downloads de {name}
      </Text>
      <Text className={body}>
        {films.length
          ? 'Assista sem internet aos títulos já baixados.'
          : 'Você ainda não baixou nada. Abra um filme ou uma série no catálogo para baixar.'}
      </Text>
      {Array.from(libraryGroups(films), ([key, group]) => (
        <View key={key} className="gap-3">
          {group.heading && (
            <Text accessibilityRole="header" className={heading}>
              {group.heading} · Baixados neste aparelho ·{' '}
              {group.items.filter((item) => !item.progress).length}
            </Text>
          )}
          {group.items.map((film) => {
            const { progress } = film
            const failed =
              progress === 'failed' ||
              progress === 'unsupported' ||
              progress?.startsWith('space:')
            return (
              <View key={film.id} className="gap-2">
                <Text className={label}>
                  {film.title} · {qualityLabel(film.quality)}
                </Text>
                <Text
                  accessibilityLiveRegion="polite"
                  className={body}
                  style={{ color: failed ? color.error : color.markInk }}
                >
                  {!progress
                    ? 'Baixado · Disponível sem internet'
                    : progress === 'failed'
                      ? 'Download interrompido.'
                      : progress === 'unsupported'
                        ? 'Este aparelho não reproduz o arquivo. Tente outra qualidade ou baixe no celular.'
                        : (waiting.get(progress) ??
                          progress.replace(/^space:/, ''))}
                </Text>
                {progress?.includes('%') && <EstimateBar estimate={progress} />}
                <View className="flex-row flex-wrap gap-2">
                  {!progress && (
                    <Action
                      title={'Assistir · ' + film.title}
                      short="Assistir"
                      run={() => play(film.id)}
                    />
                  )}
                  {failed &&
                    action(film, 'Tentar novamente', () => retry(film.id))}
                  {action(
                    film,
                    progress ? 'Cancelar download' : 'Remover download',
                    () => discard(film.id, !progress),
                  )}
                </View>
              </View>
            )
          })}
        </View>
      ))}
      {error && (
        <Text accessibilityRole="alert" className={label}>
          {error}
        </Text>
      )}
    </>
  )
}

type OptionsClient = Pick<
  ReturnType<typeof finderClient>,
  'prepareDownload' | 'saveDownloadOptions' | 'downloadSpace'
>

export function DownloadAction({
  client,
  title,
  short,
  description,
  mode,
  save,
}: {
  description?: string
  client: OptionsClient
  title: string
  short?: string
} & (
  | { mode: 'edit'; save?: never }
  | {
      mode: Exclude<DownloadMode, 'edit'>
      save: (options: DownloadOptions) => Promise<void>
    }
)) {
  const [draft, setDraft] = useState<{
    options: DownloadOptions
    editing: boolean
  }>()
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const [saved, setSaved] = useState(false)
  async function start(options: DownloadOptions) {
    await save?.(options)
  }
  async function run() {
    if (busy) return
    setBusy(true)
    fail('')
    setSaved(false)
    try {
      if (mode !== 'edit') {
        const space = await client.downloadSpace()
        if (typeof space !== 'number') {
          fail(
            space === 'full'
              ? 'Libere espaço removendo downloads e tente novamente.'
              : 'Download local indisponível. Abra o Finder em um celular Android compatível.',
          )
          setBusy(false)
          return
        }
      }
      if (!draft) setDraft(await client.prepareDownload(mode, start))
      else {
        if (draft.editing) await client.saveDownloadOptions(draft.options)
        if (mode === 'edit') setSaved(true)
        else await start(draft.options)
        setDraft(undefined)
      }
    } catch {
      fail(
        mode === 'edit'
          ? 'Não foi possível salvar as preferências.'
          : 'Não foi possível iniciar o download.',
      )
    }
    setBusy(false)
  }
  function cancel() {
    if (busy) return
    setDraft(undefined)
    fail('')
  }
  const message = error && (
    <Text accessibilityRole="alert" className={alert}>
      {error}
    </Text>
  )
  return (
    <>
      <Action title={title} short={short} run={() => void run()} />
      {saved && (
        <Text accessibilityLiveRegion="polite" className={body}>
          Preferências salvas.
        </Text>
      )}
      {!draft && message}
      {/* React Native Reusables' AlertDialog (#2748): the screen waits on
       * it; Back and Cancelar cancel, the room behind does not. */}
      {draft && (
        <AlertDialog open onOpenChange={(open) => open || cancel()}>
          <AlertDialogContent
            side="bottom"
            overlayClassName="bg-scrim opacity-100"
            className="max-h-[90%] bg-raised"
          >
            <ScrollView className="grow-0">
              <View className="gap-3 p-5">
                <AlertDialogTitle>{title}</AlertDialogTitle>
                {description && (
                  <AlertDialogDescription>{description}</AlertDialogDescription>
                )}
                <DownloadDestination client={client} />
                {draft.editing ? (
                  <Options
                    options={draft.options}
                    change={(options) => setDraft({ ...draft, options })}
                  />
                ) : (
                  <Text className={body}>
                    {qualityLabel(draft.options.quality)} ·{' '}
                    {draft.options.cellular
                      ? 'Wi-Fi ou dados móveis'
                      : 'Wi-Fi ou cabo'}
                  </Text>
                )}
                {message}
                <Choice primary onPress={() => void run()}>
                  <Text className="text-title-s text-on-brand">
                    {mode === 'edit'
                      ? 'Salvar'
                      : mode === 'season'
                        ? 'Confirmar temporada'
                        : 'Salvar e baixar'}
                  </Text>
                </Choice>
                <Choice quiet onPress={cancel}>
                  <Text className={label}>Cancelar</Text>
                </Choice>
              </View>
            </ScrollView>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>
  )
}

function Options({
  options,
  change,
}: {
  options: DownloadOptions
  change: (value: DownloadOptions) => void
}) {
  const { quality, cellular } = options
  return (
    <>
      <Text className={body}>
        Estas escolhas valem para os próximos downloads neste aparelho.
      </Text>
      <Text className={label}>Qualidade</Text>
      <ToggleGroup
        type="single"
        value={String(quality)}
        onValueChange={(value) =>
          change({ ...options, quality: value ? Number(value) : quality })
        }
      >
        {optionsContract.qualities.map((q) => (
          <ToggleGroupItem key={q} value={String(q)}>
            <Text className={label}>
              {quality === q && '✓ '}
              {qualityLabel(q)}
            </Text>
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <Text className={label} style={{ flexShrink: 1 }}>
          Permitir dados móveis
        </Text>
        <Switch
          accessibilityLabel="Permitir dados móveis"
          checked={cellular}
          onCheckedChange={(cellular) => change({ ...options, cellular })}
        />
      </View>
      <Text className={body}>
        {cellular
          ? 'Os downloads podem consumir seu pacote de dados.'
          : 'Sem Wi-Fi, o download aguarda a conexão.'}
      </Text>
    </>
  )
}
