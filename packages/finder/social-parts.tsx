import { titled as withYear } from './profile-words'
import { titleLine } from './title-card'
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Platform, Pressable, Text, View } from 'react-native'
import { Image } from './image'
import { listRead } from './app-openings'
import { Choice, label, primaryLabel } from './access'
import { Artwork, alert, body } from './cinema'
import type { Filters } from './discovery'
import { FEED_ITEM } from './feed-words'
import { NotOpened } from './not-opened'
import { useColors } from './palette'
import { Skeleton } from './ui/skeleton'
import { appendPage, countsText, type PersonalClient } from './personal'
import {
  FLAG_REASON_LABELS,
  type BlockHeadView,
  type FlagReasonView,
  type SocialAction,
  type SocialActions,
  type SocialCounts,
  type SocialPerson,
} from './social-views'
import { Stars } from './star-scale'
import { TextField } from './text-field'
import { cn } from './cn'
import { ReadingRow } from './page-parts'
import { Button } from './ui/button'
import { toast } from './toast'

// The pieces Você, Amigos and Listas share on the phone (#2155): where a tap goes, a card with its poster, the
// text field, the loading and failing lines, and the act of an action with what the server says back.

/** A screen of Você, Amigos and Listas over the tabs, opened by a tap and closed by Voltar. */
export type SocialRoute =
  | { kind: 'profile'; handle: string; asFollower?: boolean }
  | { kind: 'list'; id: string; owner: string }
  | { kind: 'block'; person: SocialPerson; block: BlockHeadView }
  | { kind: 'diary'; handle: string; name: string; asFollower?: boolean }
  | { kind: 'reactions'; target: string; title: string }
  | {
      kind: 'follows'
      handle: string
      name: string
      side: 'followers' | 'following'
    }
  | { kind: 'import'; name: string }
  | { kind: 'stats' }
  | { kind: 'review' }
  /** Where her own Favoritos change (#3197). */
  | { kind: 'favorites' }
  /** Adicionar amigos (#3200). */
  | { kind: 'people' }
  /** On a phone in no Casa (#3684). */
  | { kind: 'toWatch' }
  | { kind: 'history' | 'lists' }

/** What a screen needs to read, act and open another. */
export type SocialNav = {
  account: PersonalClient
  me: string
  actor: string
  paired?: boolean
  /** Where the Avatars are, when the account does not say (a paired one). */
  origin?: string
  go: (route: SocialRoute) => void
  /** Opens a title's page, once her shelves are behind it (#2885). */
  openTitle?: OpenTitle
  /** Opens Explorar with these filters (#3195). */
  explore?: (filters: Filters) => void
}

export type OpenTitle = (id: string) => void

/** A card of the Entrada pessoal: its poster beside its words. */
export const card = 'flex-row gap-3 rounded-md bg-sunken p-3'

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
    <View className="w-16">
      <Artwork
        film={{ id: film, title, poster: poster ?? null }}
        lettering="small"
      />
    </View>
  )
}

/** A card of the Entrada pessoal: a poster, a title, the line under it, and what she wrote, the spoiler folded until
 * asked; `children` under it (Curtir, comments). */
export function EntryCard({
  headline,
  title,
  rating = null,
  details,
  text,
  spoiler,
  cover,
  open,
  children,
}: {
  headline?: ReactNode
  title: string
  /** Her Nota, 1 to 10, drawn under the title. */
  rating?: number | null
  details: string
  text: string | null
  spoiler: boolean
  cover?: ReactNode
  /** Opens the title: its name is then a button, and its poster takes a
   * tap (#2885). */
  open?: () => void
  children?: ReactNode
}) {
  const [shown, setShown] = useState(false)
  const folded = Boolean(text) && spoiler && !shown
  const words = (
    <>
      <Text className={label}>{title}</Text>
      {rating !== null && <Stars rating={rating} />}
      {details !== '' && <Text className={body}>{details}</Text>}
    </>
  )
  const rest = (
    <>
      {text && !folded && <Text className={body}>{text}</Text>}
      {folded && (
        <Choice quiet onPress={() => setShown(true)}>
          <Text className={label}>Mostrar spoiler</Text>
        </Choice>
      )}
      {children}
    </>
  )
  if (open)
    return (
      <View className={card}>
        {cover && (
          // Touch only: the name is the one stop of the remote and the reader.
          <Pressable focusable={false} accessible={false} onPress={open}>
            {cover}
          </Pressable>
        )}
        <View className="flex-1 gap-1">
          {headline}
          <Button
            size="card"
            focusable
            accessibilityLabel={title}
            className="m-[-6px] justify-start gap-1"
            // The spoiler's button leaves with its press, and the remote
            // needs a place to stand.
            hasTVPreferredFocus={shown}
            onPress={open}
          >
            {words}
          </Button>
          {rest}
        </View>
      </View>
    )
  const content = (
    <>
      {cover}
      <View className="flex-1 gap-1">
        {headline}
        {words}
        {rest}
      </View>
    </>
  )
  // With nothing to press in it, the TV's remote stops on the card itself.
  return headline || children || folded ? (
    <View className={card}>{content}</View>
  ) : (
    <ReadingRow preferred={shown} className={cn(card, 'p-[9px]')}>
      {content}
    </ReadingRow>
  )
}

