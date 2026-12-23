import optionsContract from './download-options.json' with { type: 'json' }
import { EstimateBar } from './estimate-bar'
import { useEffect, useState, type ReactNode } from 'react'
import { Platform, ScrollView, Text, View } from 'react-native'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from './ui/alert-dialog'
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group'
import { freeSpaceText, libraryGroups } from './client'
import type {
  Download,
  DownloadMode,
  DownloadOptions,
  finderClient,
} from './client'

import { Choice, dangerLabel, label, primaryLabel } from './access'
import { body, alert } from './cinema'
import { ask } from './question'
import { PageTitle, SectionTitle } from './page-parts'
import { PreferenceSwitch } from './settings-screens'
import { useColors } from './palette'
import { PlayLabel } from './play-action'

function qualityLabel(quality: number) {
  return quality ? quality + 'p' : 'Padrão'
}
function Action({
  title,
  run,
  short,
  look,
  preferred = false,
}: {
  preferred?: boolean
  title: string
  run: () => void
  /** The word on the button when `title` stays only for the screen reader. */
  short?: string
  /** `play`, outlined after the play icon; `quiet` and `remove`, text only;
   * `icon`, the download icon with no word. */
  look?: 'play' | 'quiet' | 'remove' | 'icon'
}) {
  const words = short ?? title
  return (
    <Choice
      preferred={preferred}
      quiet={!!look && look !== 'play'}
      onPress={run}
      accessibilityLabel={short || look === 'icon' ? title : undefined}
    >
      {look === 'icon' ? (
        <DownloadGlyph />
      ) : look === 'play' ? (
        <PlayLabel outlined>{words}</PlayLabel>
      ) : (
        <Text className={look === 'remove' ? dangerLabel : label}>{words}</Text>
      )}
    </Choice>
  )
}

/** The download icon (an arrow into a tray), drawn with borders as the play
 * triangle is: the app has no SVG. */
function DownloadGlyph() {
  const { fg } = useColors()
  return (
    <View accessible={false} className="size-5 items-center self-center">
      <View className="h-3 w-0.5" style={{ backgroundColor: fg }} />
      <View
        className="absolute top-1 size-2 rotate-45 border-r-2 border-b-2"
        style={{ borderColor: fg }}
      />
      <View
        className="absolute bottom-0 h-1.5 w-full border-x-2 border-b-2"
        style={{ borderColor: fg }}
      />
    </View>
  )
}

const waiting = new Map(Object.entries(optionsContract.waiting))

export function DownloadDestination({
  client,
  television = Platform.isTV,
}: {
  client: OptionsClient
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
      </Text>
      <Text className={body}>
        {space === undefined
          ? 'Consultando espaço…'
          : space === 'unsupported'
            ? 'Download local indisponível. Abra o Finder em um celular Android compatível.'
            : typeof space === 'number'
              ? freeSpaceText(space)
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
  continuing,
  children,
  television = Platform.isTV,
}: {
  name: string
  /** The device the question names; a story says which. */
  television?: boolean
  films: Download[]
  /** The room on the device, under the title. */
  children?: ReactNode
  discard: (id: string, saved: boolean) => Promise<unknown>
  retry: (id: string) => Promise<void>
  play: (film: Download) => void
  /** Whether she left this title halfway (#2885). */
  continuing?: (film: Download) => boolean
}) {
  const [error, fail] = useState('')
  /** A film kept here goes for good, so it is asked first (#2918), as every
   * removal is. */
  function remove(film: Download, run: () => void) {
    ask({
      title: 'Remover download?',
      text:
        film.title +
        (television
          ? ' sai desta TV. Para assistir sem internet, baixe de novo.'
          : ' sai deste celular. Para assistir sem internet, baixe de novo.'),
      answers: [{ text: 'Remover', danger: true, onPress: run }],
    })
  }
  function action(
    film: Download,
    text: string,
    run: () => Promise<unknown>,
    look?: 'quiet' | 'remove',
  ) {
    const act = () => {
      fail('')
      void run().catch(() =>
        fail('Não foi possível concluir a ação em ' + film.title + '.'),
      )
    }
    return (
      <Action
        look={look}
        title={text + ' · ' + film.title}
        short={text}
        run={() => (look === 'remove' ? remove(film, act) : act())}
      />
    )
  }
  return (
    <>
      <PageTitle>Downloads de {name}</PageTitle>
      <Text className={body}>
        {films.length
          ? 'Assista sem internet aos títulos já baixados.'
          : 'Você ainda não baixou nada. Abra um filme ou uma série no catálogo para baixar.'}
      </Text>
      {children}
      {Array.from(libraryGroups(films), ([key, group]) => (
        <View key={key} className="gap-3">
          {group.heading && (
            <View className="gap-0.5">
              <SectionTitle>{group.heading}</SectionTitle>
              <Text className="text-caption text-fg-2">
                Baixados neste aparelho ·{' '}
                {group.items.filter((item) => !item.progress).length}
              </Text>
            </View>
          )}
          {group.items.map((film) => {
            const { progress } = film
            const watch = continuing?.(film) ? 'Continuar' : 'Assistir'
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
                  className={
                    'text-body-m ' +
                    (failed ? 'text-error' : progress ? 'text-fg-2' : 'text-ok')
                  }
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
                      title={watch + ' · ' + film.title}
                      short={watch}
                      look="play"
                      run={() => play(film)}
                    />
                  )}
                  {failed &&
                    action(film, 'Tentar novamente', () => retry(film.id))}
                  {action(
                    film,
                    progress ? 'Cancelar download' : 'Remover download',
                    () => discard(film.id, !progress),
                    progress ? 'quiet' : 'remove',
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
  icon = false,
  preferred = false,
}: {
  /** The TV's focus opens on it. */
  preferred?: boolean
  /** The download icon alone, on a row of many (an episode's). */
  icon?: boolean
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
      <Action
        title={title}
        short={short}
        look={icon ? 'icon' : undefined}
        preferred={preferred}
        run={() => void run()}
      />
      {saved && (
        <Text accessibilityLiveRegion="polite" className={body}>
          Preferências salvas.
        </Text>
      )}
      {!draft && message}
      {/* React Native Reusables' AlertDialog (#2748): the screen waits on
       * it; Cancelar, Back and a press on the room behind cancel. */}
      {draft && (
        <AlertDialog open onOpenChange={(open) => open || cancel()}>
          <AlertDialogContent
            side="bottom"
            overlayClassName="bg-scrim opacity-100"
            className="max-h-[90%] bg-raised"
          >
            <ScrollView className="grow-0">
              <View
                className={
                  Platform.isTV ? 'gap-3 px-12 py-[30px]' : 'gap-3 p-5'
                }
              >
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
                  <Text className={primaryLabel}>
                    {mode === 'edit'
                      ? 'Salvar'
                      : mode === 'season'
                        ? 'Confirmar temporada'
                        : 'Salvar e baixar'}
                  </Text>
                </Choice>
                <Choice quiet onPress={cancel}>
                  <Text className={label + ' text-center'}>Cancelar</Text>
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
      <PreferenceSwitch
        title="Permitir dados móveis"
        on={cellular}
        toggle={() => change({ ...options, cellular: !cellular })}
      />
      <Text className={body}>
        {cellular
          ? 'Os downloads podem consumir seu pacote de dados.'
          : 'Sem Wi-Fi, o download aguarda a conexão.'}
      </Text>
    </>
  )
}
