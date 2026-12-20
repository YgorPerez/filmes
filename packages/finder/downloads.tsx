import { EstimateBar } from './estimate-bar'
import { useState } from 'react'
import { theme } from './theme'
import { Text, View, Switch } from 'react-native'
import type { Download } from './client'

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
                Assistir · {qualityLabel(film.quality)}
              </Text>
            </Choice>
          )
        const failed = progress === 'wifi' || progress === 'failed'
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
                ? 'Conecte-se ao Wi-Fi.'
                : failed
                  ? 'Download interrompido.'
                  : progress === 'queued'
                    ? 'Na fila'
                    : 'Baixando · ' + progress}
            </Text>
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

/** `short`: a compact button beside an episode's row (#2103); its options
 * then take a line of their own under the row. */
export function EpisodeDownload({
  title,
  save,
  short,
}: {
  title: string
  save: (quality: number, cellular: boolean) => Promise<void>
  short?: string
}) {
  const [expanded, toggle] = useState(false)
  return (
    <>
      <Action
        title={title}
        short={short}
        selected={expanded}
        run={() => toggle(!expanded)}
      />
      {expanded && (
        <View style={{ width: '100%', gap: 8 }}>
          <DownloadOptions save={save} />
        </View>
      )}
    </>
  )
}

export function DownloadOptions({
  save,
  progress,
  open,
  owner,
}: {
  save: (quality: number, cellular: boolean) => Promise<unknown>
  progress?: string
  owner?: string
  open?: () => void
}) {
  const [expanded, expand] = useState(false)
  const [quality, choose] = useState(0)
  const [cellular, allow] = useState(false)
  const [complete, finish] = useState(false)
  const [error, fail] = useState('')
  async function start() {
    fail('')
    try {
      await save(quality, cellular)
      finish(true)
    } catch (e) {
      fail(
        e instanceof Object && 'code' in e && e.code === 'wifi'
          ? 'Conecte-se ao Wi-Fi ou permita dados móveis.'
          : e instanceof Object && 'code' in e && e.code === 'busy'
            ? 'Há outro download em andamento.'
            : 'Não foi possível baixar. Confira a conexão ou escolha outra qualidade.',
      )
    }
  }
  if (complete && open) return <Action title="Ver downloads" run={open} />
  if (progress)
    return (
      <View className="gap-2">
        <Text accessibilityLiveRegion="polite" className={label}>
          {progress}
        </Text>
        <EstimateBar estimate={progress} />
      </View>
    )
  if (open && !expanded)
    return <Action title="Baixar" run={() => expand(true)} />
  return (
    <View style={{ gap: 12, width: open ? '100%' : undefined }}>
      {owner && <Text className={label}>Baixar para {owner}</Text>}
      <Text accessibilityRole="header" className={label}>
        Qualidade do download
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {[0, 720, 1080].map((q) => (
          <Action
            key={q}
            title={qualityLabel(q)}
            selected={quality === q}
            run={() => choose(q)}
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
          trackColor={{ true: accent }}
          accessibilityLabel="Permitir dados móveis"
          value={cellular}
          onValueChange={allow}
        />
      </View>
      <Action
        title={
          open
            ? 'Iniciar download'
            : cellular
              ? 'Baixar usando a rede atual'
              : 'Baixar só por Wi-Fi'
        }
        run={() => void start()}
      />
      {open && (
        <Action
          title="Cancelar"
          run={() => {
            fail('')
            choose(0)
            allow(false)
            expand(false)
          }}
        />
      )}
      {!!error && (
        <Text
          accessibilityRole="alert"
          className={label}
          style={{ color: theme.color.error }}
        >
          {error}
        </Text>
      )}
    </View>
  )
}
