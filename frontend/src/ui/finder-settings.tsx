import { useState } from 'react'
import {
  MAX_QUALITIES,
  PLAYBACK_CHOICES,
  PLAYBACK_SWITCHES,
  SETTINGS,
  optionLabel,
  browserStorage,
  readMaxQuality,
  saveMaxQuality,
  type PlaybackPreferences,
} from '@filmes/finder/settings'
import { AUDIO_PROFILE_PATH } from '#/content/paths'
import { householdPath } from '#/content/session-request'
import { AppLink } from '#/ui/outside-shell'
import { buttonClass } from '#/ui/ds/button-class'
import { FINDER_MENU_ITEM } from '#/ui/ds/finder-home'
import { useHydrated } from '#/ui/post-form'
import { Avatar } from '#/ui/ds/avatar'

export type SettingsArea = 'perfil' | 'aparelho'

const panel = 'flex flex-col gap-4 rounded-lg border border-line bg-raised p-6'
const quiet = buttonClass({ variant: 'quiet' })
const secondary = buttonClass({ variant: 'secondary', className: 'self-start' })

/** The avatar menu's two areas (#1952), the same as the app's, each a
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
        ] as const
      ).map(([area, title]) => (
        <AppLink
          key={area}
          href={href(current === area ? undefined : area)}
          aria-current={current === area ? 'page' : undefined}
          className={FINDER_MENU_ITEM}
        >
          {title}
        </AppLink>
      ))}
    </nav>
  )
}

/** Her preferences as the players read them. A shared Casa access does not
 * change them: she signs in with her Conta, in this same browser. */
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
      {name && avatar && (
        <div className="flex items-center gap-4">
          <Avatar
            large
            person={{ ...avatar, color: avatar.color ?? 1, name }}
          />
          <p className="text-body-m text-ink-2">
            {avatar.id ? 'Avatar escolhido.' : 'Sem avatar: aparece a inicial.'}
          </p>
        </div>
      )}
      {playback ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
          {PLAYBACK_CHOICES.map(([field, title, options]) => (
            <Row
              key={field}
              title={title}
              value={optionLabel(options, playback[field])}
            />
          ))}
          {PLAYBACK_SWITCHES.map(([field, title]) => (
            <Row
              key={field}
              title={title}
              value={playback[field] ? 'Ligado' : 'Desligado'}
            />
          ))}
        </dl>
      ) : (
        <p>Escolha um perfil para ver o áudio, as legendas e o PIN dele.</p>
      )}
      <p className="text-body-m text-ink-2">
        Para mudar avatar, áudio, legendas, próximo episódio e PIN, entre com a
        sua Conta. O acesso da Casa não muda o perfil de ninguém.
      </p>
      <AppLink href={AUDIO_PROFILE_PATH} data-reload className={secondary}>
        Mudar com a minha Conta
      </AppLink>
    </section>
  )
}

function Row({ title, value }: { title: string; value: string }) {
  return (
    <>
      <dt className="text-ink-2">{title}</dt>
      <dd>{value}</dd>
    </>
  )
}

/** This browser and its Casa: the maximum quality stays in this browser,
 * like each Android device keeps its own. */
export function DeviceSettings({
  name,
  household,
  signOut,
}: {
  name: string
  household: string
  /** Before the form leaves: this browser forgets its last choice (#1950). */
  signOut?: () => void
}) {
  return (
    <section className={panel} aria-labelledby="ajustes-aparelho">
      <h2 id="ajustes-aparelho" className="text-title-m">
        {SETTINGS.device.title}
      </h2>
      <BrowserQuality />
      <BrowserVideoCache />
      <BrowserArtwork />
      <div className="flex flex-col gap-2">
        <h3 className="text-title-s">Downloads</h3>
        <p className="text-body-m text-ink-2">
          No navegador, os filmes tocam pela internet. Para baixar, use o app
          Finder no celular.
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="text-title-s">Casa · {name}</h3>
        <p className="text-body-m text-ink-2">
          Pessoas, serviços, aparelhos e o serviço de debrid. Só um Dono da Casa
          muda, com a Conta dele.
        </p>
        <AppLink
          href={householdPath(household)}
          data-reload
          className={secondary}
        >
          Administrar a Casa
        </AppLink>
      </div>
      <form method="post" action="/api/casa/sair" onSubmit={signOut}>
        <button type="submit" className={quiet}>
          Sair da Casa neste navegador
        </button>
      </form>
    </section>
  )
}

