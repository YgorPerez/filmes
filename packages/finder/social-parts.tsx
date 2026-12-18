import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Alert, Text, TextInput, View } from 'react-native'
import { Choice, label, link } from './access'
import { Artwork, accent, alert, body, heading, surface } from './cinema'
import { theme } from './theme'
import type { PersonalClient } from './personal'
import {
  FLAG_REASON_LABELS,
  type FlagReasonView,
  type SocialAction,
  type SocialActions,
} from './social-views'

// The pieces Você, Amigos and Listas share on the phone (#2155): where a tap goes, a card with its poster, the
// text field, the loading and failing lines, and the act of an action with what the server says back.

/** A screen of Você, Amigos and Listas over the tabs, opened by a tap and closed by Voltar. */
export type SocialRoute =
  | { kind: 'profile'; handle: string; asFollower?: boolean }
  | { kind: 'list'; id: string; owner: string }
  | { kind: 'reactions'; target: string; title: string }
  | {
      kind: 'follows'
      handle: string
      name: string
      side: 'followers' | 'following'
    }
  | { kind: 'stats' }

/** What a screen needs to read, act and open another. */
export type SocialNav = {
  account: PersonalClient
  me: string
  go: (route: SocialRoute) => void
}

export const cardStyle = {
  gap: 4,
  padding: 12,
  borderRadius: theme.radius.md,
  backgroundColor: surface,
} as const

/** A title's poster, small, beside its card. */
export function Cover({
  film,
  title,
  poster,
}: {
  film: string
  title: string
  poster: string | null | undefined
}) {
  return (
    <View style={{ width: 64 }}>
      <Artwork film={{ id: film, title, poster: poster ?? null }} />
    </View>
  )
}

/** A card of the Entrada pessoal: a poster, a title, the line under it, and what she wrote, the spoiler folded until
 * asked; `children` under it (Curtir, comments). */
export function EntryCard({
  headline,
  title,
  details,
  text,
  spoiler,
  cover,
  children,
}: {
  headline?: ReactNode
  title: string
  details: string
  text: string | null
  spoiler: boolean
  cover?: ReactNode
  children?: ReactNode
}) {
  const [shown, setShown] = useState(false)
  return (
    <View style={{ ...cardStyle, flexDirection: 'row', gap: 12 }}>
      {cover}
      <View style={{ flex: 1, gap: 4 }}>
        {headline}
        <Text className={label}>{title}</Text>
        {details !== '' && <Text className={body}>{details}</Text>}
        {text && (!spoiler || shown) && <Text className={body}>{text}</Text>}
        {text && spoiler && !shown && (
          <Choice quiet onPress={() => setShown(true)}>
            <Text className={label}>Mostrar spoiler</Text>
          </Choice>
        )}
        {children}
      </View>
    </View>
  )
}

export const titled = (film: { title: string; year: number | null }) =>
  film.year ? `${film.title} (${film.year})` : film.title

/** A block the size of a card while a read goes. */
export const Busy = () => (
  <View
    accessibilityState={{ busy: true }}
    style={{ height: 96, backgroundColor: surface, borderRadius: 8 }}
  />
)

export const Failed = ({ children }: { children: ReactNode }) => (
  <Text accessibilityRole="alert" className={alert}>
    {children}
  </Text>
)

/** A text she types: a comment, a Lista's title, a name to find. */
export function Field({
  title,
  value,
  change,
  limit,
  multiline = false,
}: {
  title: string
  value: string
  change: (text: string) => void
  limit: number
  multiline?: boolean
}) {
  return (
    <TextInput
      accessibilityLabel={title}
      placeholder={title}
      placeholderTextColor={theme.color.fg2}
      selectionColor={accent}
      maxLength={limit}
      multiline={multiline}
      value={value}
      onChangeText={change}
      className={label}
      style={{
        minHeight: 52,
        padding: 12,
        backgroundColor: surface,
        borderWidth: 1,
        borderColor: theme.color.lineStrong,
        borderRadius: theme.radius.md,
        alignSelf: 'stretch',
      }}
    />
  )
}

