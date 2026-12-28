import type { HandStep } from './hand-to-tv.ts'
import type { remoteLink, RemoteTv } from './remote-link.ts'
import {
  NEW_TV,
  googleCode,
  type NearTrouble,
  type NearTv,
  type WholeTvFrame,
} from './whole-tv.ts'

// Ver na TV on an Android TV whose Finder is closed (#4924). The phone opens
// Finder there by the remote protocol of the whole TV (`WholeTv.kt`), set up
// once with the code the TV shows. The link has a one-use code of the server;
// the TV's Finder gives it back, and only that says which TV this is. From
// there on it is any TV with Finder open. Nothing here keeps time: each wait
// says how long it is, and who shows it calls `late`.

export type OpenStep =
  | Extract<HandStep, { step: 'wait' }>
  /** Google's code, on the TV's screen. */
  | { step: 'code'; title: string; text: string; wrong: boolean }
/** Why it did not open: only its kind, for the player's last steps. */
export type OpenFailure =
  | Exclude<Extract<WholeTvFrame, { type: 'launch' }>['step'], 'sent'>
  | 'expired'
  | 'no_code'
  | 'no_finder'
  | 'household'
  | 'forgotten'
  | 'no-motor'

/** The TV answers the setup itself, in steps of its own. */
const SETUP_SECONDS = 45
/** An app that opens cold, on a slow TV. */
const OPEN_SECONDS = 20

/** What is said of it, by what opens the TV from here. */
type OpenWords = {
  failed: Record<OpenFailure, (tv: string) => string>
  /** Under the code's title. */
  code: string
  /** Under the list: how the search goes. */
  note: (trouble?: NearTrouble) => string
}

const SEARCHING = 'Procurando outras TVs ligadas nesta rede…'
const NOT_SEARCHED =
  'Não foi possível procurar outras TVs nesta rede. Abra a lista de novo.'

const PHONE: OpenWords = {
  failed: {
    away: (tv) =>
      `${tv} não respondeu. Veja se ela está ligada e no mesmo Wi-Fi do celular.`,
    'no-wifi': () => 'O celular está fora do Wi-Fi da TV.',
    unpaired: (tv) => `${tv} não reconhece mais este celular.`,
    changed: (tv) =>
      `Outra TV respondeu no lugar de ${tv}, e nada foi enviado a ela. Se você restaurou a TV, desfaça a configuração em Você › Controlar TV e tente de novo.`,
    unsupported: (tv) => `${tv} não aceita comandos deste celular.`,
    expired: () => 'A TV recusou o código, ou o tempo dele acabou.',
    no_code: () => 'Não foi possível falar com o Finder agora. Tente de novo.',
    no_finder: (tv) =>
      `O Finder não abriu em ${tv}. Veja se ele está instalado e conectado à sua Casa.`,
    household: () =>
      'Esta TV está em outra Casa, e nada foi enviado a ela. O celular precisa estar na mesma.',
    forgotten: () =>
      'A TV tinha removido este celular. Para voltar, tente de novo com o código dela.',
    'no-motor': () => 'O Finder parou de procurar TVs. Tente de novo.',
  },
  code: 'Digite o código de 6 letras e números que está na TV. É só desta vez neste celular. Para desfazer, abra Você › Controlar TV.',
  note: (trouble) =>
    trouble === 'denied'
      ? 'O Android não deixou o Finder procurar TVs nesta rede. Libere o acesso à rede local nos ajustes do app.'
      : trouble === 'no-wifi'
        ? 'Sem Wi-Fi: as TVs com o Finder fechado só aparecem na mesma rede delas.'
        : trouble === 'failed'
          ? NOT_SEARCHED
          : SEARCHING,
}

/** The site on a computer, by the Motor do filmes (#4937). */
export const COMPUTER: OpenWords = {
  failed: {
    ...PHONE.failed,
    away: (tv) =>
      `${tv} não respondeu. Veja se ela está ligada e na mesma rede do computador.`,
    'no-wifi': () => 'O computador está fora da rede da TV.',
    unpaired: (tv) => `${tv} não reconhece mais este computador.`,
    changed: (tv) =>
      `Outra TV respondeu no lugar de ${tv}, e nada foi enviado a ela. Se você restaurou a TV, desfaça a configuração em Controlar TV e tente de novo.`,
    unsupported: (tv) => `${tv} não aceita comandos deste computador.`,
    household: () =>
      'Esta TV está em outra Casa, e nada foi enviado a ela. Abra a página da Casa dela.',
    forgotten: () =>
      'A TV tinha removido este navegador. Para voltar, tente de novo com o código dela.',
    'no-motor': () =>
      'O Motor do filmes parou de responder. Veja se ele está aberto e tente de novo.',
  },
  code: 'Digite o código de 6 letras e números que está na TV. É só desta vez neste computador. Para desfazer, abra Controlar TV.',
  note: (trouble) =>
    trouble === 'get-motor'
      ? 'Para abrir o Finder numa TV em que ele está fechado, use o Motor do filmes neste computador.'
      : trouble === 'no-motor'
        ? 'O Motor do filmes não respondeu. Com ele aberto, o Finder abre também nas TVs em que está fechado.'
        : trouble === 'old-motor'
          ? 'Atualize o Motor do filmes para abrir o Finder também nas TVs em que ele está fechado.'
          : trouble === 'no-wifi'
            ? 'Este computador está sem rede: as TVs com o Finder fechado só aparecem na mesma rede delas.'
            : trouble === 'failed'
              ? NOT_SEARCHED
              : SEARCHING,
}

/** The TVs around whose Finder is not open. One is the same as an open one by
 * what an earlier code tied, or by its place on the network: never by name. */
