import {
  CODE_CHANGED,
  latestCode,
  type PlaybackCode,
} from '@filmes/finder/playback-code'
import { useEffect, useState } from 'react'
import { audioList, subtitleList } from '@filmes/finder/language-lists'
import {
  MAX_QUALITIES,
  MY_PROFILE_PATH,
  PLAYBACK_LABELS,
  languagesLine,
  PLAYBACK_SWITCHES,
  SETTINGS,
  THEME_OPTIONS,
  optionLabel,
  browserStorage,
  readMaxQuality,
  saveMaxQuality,
  type PlaybackPreferences,
} from '@filmes/finder/settings'
import { appearanceOf, presetOf } from '@filmes/finder/subtitle-appearance'
import { AUDIO_PROFILE_PATH } from '#/content/paths'
import { householdPath } from '#/content/session-request'
import { AppLink } from '#/ui/outside-shell'
import { FoldRow } from './ds/fold-row'
import { Button } from '#/ui/ds/button'
import { buttonClass, MENU_ROW } from '#/ui/ds/button-class'
import { useHydrated } from '#/ui/post-form'
import { Avatar } from '#/ui/ds/avatar'
import { FieldLabel } from '#/ui/ds/chip'
import { NativeSelect, NativeSelectOption } from '#/ui/shadcn/native-select'

export type SettingsArea = 'perfil' | 'aparelho' | 'casa'

const panel = 'flex flex-col gap-4 rounded-lg border border-line bg-raised p-6'
const secondary = buttonClass({ variant: 'secondary', className: 'self-start' })

/** The avatar menu's three areas (#2369), the same as the app's, each a
 * link that keeps the rest of the page; they show only in the menu the
 * avatars open (#1953). */
export function SettingsMenu({
  href,
  current,
}: {
  href: (area: SettingsArea | undefined) => string
  current: SettingsArea | undefined
}) {
  return (
    <nav aria-label={SETTINGS.menu} className="flex flex-col">
      {(
        [
          ['perfil', SETTINGS.profile.title],
          ['aparelho', SETTINGS.device.title],
          ['casa', SETTINGS.household.title],
        ] as const
      ).map(([area, title]) => (
        <AppLink
          key={area}
          href={href(current === area ? undefined : area)}
          aria-current={current === area ? 'page' : undefined}
          className={MENU_ROW + ' aria-[current=page]:text-brand-ink'}
        >
          {title}
        </AppLink>
      ))}
    </nav>
  )
}

/** Her preferences as the players read them, and the pages where they change,
 * open in this browser too (#3679). */
export function ProfileSettings({
  name,
  avatar,
  playback,
}: {
  name?: string
  /** Her face on the picker: the Avatar she chose, or her initial (#1951). */
  avatar?: { initial: string; color?: number; id?: string }
  playback?: PlaybackPreferences
}) {
  return (
    <section className={panel} aria-labelledby="ajustes-perfil">
      <h2 id="ajustes-perfil" className="text-title-m">
        {SETTINGS.profile.title}
        {name ? ` · ${name}` : ''}
      </h2>
      <p className="text-body-m text-fg-2">{SETTINGS.profile.lead}</p>
      {name && avatar && (
        <div className="flex items-center gap-4">
          <Avatar
            large
            person={{ ...avatar, color: avatar.color ?? 1, name }}
          />
          <p className="text-body-m text-fg-2">
            {avatar.id ? 'Avatar escolhido.' : 'Sem avatar: aparece a inicial.'}
          </p>
        </div>
      )}
      {playback ? (
        <PlaybackChoices playback={playback} />
      ) : (
        <p>Escolha um perfil para ver o áudio, as legendas e o PIN dele.</p>
      )}
      <p className="text-body-m text-fg-2">{SETTINGS.pinOwner}</p>
      <div className="flex flex-wrap gap-2">
        <AppLink href={MY_PROFILE_PATH} data-reload className={secondary}>
          Mudar avatar e tema
        </AppLink>
        <AppLink href={AUDIO_PROFILE_PATH} data-reload className={secondary}>
          Mudar a reprodução
        </AppLink>
      </div>
    </section>
  )
}