/** What a refused action says, by the server's code. */
const REFUSALS: Readonly<Record<string, string>> = {
  name_required: 'Dê um título à Lista.',
  name_too_long: 'O título passa de 100 letras.',
  too_many_films: 'Uma Lista tem no máximo 500 filmes.',
  text_required: 'Escreva alguma coisa.',
  text_too_long: 'O texto passou do tamanho.',
  rate_limited: 'Muitas ações seguidas. Espere um pouco.',
  self_heart: 'Você não curte o que é seu.',
  self_follow: 'Esse é o seu Perfil.',
  self_block: 'Esse é o seu Perfil.',
}

/** What she sees when an action could not be done. */
export function refusalOf(error: unknown) {
  const code = error instanceof Object && 'code' in error ? error.code : ''
  const message =
    error instanceof Object && 'message' in error ? String(error.message) : ''
  if (code === 'missing') return 'Isso não está mais aqui.'
  if (code === 'refused') return REFUSALS[message] ?? 'Não deu para fazer isso.'
  return 'Sem conexão. Tente de novo.'
}

/** One action at a time, with what it says when refused: `run` resolves to whether it was done. */
export function useAct(account: PersonalClient) {
  const [failed, setFailed] = useState<string | null>(null)
  const run = useCallback(
    async <A extends SocialAction>(
      action: A,
      body: SocialActions[A],
    ): Promise<{ ok: true; id?: string } | null> => {
      setFailed(null)
      try {
        const done = await account.act(action, body)
        return 'ok' in done ? done : null
      } catch (error) {
        setFailed(refusalOf(error))
        return null
      }
    },
    [account],
  )
  return { failed, run }
}

/** A read, the first on open and again on `reload`. */
export function useRead<T>(read: () => Promise<T>) {
  const [value, setValue] = useState<T | 'busy' | 'failed' | 'missing'>('busy')
  const reload = useCallback(() => {
    void read().then(setValue, (error: unknown) =>
      setValue(
        error instanceof Object && 'code' in error && error.code === 'missing'
          ? 'missing'
          : 'failed',
      ),
    )
  }, [read])
  useEffect(reload, [reload])
  return { value, reload, set: setValue }
}

export const backChoice = (back: () => void, words = 'Voltar') => (
  <Choice quiet onPress={back}>
    <Text className={link}>{words}</Text>
  </Choice>
)

/** Curtir on an item, and its comments: a heart she gives or takes back, and the way to read and write them. */
export function ReactLine({
  nav,
  target,
  title,
  hearts,
  comments,
}: {
  nav: SocialNav
  target: string
  title: string
  hearts: number
  comments: number
}) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      <Choice
        quiet
        onPress={() => nav.go({ kind: 'reactions', target, title })}
      >
        <Text className={label}>
          {hearts > 0 || comments > 0
            ? `Curtir e comentar (${hearts} · ${comments})`
            : 'Curtir e comentar'}
        </Text>
      </Choice>
    </View>
  )
}

const REASONS = Object.entries(FLAG_REASON_LABELS) as [FlagReasonView, string][]

/** Denunciar: the reason, and "Outro" asks what. */
export function FlagChoices({
  target,
  act,
  done,
}: {
  target: string
  act: ReturnType<typeof useAct>
  done: () => void
}) {
  const [reason, setReason] = useState<FlagReasonView | null>(null)
  const [text, setText] = useState('')
  async function send() {
    if (!reason) return
    const sent = await act.run('denunciar', {
      target,
      reason,
      ...(text.trim() && { text: text.trim() }),
    })
    if (sent) {
      Alert.alert('Denúncia enviada', 'Um admin vai olhar.')
      done()
    }
  }
  return (
    <View style={{ gap: 8 }}>
      <Text className={label}>Por que denunciar?</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {REASONS.map(([key, words]) => (
          <Choice
            key={key}
            selected={reason === key}
            onPress={() => setReason(key)}
          >
            <Text className={label}>{words}</Text>
          </Choice>
        ))}
      </View>
      {reason === 'other' && (
        <Field
          title="O que aconteceu?"
          value={text}
          change={setText}
          limit={1000}
          multiline
        />
      )}
      <Choice primary onPress={() => void send()}>
        <Text className={label}>Denunciar</Text>
      </Choice>
    </View>
  )
}

/** A heading of a section. */
export const Heading = ({ children }: { children: ReactNode }) => (
  <Text accessibilityRole="header" className={heading}>
    {children}
  </Text>
)
