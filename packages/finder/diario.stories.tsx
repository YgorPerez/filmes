import { PersonalArea } from './personal-screens'
import { ScreenFrame } from './story-screen'
import { diaryFits } from './story-diary-fit'
import {
  framed,
  framedLargeText,
  framedNarrowLargeText,
  phone,
  tv,
} from './story-rooms'
import { TvSocial } from './tv-social'
import { ACCOUNT, ORIGIN, TV_CLIENT } from './story-you'

// The Diário on the phone and the TV (#2983): what Ana watched, by month, in
// posters, with the episodes of her series in one row above. The phone reads it as her
// Conta, from Sua Conta; the TV, as the Casa's profile, from the menu.

export default {
  title: 'Screens/Diario',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

export const Phone = {
  ...phone,
  play: () => diaryFits(),
  render: () => (
    <ScreenFrame television={false} tab="you">
      <PersonalArea
        initial={{ person: 'ana', kind: 'history' }}
        viewer="ana"
        friendsOnly={false}
        account={ACCOUNT}
        openUrl={press}
        back={press}
        accountChanged={press}
        openTitle={press}
      />
    </ScreenFrame>
  ),
}

export const TV = {
  ...tv,
  play: () => diaryFits(),
  render: () => (
    <ScreenFrame television tab="you">
      <TvSocial
        origin={ORIGIN}
        section="history"
        client={TV_CLIENT}
        person="ana"
        from="Você"
        back={press}
        openTitle={press}
      />
    </ScreenFrame>
  ),
}

/** The smallest posters with the largest system font (#3180): the Nota, "4,5" too, stays on the poster and the day under
 * it, on one line each. */
export const PhoneLargeText = {
  ...Phone,
  decorators: [framedNarrowLargeText],
}

export const TVLargeText = { ...TV, decorators: [framedLargeText] }

type Play = { userEvent: { click: (element: Element) => Promise<void> } }

/** What the page or the sheet over it shows by this name, once it is there. */
async function named(words: string) {
  for (let i = 0; i < 90; i++) {
    const found = [
      ...document.querySelectorAll('[aria-label], [role="button"], div'),
    ].find(
      (node) =>
        node.getAttribute('aria-label')?.startsWith(words) ||
        node.textContent === words,
    )
    if (found) return found
    await new Promise(requestAnimationFrame)
  }
  throw new Error('No ' + words)
}

const pressed =
  (...names: string[]) =>
  async ({ userEvent }: Play) => {
    for (const name of names.slice(0, -1))
      await userEvent.click(await named(name))
    await named(names.at(-1)!)
  }

/** Only the anime, then none of them (#3189): the seat goes around
 * Explorar's three taps, and the Diário under it is read again. */
const cutByAnime = pressed('Anime', 'Anime, incluído', 'Anime, excluído')

export const PhoneAnime = {
  ...Phone,
  play: pressed('Anime', 'Anime, incluído'),
}

export const TVNoAnime = { ...TV, play: cutByAnime }

/** An entry in its sheet, with Editar and Apagar. */
export const PhoneEntry = {
  ...Phone,
  play: pressed('O Farol de Areia (2012), Suna no Tōdai, 19 nov', 'Apagar'),
}

/** Its form, already filled. */
export const PhoneEditing = {
  ...Phone,
  play: pressed(
    'O Farol de Areia (2012), Suna no Tōdai, 19 nov',
    'Editar',
    'Salvar',
  ),
}

/** An import's entry says where to change it, and offers nothing else. */
export const TVEntry = {
  ...TV,
  play: pressed('Cais (2008), 13 nov', 'Veio do Letterboxd: mude lá.'),
}

export const TVPairEntry = { ...TV, play: PhoneEntry.play }

export const TVEditing = {
  ...TV,
  play: pressed(
    'O Farol de Areia (2012), Suna no Tōdai, 19 nov',
    'Editar',
    'Salvar',
  ),
}
