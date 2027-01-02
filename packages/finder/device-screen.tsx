// Este aparelho: its name, the quality and the storage.
import { memo, useEffect, useState } from 'react'
import { Text } from 'react-native'
import { Choice, Credential, label, link } from './access'
import { signOut } from './app-buttons'
import { device, network, pages, request } from './app-device'
import { type Screen } from './app-screens'
import { heading, body } from './cinema'
import { BackLink, PageTitle } from './page-parts'
import { SETTINGS } from './settings'
import { QualitySettings } from './settings-screens'
import { type Pages } from './use-app'

/** The settings of this device. */
export const DevicePage = memo(function DevicePage({
  back,
  lastShelf,
  open,
  screen,
  setPlayback,
  settings,
}: Pages['device'] & { screen: Extract<Screen, { kind: 'device' }> }) {
  const { id, deviceName } = screen.home
  return (
    <>
      <BackLink label="Ajustes" onPress={back} />
      <PageTitle>{SETTINGS.device.title}</PageTitle>
      <Text className={body}>{SETTINGS.device.lead}</Text>
      {id && (
        <DeviceName
          key={id}
          id={id}
          name={deviceName}
          refresh={() => settings(screen.menu.back, 'device')}
        />
      )}
      <DeviceQuality />
      <PlaybackDiagnostic
        key={screen.menu.back?.chooser.person}
        person={screen.menu.back?.chooser.person}
      />
      <StorageSettings television={device.television} />
      {signOut(
        { open, lastShelf, setPlayback },
        screen.menu.back?.chooser.person,
      )}
    </>
  )
})

function DeviceName({
  name,
  id,
  refresh,
}: {
  name?: string
  id: string
  refresh: () => void
}) {
  const [value, setValue] = useState(name ?? '')
  const [editing, edit] = useState(false)
  const [error, fail] = useState(false)
  const [saving, save] = useState(false)
  useEffect(() => {
    device.editingForm(editing || saving)
    return () => device.editingForm(false)
  }, [editing, saving])
  async function rename() {
    if (saving || !value.trim()) return
    save(true)
    try {
      await request('nome', { name: value.trim() })
      refresh()
    } catch {
      fail(true)
      save(false)
    }
  }
  return (
    <>
      <Text className={body} style={{ marginTop: 12 }}>
        {name ?? 'Aparelho'} · {id.slice(-4).toUpperCase()}
      </Text>
      {editing ? (
        <>
          <Credential
            limit={48}
            title="Nome do aparelho"
            value={value}
            change={setValue}
            television={device.television}
            secret={false}
          />
          {error && (
            <Text accessibilityRole="alert" className={body}>
              Não foi possível salvar o nome.
            </Text>
          )}
          <Choice onPress={() => void rename()}>
            <Text className={label}>
              {saving ? 'Salvando…' : 'Salvar nome'}
            </Text>
          </Choice>
          <Choice quiet onPress={() => edit(false)}>
            <Text className={label}>Cancelar</Text>
          </Choice>
        </>
      ) : (
        <Choice onPress={() => edit(true)}>
          <Text className={label}>Renomear aparelho</Text>
        </Choice>
      )}
    </>
  )
}

function StorageSettings({ television }: { television: boolean }) {
  const limits = television ? [4096, 2048, 1024, 512, 0] : [1024, 512, 0]
  const [status, show] = useState<{ limit: number; available: number }>()
  const [notice, tell] = useState('')
  async function configure(input: { limit?: number; clear?: boolean } = {}) {
    try {
      const next = await network('cache', input)
      if (input.clear || input.limit !== undefined) await pages.clear()
      show(next)
      tell(input.clear ? 'Cache limpo.' : '')
    } catch {
      tell(
        'Não foi possível atualizar o cache. Escolha o limite ou limpe o cache novamente.',
      )
    }
  }
  useEffect(() => {
    void network('cache').then(show, () =>
      tell('Não foi possível ler o cache.'),
    )
  }, [])
  return (
    <>
      <Text className={heading}>Cache automático</Text>
      {!status && notice !== '' && (
        <Choice quiet onPress={() => void configure()}>
          <Text className={link}>Tentar novamente</Text>
        </Choice>
      )}
      {status && (
        <>
          <Text className={body}>
            Páginas e vídeos compatíveis · até {status.available} MB agora.
            Alterar o limite limpa o cache. Os downloads ficam separados.
          </Text>
          {limits.map((limit) => (
            <Choice
              key={limit}
              selected={!television && limit === status.limit}
              quiet
              onPress={() => {
                if (limit !== status.limit) void configure({ limit })
              }}
            >
              <Text className={label}>
                {limit === status.limit ? '✓ ' : ''}
                {limit === 0
                  ? 'Não guardar vídeos'
                  : limit === limits[0]
                    ? television
                      ? 'Automático · até 4 GB'
                      : 'Automático · até 1 GB'
                    : 'Até ' + limit + ' MB'}
              </Text>
            </Choice>
          ))}
          <Choice quiet onPress={() => void configure({ clear: true })}>
            <Text className={link}>Limpar páginas e vídeos em cache</Text>
          </Choice>
        </>
      )}
      {notice !== '' && (
        <Text accessibilityRole="alert" className={body}>
          {notice}
        </Text>
      )}
    </>
  )
}

function DeviceQuality() {
  const [value, setValue] = useState<number>()
  const [retry, setRetry] = useState<{ maxResolution?: number }>()
  async function change(input?: { maxResolution?: number }) {
    try {
      const result = await network('qualidade', input)
      if (
        input?.maxResolution !== undefined &&
        result.maxResolution !== input.maxResolution
      )
        return setRetry(input)
      setValue(result.maxResolution)
      setRetry(undefined)
    } catch {
      setRetry(input ?? {})
    }
  }
  useEffect(() => {
    network('qualidade').then(
      (read: { maxResolution: number }) => setValue(read.maxResolution),
      () => setRetry({}),
    )
  }, [])
  return (
    <>
      {retry && (
        <>
          <Text accessibilityRole="alert" className={body}>
            {retry.maxResolution
              ? 'Não foi possível salvar a qualidade.'
              : 'Não foi possível ler a qualidade.'}
          </Text>
          <Choice quiet onPress={() => void change(retry)}>
            <Text className={link}>Tentar novamente</Text>
          </Choice>
        </>
      )}
      {(value !== undefined || !retry) && (
        <QualitySettings
          value={value}
          choose={(maxResolution) => void change({ maxResolution })}
        />
      )}
    </>
  )
}

function PlaybackDiagnostic({ person }: { person?: string }) {
  const [code, show] = useState<string>()
  const [expanded, expand] = useState(false)
  useEffect(() => {
    if (!person) return
    let active = true
    let timer: ReturnType<typeof setTimeout>
    void network('codigo-reproducao', { person }).then(
      ({ code, expires }) => {
        if (!active || !code || expires <= Date.now()) return
        show(code)
        timer = setTimeout(() => show(undefined), expires - Date.now())
      },
      () => console.warn('playback code: local read failed'),
    )
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [person])
  return code ? (
    <>
      <Choice quiet onPress={() => expand(!expanded)}>
        <Text className={link}>Diagnóstico da última reprodução</Text>
      </Choice>
      {expanded && (
        <Text selectable className={body}>
          {code}
        </Text>
      )}
    </>
  ) : null
}