/** What she chose, read only. */
function PlaybackChoices({ playback }: { playback: PlaybackPreferences }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
      <Row
        title={PLAYBACK_LABELS.audioLanguages}
        value={languagesLine(audioList(playback))}
      />
      <Row
        title={PLAYBACK_LABELS.subtitleLanguages}
        value={languagesLine(subtitleList(playback))}
      />
      <Row
        title={PLAYBACK_LABELS.theme}
        value={optionLabel(THEME_OPTIONS, playback.theme ?? 'system')}
      />
      <Row
        title="Aparência da legenda"
        value={presetOf(appearanceOf(playback))?.label ?? 'Personalizada'}
      />
      {PLAYBACK_SWITCHES.map(([field, title]) => (
        <Row
          key={field}
          title={title}
          value={playback[field] ? 'Ligado' : 'Desligado'}
        />
      ))}
    </dl>
  )
}

function Row({ title, value }: { title: string; value: string }) {
  return (
    <>
      <dt className="text-fg-2">{title}</dt>
      <dd>{value}</dd>
    </>
  )
}

export function HouseholdSettings({
  name,
  household,
}: {
  name?: string
  household?: string
}) {
  return (
    <section className={panel} aria-labelledby="ajustes-casa">
      <h2 id="ajustes-casa" className="text-title-m">
        {SETTINGS.household.title}
        {name ? ' · ' + name : ''}
      </h2>
      <p className="text-body-m text-fg-2">{SETTINGS.household.lead}</p>
      <AppLink
        href={household ? householdPath(household) : '/casas'}
        data-reload
        className={secondary}
      >
        {household
          ? 'Administrar a Casa com a minha Conta'
          : 'Ver minhas Casas'}
      </AppLink>
    </section>
  )
}

export function DeviceSettings({
  signOut,
  person,
}: {
  person?: string
  /** Before the form leaves: this browser forgets its last choice (#1950). */
  signOut?: () => Promise<void>
}) {
  return (
    <section className={panel} aria-labelledby="ajustes-aparelho">
      <h2 id="ajustes-aparelho" className="text-title-m">
        {SETTINGS.device.title}
      </h2>
      <p className="text-body-m text-fg-2">{SETTINGS.device.lead}</p>
      <BrowserQuality />
      <BrowserStorage />
      {person && <PlaybackDiagnostic key={person} person={person} />}
      <div className="flex flex-col gap-2">
        <h3 className="text-title-s">Downloads</h3>
        <p className="text-body-m text-fg-2">
          No navegador, os filmes tocam pela internet. Para baixar, use o app
          Finder no celular.
        </p>
      </div>
      {signOut && (
        <form
          method="post"
          action="/api/casa/sair"
          onSubmit={async (event) => {
            event.preventDefault()
            const form = event.currentTarget
            await signOut()
            form.submit()
          }}
        >
          <Button type="submit" variant="quiet">
            Sair da Casa neste navegador
          </Button>
        </form>
      )}
    </section>
  )
}

/** What this browser keeps of the videos and the covers. */
export function BrowserStorage() {
  return (
    <>
      <BrowserCache kind="video" />
      <BrowserCache kind="art" />
    </>
  )
}

/** This browser's own limit. In Reprodução it stands inside her form, which
 * must not save it: no name, and its change stops here (#2961). */