export function closedTvs(
  open: readonly RemoteTv[],
  near: readonly NearTv[],
): { service: string; name: string }[] {
  return near
    .filter(
      (each) =>
        !open.some(
          ({ id, near }) =>
            id === each.tv ||
            (each.near !== undefined && near?.includes(each.near)),
        ),
    )
    .map(({ service, name }) => ({ service, name: name ?? service }))
}

export function tvOpener(
  link: Pick<
    ReturnType<typeof remoteLink>,
    'state' | 'subscribe' | 'call' | 'hangUp' | 'release'
  >,
  /** What speaks to the TV: the app's native side, as `wholeTv`'s, or the
   * Motor (`motor-tvs.ts`). */
  act: (action: string, body: object) => void,
  words = PHONE,
) {
  type Opening = {
    /** The setup on it, as the native side has it. */
    setup: string
    service: string
    name: string
    at: 'setup' | 'open'
    /** The code already went to the TV. */
    launched?: boolean
    tied?: boolean
    show: (step: OpenStep) => void
    fail: (words: string, reason: OpenFailure) => void
    opened: (tv: RemoteTv) => void
  }
  let near: readonly NearTv[] = []
  let trouble: NearTrouble | undefined
  let going: Opening | undefined
  const listeners = new Set<() => void>()
  const changed = () => listeners.forEach((listener) => listener())

  function leave() {
    const { opened } = link.state().call ?? {}
    going = undefined
    act('cancel', {})
    link.hangUp()
    // It opened as she gave up: the TV keeps nothing of it.
    if (opened && link.state().tv?.id === opened.id) link.release()
  }
  function fail(reason: OpenFailure) {
    if (!going) return
    const { name, fail: tell } = going
    leave()
    tell(words.failed[reason](name), reason)
  }
  function setUp(mine: Opening) {
    mine.at = 'setup'
    mine.launched = false
    link.hangUp()
    const { service, name } = mine
    mine.setup = NEW_TV + service
    mine.show({
      step: 'wait',
      words: `Pedindo o código a ${name}…`,
      seconds: SETUP_SECONDS,
    })
    act('pair', { tv: mine.setup, name, service })
  }
  function askCode({ name, show }: Opening, wrong: boolean) {
    show({
      step: 'code',
      title: `Código de ${name}`,
      text: words.code,
      wrong,
    })
  }
  function call(mine: Opening) {
    mine.at = 'open'
    const { setup, name, show } = mine
    show({
      step: 'wait',
      words: `Abrindo o Finder em ${name}…`,
      seconds: OPEN_SECONDS,
    })
    if (!link.call(setup.startsWith(NEW_TV) ? undefined : setup))
      fail('no_code')
  }

  link.subscribe(() => {
    if (going?.at !== 'open') return
    const { call, tv, frame } = link.state()
    // The connection fell, and the code with it.
    if (!call) return fail('no_code')
    if (call.refused === 'forgotten') act('forget', { tv: going.setup })
    if (call.refused) return fail(call.refused)
    if (call.code !== undefined && !going.launched) {
      going.launched = true
      act('launch', { tv: going.setup, code: call.code })
    }
    if (!call.opened) return
    const { id, name } = call.opened
    if (!going.tied) {
      going.tied = true
      act('tie', { from: going.setup, tv: id, name })
    }
    // What it plays comes right after it is taken.
    if (tv?.id !== id || !frame) return
    const { opened } = going
    going = undefined
    link.hangUp()
    opened(call.opened)
  })

  return {
    /** The TVs around, for `closedTvs`. */
    near: () => near,
    /** How the search goes, for under the list. */
    note: () => words.note(trouble),
    /** The player's list and the pages' (#4937) each hear it. */
    onChange(run: () => void) {
      listeners.add(run)
      return () => void listeners.delete(run)
    },
    /** Only while the list of Ver na TV is on the screen. */
    search: () => act('search', {}),
    stop: () => act('cancel', {}),
    going: () => !!going,
    open(service: string, hooks: Pick<Opening, 'show' | 'fail' | 'opened'>) {
      const { tv, name = service } =
        near.find((each) => each.service === service) ?? {}
      const mine: Opening = {
        setup: tv ?? '',
        service,
        name,
        at: 'setup',
        ...hooks,
      }
      going = mine
      if (tv === undefined) setUp(mine)
      else call(mine)
    },
    /** What she typed goes to the TV and is not kept. */
    code(typed: string) {
      if (going?.at !== 'setup') return
      const code = googleCode(typed)
      if (code === undefined) return askCode(going, true)
      going.show({
        step: 'wait',
        words: 'Conferindo o código…',
        seconds: SETUP_SECONDS,
      })
      act('code', { code })
    },
    cancel: () => {
      if (going) leave()
    },
    late: () => fail(going?.at === 'open' ? 'no_finder' : 'away'),
    receive(frame: WholeTvFrame) {
      if (frame.type === 'nearby') {
        near = frame.near ?? []
        trouble = frame.trouble
        if (trouble === 'no-motor') fail(trouble)
        return changed()
      }
      if (!going) return
      if (frame.type === 'setup' && going.at === 'setup') {
        const { step } = frame
        if (step === 'done') call(going)
        else if (step === 'code' || step === 'wrong')
          askCode(going, step === 'wrong')
        else if (step === 'expired' || step === 'away') fail(step)
      } else if (frame.type === 'launch' && going.at === 'open') {
        // The TV forgot this phone: its code brings it back.
        if (frame.step === 'unpaired') setUp(going)
        else if (frame.step !== 'sent') fail(frame.step)
      }
    },
  }
}
