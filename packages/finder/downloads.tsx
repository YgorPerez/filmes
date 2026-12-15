import { useState } from 'react'
import { Pressable, Text, View, Switch } from 'react-native'
import type { Download } from './client'

const label = { color: 'white', fontSize: 17 }
function qualityLabel(quality: number) {
  return quality ? quality + 'p' : 'Padrão'
}
function Action({
  title,
  run,
  selected,
}: {
  title: string
  run: () => void
  selected?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={run}
      style={{
        padding: 14,
        borderRadius: 12,
        backgroundColor: selected ? '#9b1843' : '#2c1f28',
      }}
    >
      <Text style={label}>{title}</Text>
    </Pressable>
  )
}

export function Library({
  name,
  films,
  play,
}: {
  name: string
  films: Download[]
  play: (id: string) => void
}) {
  return (
    <>
      <Text accessibilityRole="header" style={{ ...label, fontSize: 25 }}>
        Downloads de {name}
      </Text>
      <Text style={{ ...label, color: '#d8ccd0' }}>
        Disponíveis sem internet neste celular
      </Text>
      {films.map((film) => (
        <Action
          key={film.id}
          title={
            'Assistir · ' + film.title + ' · ' + qualityLabel(film.quality)
          }
          run={() => play(film.id)}
        />
      ))}
    </>
  )
}

export function DownloadOptions({
  save,
  progress,
  open,
}: {
  save: (quality: number, cellular: boolean) => Promise<unknown>
  progress?: string
  open: () => void
}) {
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
  if (complete) return <Action title="Ver downloads" run={open} />
  if (progress)
    return (
      <Text accessibilityLiveRegion="polite" style={label}>
        Baixando · {progress}
      </Text>
    )
  return (
    <View style={{ gap: 12 }}>
      <Text accessibilityRole="header" style={label}>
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
        <Text style={label}>Permitir dados móveis</Text>
        <Switch
          accessibilityLabel="Permitir dados móveis"
          value={cellular}
          onValueChange={allow}
        />
      </View>
      <Action
        title={cellular ? 'Baixar usando a rede atual' : 'Baixar só por Wi-Fi'}
        run={() => void start()}
      />
      {!!error && (
        <Text accessibilityRole="alert" style={{ ...label, color: '#ffcb6b' }}>
          {error}
        </Text>
      )}
    </View>
  )
}