export const titled = (film: {
  title: string
  secondTitle?: string
  year: number | null
}) =>
  titleLine({
    title: withYear(film.title, film.year),
    secondTitle: film.secondTitle,
  })

/** A block the size of a card while a read goes. */
export const Busy = () => (
  <View
    accessible
    accessibilityLabel="Carregando"
    accessibilityState={{ busy: true }}
    className="h-24 gap-2"
  >
    <Skeleton className="h-5 w-1/3" />
    <Skeleton className="h-4 w-full" />
    <Skeleton className="h-4 w-4/5" />
  </View>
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
  television = Platform.isTV,
}: {
  title: string
  value: string
  change: (text: string) => void
  limit: number
  multiline?: boolean
  television?: boolean
}) {
  return (
    <TextField
      label={title}
      television={television}
      maxLength={limit}
      multiline={multiline}
      value={value}
      onChangeText={change}
    />
  )
}

/** What a refused action says, by the server's code. */
const REFUSALS: Readonly<Record<string, string>> = {
  name_required: 'Dê um título à Lista.',
  name_too_long: 'O título passa de 100 letras.',
  too_many_films: 'Uma Lista tem no máximo 500 títulos.',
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

type ActAccount = Pick<PersonalClient, 'act'>

/** One action at a time, with what it says when refused: `run` resolves to whether it was done. */
export function useAct(account: ActAccount) {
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
  const ask = useCallback(() => {
    const asked = read()
    void asked.then(setValue, (error: unknown) =>
      setValue(
        error instanceof Object && 'code' in error && error.code === 'missing'
          ? 'missing'
          : 'failed',
      ),
    )
    return asked
  }, [read])
  useEffect(() => listRead(ask()), [ask])
  const reload = useCallback(() => void ask(), [ask])
  /** The read again from its skeleton, for a page that did not open. */
  const again = useCallback(() => {
    setValue('busy')
    void ask()
  }, [ask])
  /** She is back on the page (#3416): what it shows stays until the read
   * brings another, or when it does not come. */
  const revisit = useCallback(() => {
    setValue((shown) => (unread(shown) ? 'busy' : shown))
    void read().then(setValue, () =>
      setValue((shown) => (unread(shown) ? 'failed' : shown)),
    )
  }, [read])
  return { value, reload, again, revisit, set: setValue }
}

const unread = (value: unknown) =>
  value === 'busy' || value === 'failed' || value === 'missing'

/** Runs `again` when she comes back to a page of a tab, which `visit` counts
 * (#3416): not as the page first opens, whose own read is on its way. */
export function useVisit(visit: number | undefined, again: () => void) {
  const seen = useRef(visit)
  const step = useEffectEvent(again)
  useEffect(() => {
    if (seen.current === visit) return
    seen.current = visit
    step()
  }, [visit])
}

export type Page<T> = { items: readonly T[]; next: string | null }

/** The pages of a list, read through her Conta: the first on open, the next on "Carregar mais". */
export function usePages<T>(
  read: (before?: string | null) => Promise<Page<T>>,
) {
  const [pages, setPages] = useState<Page<T> | null>(null)
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed'>('busy')
  const fetchPage = useCallback(
    (shown: Page<T> | null) => {
      const asked = read(shown?.next)
      void asked.then(
        (page) => {
          setPages(appendPage(shown, page))
          setStatus('idle')
        },
        () => setStatus('failed'),
      )
      return listRead(asked)
    },
    [read],
  )
  useEffect(() => fetchPage(null), [fetchPage])
  const more = () => {
    setStatus('busy')
    fetchPage(pages)
  }
  /** She is back on the list (#3416): it stays as it is, with the pages she
   * brought, unless its start changed. */
  const revisit = () => {
    if (!pages) return more()
    void read().then(
      (page) =>
        setPages((shown) => (shown && startsWith(shown, page) ? shown : page)),
      // The list she sees stays; her next visit reads it again.
      () => undefined,
    )
  }
  return { pages, status, more, revisit }
}

const startsWith = <T,>(shown: Page<T>, { items }: Page<T>) =>
  JSON.stringify(shown.items.slice(0, items.length)) === JSON.stringify(items)

/** The foot of a list read by pages: what it waits for, why it stopped, and the way to the next. */
export function PagesFoot({
  list: { pages, status, more },
}: {
  list: ReturnType<typeof usePages>
}) {
  return (
    <>
      {status === 'busy' && <Busy />}
      {status === 'failed' &&
        (pages ? (
          <Failed>Não deu para trazer mais.</Failed>
        ) : (
          <NotOpened again={more} />
        ))}
      {status !== 'busy' && pages?.next && (
        <Choice onPress={more}>
          <Text className={label}>Carregar mais</Text>
        </Choice>
      )}
    </>
  )
}

const HEART = { uri: 'asset:/heart.png' }
const HEART_FULL = { uri: 'asset:/heart-full.png' }
const COMMENT = { uri: 'asset:/comment.png' }

/** The heart, given here, and the balloon, which opens the comments (#2960), each with its count. A profile without a Conta reads the counts. */
export function HeartLine({
  nav,
  target,
  title,
  counts,
  given: tell,
}: {
  nav: Pick<SocialNav, 'go'> & { account: ActAccount; readOnly?: boolean }
  target: string
  title: string
  counts: SocialCounts | undefined
  /** Her heart went through: for a piece that leaves the page with it. */
  given?: (hearted: boolean) => void
}) {
  const colors = useColors()
  const act = useAct(nav.account)
  const [given, setGiven] = useState<boolean | null>(null)
  if (!counts) return null
  if (nav.readOnly) {
    const said = countsText(counts)
    return said ? <Text className={body}>{said}</Text> : null
  }
  const before = counts.hearted ?? false
  const hearted = given ?? before
  const hearts = counts.hearts + Number(hearted) - Number(before)
  const open = () => nav.go({ kind: 'reactions', target, title })
  const heart = async () => {
    setGiven(!hearted)
    if (await act.run('curtir', { target, on: !hearted })) tell?.(!hearted)
    else setGiven(hearted)
  }
  return (
    <>
      <View className="flex-row gap-2">
        <Choice
          quiet
          checked={hearted}
          accessibilityLabel={`${FEED_ITEM.heart}, ${FEED_ITEM.hearts(hearts)}`}
          onPress={counts.hearted === undefined ? open : () => void heart()}
        >
          <Count
            source={hearted ? HEART_FULL : HEART}
            tint={hearted ? colors.brandInk : colors.fg2}
            n={hearts}
          />
        </Choice>
        <Choice
          quiet
          accessibilityLabel={`${FEED_ITEM.comment}, ${FEED_ITEM.comments(counts.comments)}`}
          onPress={open}
        >
          <Count source={COMMENT} tint={colors.fg2} n={counts.comments} />
        </Choice>
      </View>
      {act.failed && <Failed>{act.failed}</Failed>}
    </>
  )
}

/** An icon and how many, nothing for none. */
const Count = ({
  source,
  tint,
  n,
}: {
  source: { uri: string }
  tint: string
  n: number
}) => (
  <View className="flex-row items-center gap-1.5">
    <Image source={source} tintColor={tint} className="size-6" />
    {n > 0 && (
      <Text className="text-title-s text-fg-2 tabular-nums">
        {n.toLocaleString('pt-BR')}
      </Text>
    )}
  </View>
)

/** The way to hearts and comments where no count was read: a Lista's page, a Perfil's Histórico. */
export function ReactLine({
  nav,
  target,
  title,
  own = false,
}: {
  nav: SocialNav
  target: string
  title: string
  /** What is hers takes no heart of hers: there she reads the others'. */
  own?: boolean
}) {
  return (
    <View className="flex-row flex-wrap gap-2">
      <Choice
        quiet
        onPress={() => nav.go({ kind: 'reactions', target, title })}
      >
        <Text className={label}>
          {own ? 'Curtidas e comentários' : 'Curtir e comentar'}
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
      toast('Denúncia enviada. Um admin vai olhar.')
      done()
    }
  }
  return (
    <View className="gap-2">
      <Text className={label}>Por que denunciar?</Text>
      <View className="flex-row flex-wrap gap-2">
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
        <Text className={primaryLabel}>Denunciar</Text>
      </Choice>
    </View>
  )
}
