import { PENDING_EDITS } from './edit-words'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { ask, type Question } from './question'
import { QuestionDialog } from './questions'
import { scanOutcome } from './scan-qr'
import { framed, phone, tv } from './story-rooms'

// Every kind of question the app asks (#2871), through `ask` as a screen
// does it: one answer, one that takes something away, three choices, and
// one with no text whose safe way out has a name of its own. A press
// outside, Back and the quiet choice cancel; only an answer acts.

export default { title: 'Screens/Questions', decorators: [framed] }

let answered = ''
const say = (words: string) => () => {
  answered = words
}

const CONFIRM: Question = {
  title: 'Vi até aqui',
  text: 'Marcar 6 episódios de Cais como vistos?',
  answers: [{ text: 'Confirmar', onPress: say('Confirmar') }],
}
const DANGER: Question = {
  title: 'Excluir "Para ver com a vó"?',
  text: 'A Lista sai para sempre.',
  answers: [{ text: 'Excluir', danger: true, onPress: say('Excluir') }],
}
const THREE: Question = {
  title: 'Há alterações suas neste aparelho.',
  text: PENDING_EDITS.leave.note,
  answers: [
    { text: 'Enviar e sair', onPress: say('Enviar') },
    { text: 'Descartar e sair', onPress: () => ask(DANGER) },
  ],
}
const NAMED: Question = {
  title: 'Passar a vez sem votar em tudo?',
  cancel: 'Continuar votando',
  answers: [{ text: 'Passar mesmo assim', onPress: say('Passar') }],
}

/** What Ler QR says when it opens nothing (#3038). */
function scanned(reading: object) {
  const { question } = scanOutcome(
    JSON.stringify(reading),
    'https://finder.temestudo.cloud',
    say('Abrir os ajustes'),
  )
  if (!question) throw new Error('Ler QR says nothing')
  return question
}

function Asks({ question }: { question: Question }) {
  return (
    <View className="items-start p-4">
      <Choice onPress={() => ask(question)}>
        <Text className={label}>Perguntar</Text>
      </Choice>
    </View>
  )
}

type Play = {
  canvas: { getByText(words: string): HTMLElement }
  userEvent: { click(node: Element): Promise<void> }
}

const shows = (words: string) => document.body.textContent.includes(words)

function expect(what: string, held: boolean) {
  if (!held) throw new Error('Expected ' + what)
}

/** The dialog opens over the story, outside its canvas. */
function choice(words: string) {
  const found = [
    ...document.querySelectorAll('[role=alertdialog] [role=button]'),
  ].find((node) => node.textContent === words)
  if (!found) throw new Error('No choice says ' + words)
  return found
}

async function open({ canvas, userEvent }: Play) {
  answered = ''
  await userEvent.click(canvas.getByText('Perguntar'))
}

const asks = (question: Question) => ({
  render: () => <Asks question={question} />,
  play: open,
})

/** The panel the TV opens; a story's Platform is the phone's. */
const onTv = (question: Question) => ({
  render: () => (
    <QuestionDialog question={question} television close={say('')} />
  ),
})

export const PhoneConfirm = { ...phone, ...asks(CONFIRM) }
export const PhoneDanger = { ...phone, ...asks(DANGER) }
export const PhoneThree = { ...phone, ...asks(THREE) }
export const PhoneNamed = { ...phone, ...asks(NAMED) }
export const PhoneCameraDenied = {
  ...phone,
  ...asks(scanned({ status: 'denied' })),
}
export const PhoneCameraBlocked = {
  ...phone,
  ...asks(scanned({ status: 'blocked' })),
}
export const PhoneNoCamera = {
  ...phone,
  ...asks(scanned({ status: 'unavailable' })),
}
export const PhoneOtherQr = {
  ...phone,
  ...asks(scanned({ status: 'read', text: 'https://example.org/' })),
}
export const TVConfirm = { ...tv, ...onTv(CONFIRM) }
export const TVDanger = { ...tv, ...onTv(DANGER) }
export const TVThree = { ...tv, ...onTv(THREE) }
export const TVNamed = { ...tv, ...onTv(NAMED) }

/** A press outside closes the question and runs none of its answers. */
export const PhoneOutside = {
  ...PhoneDanger,
  play: async (play: Play) => {
    await open(play)
    expect('the question', shows('A Lista sai para sempre.'))
    const outside = document.elementFromPoint(5, 5)
    if (!outside) throw new Error('Nothing outside the question')
    await play.userEvent.click(outside)
    expect('no question left', !shows('A Lista sai para sempre.'))
    expect('no answer', answered === '')
  },
}

/** An answer closes the question it answers, and may ask the next one. */
export const PhoneNext = {
  ...PhoneThree,
  play: async (play: Play) => {
    await open(play)
    await play.userEvent.click(choice('Descartar e sair'))
    expect('the next question', shows('A Lista sai para sempre.'))
    await play.userEvent.click(choice('Excluir'))
    expect('no question left', !shows('A Lista sai para sempre.'))
    expect('the answer', answered === 'Excluir')
  },
}
