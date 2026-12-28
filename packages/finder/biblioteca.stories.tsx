import { PinPrompt } from './access'
import type { Download } from './client'
import { DownloadDestination, Library } from './downloads'
import { BackLink } from './page-parts'
import { HOUSEHOLD, SAVED } from './story-household'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { downloads } from './story-titles'

// Her downloads on this device, `/downloads/$pessoa`, on the phone and the
// TV (#2723): a film, one still on its way and two episodes of a season,
// as `downloads-screen.tsx` draws them. A profile under a PIN asks
// for it first (`views.unlock`): the Pin stories. The phone's inbox of
// titles sent from the site shows only with one pending, and is left out.

export default {
  title: 'Screens/Biblioteca',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined
const done = async () => undefined

let removed = ''
const discard = async (id: string) => {
  removed = id
}

function Biblioteca({
  television,
  continuing,
  films = SAVED,
}: {
  television: boolean
  films?: Download[]
  continuing?: (film: Download) => boolean
}) {
  return (
    <ScreenFrame television={television}>
      <BackLink label="Downloads" onPress={press} />
      <Library
        name="Ana"
        television={television}
        films={films}
        discard={discard}
        retry={done}
        play={press}
        continuing={continuing}
      >
        <DownloadDestination client={downloads} television={television} />
      </Library>
    </ScreenFrame>
  )
}

function Pin({ television }: { television: boolean }) {
  const teo = HOUSEHOLD.find((profile) => profile.locked)!
  return (
    <ScreenFrame television={television}>
      <PinPrompt
        profile={teo}
        unlock={done}
        television={television}
        done={press}
        cancel={press}
      />
    </ScreenFrame>
  )
}

export const Phone = {
  ...phone,
  render: () => <Biblioteca television={false} />,
}

/** The film was left halfway (#2885). */
export const PhoneContinuing = {
  ...phone,
  render: () => (
    <Biblioteca
      television={false}
      continuing={({ id }) => id === 'tt9000101'}
    />
  ),
}

type Play = {
  canvas: { findByLabelText: (words: string) => Promise<HTMLElement> }
  userEvent: { click: (element: Element) => Promise<void> }
}

/** Remover download asks first (#2918): Cancelar keeps the file, and only
 * Remover takes it away. */
export const PhoneRemove = {
  ...phone,
  render: () => <Biblioteca television={false} />,
  play: async ({ canvas, userEvent }: Play) => {
    removed = ''
    const remove = await canvas.findByLabelText(
      'Remover download · O Farol de Areia',
    )
    const answer = async (words: string) => {
      const choices = document.querySelectorAll(
        '[role=alertdialog] [role=button]',
      )
      const found = [...choices].find((node) => node.textContent === words)
      if (!found) throw new Error('No answer says ' + words)
      await userEvent.click(found)
    }
    await userEvent.click(remove)
    await answer('Cancelar')
    if (removed) throw new Error('Cancelar removed the download')
    await userEvent.click(remove)
    await answer('Remover')
    if (removed !== 'tt9000101') throw new Error('Remover kept the download')
    // Left open, for its picture.
    await userEvent.click(remove)
  },
}

export const TV = { ...tv, render: () => <Biblioteca television /> }

export const PhonePin = { ...phone, render: () => <Pin television={false} /> }

export const TVPin = { ...tv, render: () => <Pin television /> }

const episodes = (television: boolean, covered: boolean) => ({
  ...(television ? tv : phone),
  render: () => (
    <Biblioteca
      television={television}
      films={SAVED.map((film) =>
        film.show
          ? {
              ...film,
              title:
                film.number === 3
                  ? 'Vila Serena · T2E3 · Neblina'
                  : covered
                    ? 'Vila Serena · T2E4'
                    : 'Vila Serena · T2E4 · Fim de estação',
            }
          : film,
      )}
    />
  ),
})

export const PhoneEpisodes = episodes(false, false)
export const TVEpisodes = episodes(true, false)
export const PhoneSpoilers = episodes(false, true)
export const TVSpoilers = episodes(true, true)