function BrowserQuality() {
  // The server never knows this browser's choice: read it after hydration.
  const hydrated = useHydrated()
  const [chosen, setValue] = useState<number>()
  const [saved, setSaved] = useState<boolean>()
  const value = hydrated
    ? (chosen ?? readMaxQuality(browserStorage()))
    : undefined
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-title-s">Qualidade máxima neste navegador</legend>
      <p className="text-body-m text-ink-2">
        As fontes acima dela ficam por último. Vale só para este navegador.
      </p>
      {MAX_QUALITIES.map(([quality, title]) => (
        <label key={quality} className="flex min-h-touch items-center gap-3">
          <input
            type="radio"
            name="qualidade-maxima"
            value={quality}
            checked={value === quality}
            disabled={value === undefined}
            onChange={() => {
              setValue(quality)
              setSaved(saveMaxQuality(browserStorage(), quality))
            }}
            className="size-5 accent-ink"
          />
          {title}
        </label>
      ))}
      {saved === false && (
        <p role="alert">
          Este navegador não guarda a escolha. Confira se ele permite salvar
          dados do site.
        </p>
      )}
      {saved && <p aria-live="polite">Qualidade salva neste navegador.</p>}
    </fieldset>
  )
}

function BrowserArtwork() {
  const [notice, setNotice] = useState('')
  async function update(limit?: number) {
    try {
      if (limit !== undefined) {
        const settings = await caches.open('finder-art-settings')
        await settings.put('/__finder_art_limit', new Response(String(limit)))
      }
      await caches.delete('finder-art-v1')
      setNotice(
        limit === undefined
          ? 'Cache de capas limpo.'
          : limit === 0
            ? 'Cache de capas desativado.'
            : 'Limite de até ' + limit + ' MB salvo. Cache anterior limpo.',
      )
    } catch {
      setNotice('Este navegador não permitiu alterar o cache.')
    }
  }
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-title-s">Cache de capas</h3>
      <p className="text-body-m text-ink-2">
        Até 10% do espaço livre neste navegador. Mudar o limite limpa as capas
        salvas.
      </p>
      <div className="flex flex-wrap gap-2">
        {[0, 256, 1024, 4096].map((limit) => (
          <button
            key={limit}
            className={quiet}
            type="button"
            onClick={() => void update(limit)}
          >
            {limit ? limit + ' MB' : 'Desativar'}
          </button>
        ))}
        <button type="button" className={quiet} onClick={() => void update()}>
          Limpar capas
        </button>
      </div>
      <p role="status">{notice}</p>
    </section>
  )
}

function BrowserVideoCache() {
  const [notice, setNotice] = useState('')
  async function update(limit?: number) {
    try {
      const settings = await caches.open('finder-video-settings')
      if (limit !== undefined)
        await settings.put('/__finder_video_limit', new Response(String(limit)))
      await caches.delete('finder-video-v1')
      setNotice(
        limit === undefined
          ? 'Trechos removidos deste navegador.'
          : limit === 0
            ? 'Cache de vídeo desativado.'
            : 'Limite de ' + limit + ' MB salvo. Trechos anteriores removidos.',
      )
    } catch {
      setNotice('O navegador não permitiu alterar o cache de vídeo.')
    }
  }
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-title-s">Cache de vídeo</h3>
      <p className="text-body-m text-ink-2">
        Reutiliza trechos do mesmo arquivo após confirmar o acesso. Usa até 10%
        do espaço disponível, no máximo 4 GB. Alterar o limite limpa os trechos.
      </p>
      <div className="flex flex-wrap gap-2">
        {[0, 256, 1024, 4096].map((limit) => (
          <button
            key={limit}
            type="button"
            className={quiet}
            onClick={() => void update(limit)}
          >
            {limit ? limit + ' MB' : 'Desativar'}
          </button>
        ))}
        <button type="button" className={quiet} onClick={() => void update()}>
          Limpar vídeos
        </button>
      </div>
      <p role="status">{notice}</p>
    </section>
  )
}
