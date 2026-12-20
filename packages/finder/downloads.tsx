import { EstimateBar } from './estimate-bar'
import { useState } from 'react'
import { theme } from './theme'
import { Modal, ScrollView, Text, View, Switch } from 'react-native'
import type {
  Download,
  DownloadMode,
  DownloadOptions,
  finderClient,
} from './client'

import { Choice, label } from './access'
import { heading, body, accent, alert } from './cinema'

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

export function Library({
  name,
  films,
  retry,
  play,
}: {
  name: string
  films: Download[]
  retry: (id: string) => Promise<void>
  play: (id: string) => void
}) {
  const [error, fail] = useState(false)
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
      {films.map((film) => {
        const title = film.title + ' · ' + qualityLabel(film.quality)
        const { progress } = film
        if (!progress)
          return (
            <Choice
              key={film.id}
              accessibilityLabel={'Assistir · ' + title}
              onPress={() => play(film.id)}
            >
              <Text className={label}>{film.title}</Text>
              <Text className={alert}>
                Baixado · Assistir · {qualityLabel(film.quality)}
              </Text>
            </Choice>
          )
        const failed = progress === 'failed'
        return (
          <View key={film.id} style={{ gap: 8 }}>
            <Text className={label}>{title}</Text>
            <Text
              accessibilityLiveRegion="polite"
              className={body}
              style={{
                color: failed ? theme.color.error : theme.color.markInk,
              }}
            >
              {progress === 'wifi'
                ? 'Aguardando Wi-Fi'
                : progress === 'offline'
                  ? 'Aguardando conexão'
                  : failed
                    ? 'Download interrompido.'
                    : progress === 'queued'
                      ? 'Na fila'
                      : progress}
            </Text>
            {progress.includes('%') && <EstimateBar estimate={progress} />}
            {failed && (
              <Action
                title="Tentar novamente"
                run={() => {
                  fail(false)
                  void retry(film.id).catch(() => fail(true))
                }}
              />
            )}
          </View>
        )
      })}
      {error && (
        <Text accessibilityRole="alert" className={label}>
          Não foi possível reiniciar o download.
        </Text>
      )}
    </>
  )
}

type OptionsClient = Pick<
  ReturnType<typeof finderClient>,
  'prepareDownload' | 'saveDownloadOptions'
>

export function DownloadAction({
  client,
  title,
  short,
  mode,
  save,
}: {
  client: OptionsClient
  title: string
  short?: string
} & (
  | { mode: 'edit'; save?: never }
  | {
      mode: Exclude<DownloadMode, 'edit'>
      save: (quality: number, cellular: boolean) => Promise<void>
    }
)) {
  const [draft, setDraft] = useState<{
    options: DownloadOptions
    editing: boolean
  }>()
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const [saved, setSaved] = useState(false)
  async function start({ quality, cellular }: DownloadOptions) {
    await save?.(quality, cellular)
  }
  async function run() {
    if (busy) return
    setBusy(true)
    fail('')
    setSaved(false)
    try {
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
    } finally {
      setBusy(false)
    }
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
      {draft && (
        <Modal transparent onRequestClose={cancel}>
          <View className="flex-1 justify-end bg-scrim">
            <ScrollView className="max-h-[90%] grow-0 rounded-t-lg bg-raised">
              <View className="gap-3 p-5">
                <Text accessibilityRole="header" className={heading}>
                  {title}
                </Text>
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
                      : 'Só Wi-Fi'}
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
          </View>
        </Modal>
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
        Estas escolhas valem para os próximos downloads neste celular.
      </Text>
      <Text className={label}>Qualidade</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {[0, 720, 1080].map((q) => (
          <Action
            key={q}
            title={qualityLabel(q)}
            selected={quality === q}
            run={() => change({ ...options, quality: q })}
          />
        ))}
      </View>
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
          style={{ minWidth: 48, minHeight: 48 }}
          trackColor={{ false: theme.color.lineStrong, true: accent }}
          accessibilityLabel="Permitir dados móveis"
          value={cellular}
          onValueChange={(cellular) => change({ ...options, cellular })}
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