export function BrowserQuality() {
  // The server never knows this browser's choice: read it after hydration.
  const hydrated = useHydrated()
  const [chosen, setValue] = useState<number>()
  const [saved, setSaved] = useState<boolean>()
  const value = hydrated
    ? (chosen ?? readMaxQuality(browserStorage()))
    : undefined
  return (
    <div className="flex flex-col gap-2">
      <FieldLabel
        label="Qualidade máxima neste navegador"
        hint="As fontes acima dela ficam por último. Vale só para este navegador."
      >
        <NativeSelect
          value={value ?? ''}
          disabled={value === undefined}
          onChange={(event) => {
            event.stopPropagation()
            const quality = Number(event.currentTarget.value)
            const ok = saveMaxQuality(browserStorage(), quality)
            if (ok) setValue(quality)
            setSaved(ok)
          }}
        >
          {value === undefined && <NativeSelectOption value="" />}
          {MAX_QUALITIES.map(([quality, title]) => (
            <NativeSelectOption key={quality} value={quality}>
              {title}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </FieldLabel>
      {saved === false && (
        <p role="alert">
          Este navegador não guarda a escolha. Confira se ele permite salvar
          dados do site e escolha a qualidade novamente.
        </p>
      )}
      {saved && <p aria-live="polite">Qualidade salva neste navegador.</p>}
    </div>
  )
}

async function resetBrowserCache(kind: 'art' | 'video', limit?: number) {
  if (limit !== undefined) {
    const settings = await caches.open(`finder-${kind}-settings`)
    await settings.put(`/__finder_${kind}_limit`, new Response(String(limit)))
  }
  await caches.delete(`finder-${kind}-v1`)
}

function BrowserCache({ kind }: { kind: 'art' | 'video' }) {
  const video = kind === 'video'
  const title = video ? 'Cache de vídeo' : 'Cache de capas'

  const [notice, setNotice] = useState('')
  async function update(limit?: number) {
    try {
      await resetBrowserCache(kind, limit)
      if (limit === undefined)
        setNotice(
          video
            ? 'Trechos removidos deste navegador.'
            : 'Cache de capas limpo.',
        )
      else if (!limit) setNotice(title + ' desativado.')
      else
        setNotice(
          video
            ? 'Limite de ' + limit + ' MB salvo. Trechos anteriores removidos.'
            : 'Limite de até ' + limit + ' MB salvo. Cache anterior limpo.',
        )
    } catch {
      setNotice(
        'Não foi possível alterar o cache. Confira as permissões e tente novamente.',
      )
    }
  }
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-title-s">{title}</h3>
      <p className="text-body-m text-fg-2">
        {video
          ? 'Este navegador guarda só trechos temporários e precisa de internet para confirmar o acesso. Para assistir sem internet, baixe no app Finder em um celular ou TV Android compatível. Usa até 10% do espaço disponível, no máximo 4 GB. Alterar o limite limpa os trechos.'
          : 'Até 10% do espaço livre neste navegador. Mudar o limite limpa as capas salvas.'}
      </p>
      <div className="flex flex-wrap gap-2">
        {[0, 256, 1024, 4096].map((limit) => (
          <Button
            key={limit}
            variant="quiet"
            type="button"
            onClick={() => void update(limit)}
          >
            {limit ? limit + ' MB' : 'Desativar'}
          </Button>
        ))}
        <Button type="button" variant="quiet" onClick={() => void update()}>
          {video ? 'Limpar vídeos' : 'Limpar capas'}
        </Button>
      </div>
      <p role="status">{notice}</p>
    </section>
  )
}

export function PlaybackDiagnostic({ person }: { person: string }) {
  const [latest, setLatest] = useState<PlaybackCode>()
  useEffect(() => {
    const pending: { timer?: ReturnType<typeof setTimeout>; turn: number } = {
      turn: 0,
    }
    async function read() {
      const request = ++pending.turn
      clearTimeout(pending.timer)
      setLatest(undefined)
      const current = await latestCode(person)
      if (request !== pending.turn) return
      setLatest(current)
      if (current)
        pending.timer = setTimeout(read, current.expires - Date.now())
    }
    void read()
    window.addEventListener('storage', read)
    window.addEventListener(CODE_CHANGED, read)
    window.addEventListener('pageshow', read)
    return () => {
      pending.turn++
      clearTimeout(pending.timer)
      window.removeEventListener('storage', read)
      window.removeEventListener(CODE_CHANGED, read)
      window.removeEventListener('pageshow', read)
    }
  }, [person])
  return latest ? (
    <FoldRow summary="Diagnóstico da última reprodução">
      <p className="select-all break-all font-mono">{latest.code}</p>
    </FoldRow>
  ) : null
}
