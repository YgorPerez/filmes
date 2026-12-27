// Contar como foi on the phone and the TV (#2958, map #2937 D30), as the
// site's `/sessoes/<sessao>/contar`: the Cartaz's films as posters; a tap
// folds them into the film chosen, with each Presente's stars under it.
import { titleLine } from './title-card'
import { useState } from 'react'
import { Share, Text, View } from 'react-native'
import { Choice, label, primaryLabel } from './access'
import { alert, Artwork, body } from './cinema'
import { cn } from './cn'
import { PageTitle, SectionTitle } from './page-parts'
import type { SessionAccess } from './session-access'
import { StarScale } from './star-scale'
import {
  TELL,
  type TellAnswer,
  type TellFilm,
  type TellForm,
  type TellLevel,
  type Told,
} from './tell'
import { TextField } from './text-field'
import { useViewport } from './viewport-root'

/** What opens the screen. It reads the Sessão first, so a tap that finds no
 * network stays here and says so. */
export function TellButton({
  access,
  session,
  told = false,
  primary = false,
  preferred = false,
  open,
}: {
  access: SessionAccess
  session: string
  /** It was told: the button corrects it. */
  told?: boolean
  /** Telling how it went is what this page is for now. */
  primary?: boolean
  /** The TV's focus lands on it. */
  preferred?: boolean
  open: (form: TellForm) => void
}) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const read = async () => {
    if (state === 'busy') return
    setState('busy')
    try {
      const form = await access.form(session)
      setState('idle')
      open(form)
    } catch {
      setState('failed')
    }
  }
  return (
    <View className="gap-2">
      <Choice
        primary={primary}
        preferred={preferred}
        onPress={() => void read()}
      >
        <Text className={primary ? primaryLabel : label}>
          {state === 'busy' ? 'Abrindo…' : told ? TELL.correct : TELL.title}
        </Text>
      </Choice>
      {state === 'failed' && (
        <Text accessibilityRole="alert" className={alert}>
          Não deu para abrir. Confira a conexão e tente de novo.
        </Text>
      )}
    </View>
  )
}

/** The film of the night, and whether its posters are open. */
type Pick = {
  /** null is "não vimos nada"; absent, nothing yet. */
  film?: TellFilm | null
  choose: (film: TellFilm | null) => void
}

/** The posters in lines of three, or of five on the TV and a wide phone. */
function Posters({
  films,
  pick,
  television,
  preferred = false,
}: {
  films: readonly TellFilm[]
  pick: Pick
  television: boolean
  /** The TV's focus starts on the chosen one, or on the first. */
  preferred?: boolean
}) {
  const { width } = useViewport()
  const chosen = films.findIndex((film) => film.id === pick.film?.id)
  return (
    // A card's box holds its focus ring: 6px of the 12 between two posters.
    <View className="-mx-1.5 flex-row flex-wrap gap-y-2">
      {films.map((film, index) => (
        <View
          key={film.id}
          className={television || width >= 600 ? 'w-1/5' : 'w-1/3'}
        >
          <Choice
            card
            selected={index === chosen}
            preferred={preferred && index === Math.max(chosen, 0)}
            accessibilityLabel={titleLine(film)}
            onPress={() => pick.choose(film)}
          >
            <View className="gap-1.5">
              <Artwork film={film} lettering />
              <Text numberOfLines={2} className="text-title-s text-fg">
                {titleLine(film)}
              </Text>
            </View>
          </Choice>
        </View>
      ))}
    </View>
  )
}

/** "Outro título": the Catálogo by its title or its IMDb id. */
function OtherFilm({
  access,
  person,
  pick,
  television,
}: {
  access: SessionAccess
  person: string
  pick: Pick
  television: boolean
}) {
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<readonly TellFilm[]>()
  const [failed, setFailed] = useState(false)
  const search = async () => {
    if (query.trim().length < 2) return
    setFailed(false)
    try {
      const films = await access.search(person, query)
      setFound(
        films.slice(0, 10).map(({ id, title, secondTitle, year, poster }) => ({
          id,
          title,
          ...(secondTitle && { secondTitle }),
          ...(year && { year }),
          ...(poster && { poster }),
        })),
      )
    } catch {
      setFailed(true)
    }
  }
  return (
    <View className="gap-3">
      <TextField
        label={TELL.search}
        television={television}
        start
        value={query}
        onChangeText={setQuery}
        maxLength={80}
        returnKeyType="search"
        onSubmitEditing={() => void search()}
      />
      <Choice onPress={() => void search()}>
        <Text className={label}>Buscar</Text>
      </Choice>
      {failed && (
        <Text accessibilityRole="alert" className={alert}>
          Não deu para buscar agora. Tente de novo.
        </Text>
      )}
      {found &&
        (found.length ? (
          <Posters films={found} pick={pick} television={television} />
        ) : (
          <Text className={body}>Nada no Catálogo com esse nome.</Text>
        ))}
    </View>
  )
}

/** The films, and the two ways out of them. */
function FilmGrid({
  form,
  access,
  pick,
  television,
}: {
  form: TellForm
  access: SessionAccess
  pick: Pick
  television: boolean
}) {
  const alone = form.people.length === 1
  const left = form.earlier.some((film) => film.id === pick.film?.id)
  const [earlier, showEarlier] = useState(left)
  const [searching, search] = useState(false)
  return (
    <View className="gap-3">
      <Posters
        films={form.films}
        pick={pick}
        television={television}
        preferred={!left}
      />
      {form.earlier.length > 0 && (
        <Choice expanded={earlier} onPress={() => showEarlier(!earlier)}>
          <Text className={label}>{TELL.earlier(form.earlier.length)}</Text>
        </Choice>
      )}
      {earlier && (
        <Posters
          films={form.earlier}
          pick={pick}
          television={television}
          preferred={left}
        />
      )}
      <View className="flex-row gap-3">
        <View className="flex-1">
          <Choice expanded={searching} onPress={() => search(!searching)}>
            <Text className={label}>{TELL.other}</Text>
          </Choice>
        </View>
        <View className="flex-1">
          <Choice
            selected={pick.film === null}
            onPress={() => pick.choose(null)}
          >
            <Text className={label}>{TELL.nothing(alone)}</Text>
          </Choice>
        </View>
      </View>
      {searching && (
        <OtherFilm
          access={access}
          person={form.people[0]!.person}
          pick={pick}
          television={television}
        />
      )}
    </View>
  )
}

/** The film chosen, beside its poster, with the way back to the others. */
function ChosenFilm({
  film,
  alone,
  change,
  preferred,
}: {
  film: TellFilm | null
  alone: boolean
  change: () => void
  preferred: boolean
}) {
  return (
    <View className="flex-row items-center gap-4">
      {film && (
        <View className="w-24">
          <Artwork film={film} lettering />
        </View>
      )}
      <View className="flex-1 items-start gap-2">
        <Text className="text-title-l text-fg">
          {film ? titleLine(film) : TELL.nothing(alone)}
        </Text>
        {film?.year && <Text className={body}>{film.year}</Text>}
        <Choice preferred={preferred} onPress={change}>
          <Text className={label}>{TELL.change}</Text>
        </Choice>
      </View>
    </View>
  )
}

const LEVELS = Object.keys(TELL.levels) as TellLevel[]

/** One Presente: her stars, or a Relato when nobody knows her Nota. */
function Reaction({
  person: { person, name, you },
  answer,
  give,
  own,
  focus,
}: {
  person: TellForm['people'][number]
  answer: TellAnswer
  give: (answer: TellAnswer) => void
  /** The Nota she gave on Como foi about this film: said as hers. */
  own: number | undefined
  /** The TV's focus starts on her stars. */
  focus: boolean
}) {
  const [reporting, report] = useState(!!answer.level)
  const who = you ? TELL.you : name
  if (own !== undefined)
    return <Text className={body}>{TELL.theirOwn(who, own)}</Text>
  return (
    <View className="gap-2">
      <StarScale
        title={who}
        rating={answer.rating}
        focus={focus}
        // The same half again takes it off, as on the Cartaz.
        choose={(rating) =>
          give(rating === answer.rating ? { person } : { person, rating })
        }
      />
      {!you && (
        <View
          // The quiet words, not their box, stand on the margin.
          className={cn('flex-row flex-wrap gap-2', !reporting && '-ml-3')}
        >
          {reporting ? (
            LEVELS.map((level) => (
              <Choice
                key={level}
                compact
                selected={answer.level === level}
                onPress={() =>
                  give(answer.level === level ? { person } : { person, level })
                }
              >
                <Text className={label}>{TELL.levels[level]}</Text>
              </Choice>
            ))
          ) : (
            <Choice compact quiet onPress={() => report(true)}>
              <Text className={label}>{TELL.ratingUnknown}</Text>
            </Choice>
          )}
        </View>
      )}
    </View>
  )
}

/** In a Sessão of séries, the last episode of the night (#523): one step
 * back or on, from the one it starts at. */
function EpisodeChoice({
  episodes,
  episode,
  choose,
}: {
  episodes: NonNullable<TellForm['shows']>[string]['episodes']
  episode: string | undefined
  choose: (episode: string) => void
}) {
  const at = Math.max(
    0,
    episodes.findIndex((e) => e.episode === episode),
  )
  const step = (by: number, name: string) => {
    const to = episodes[at + by]
    return (
      <View className="flex-1">
        <Choice disabled={!to} onPress={() => to && choose(to.episode)}>
          <Text className={cn(label, !to && 'text-fg-2')}>{name}</Text>
        </Choice>
      </View>
    )
  }
  return (
    <View className="gap-3">
      <SectionTitle>{TELL.episode}</SectionTitle>
      <Text accessibilityLiveRegion="polite" className="text-title-s text-fg">
        {episodes[at]!.label}
      </Text>
      <View className="flex-row gap-3">
        {step(-1, 'Anterior')}
        {step(1, 'Próximo')}
      </View>
    </View>
  )
}

/** The Notas from Como foi that another film takes off, said before it
 * does (#1452). */
function dropped(form: TellForm, film: TellFilm | null) {
  const rated = form.film
  if (!rated || rated.id === film?.id) return []
  const chosen = film
    ? titleLine(film)
    : `“${TELL.nothing(form.people.length === 1)}”`
  return form.people.flatMap(({ own, rating, name, you }) =>
    own && rating !== undefined
      ? [
          TELL.dropsTheirOwn(
            you ? TELL.you : name,
            rating,
            titleLine(rated),
            chosen,
          ),
        ]
      : [],
  )
}

/** Each Presente's answer as it was told, empty where there is none. */
const startAnswers = (form: TellForm): Record<string, TellAnswer> =>
  Object.fromEntries(
    form.people.map(({ person, rating, level }) => [
      person,
      {
        person,
        ...(rating !== undefined && { rating }),
        ...(level && { level }),
      },
    ]),
  )

/** What the screen holds: the film, each answer and the last episode. */
function useTelling(form: TellForm, start?: TellFilm) {
  const [film, setFilm] = useState<TellFilm | null | undefined>(
    // The film just watched, unless somebody has told this Sessão already.
    !form.told && !form.people.some((p) => p.own) && start ? start : form.film,
  )
  const [picking, setPicking] = useState(film === undefined)
  const [answers, setAnswers] = useState(() => startAnswers(form))
  const [upTo, setUpTo] = useState(form.upTo)
  const show = film ? form.shows?.[film.id] : undefined
  const last = show?.episodes.some((e) => e.episode === upTo)
    ? upTo
    : (show?.start ?? show?.episodes[0]?.episode)
  /** Her own Nota from Como foi stands, about the film she rated. */
  const ownOf = ({ own, rating }: TellForm['people'][number]) =>
    own && film?.id === form.film?.id ? rating : undefined
  const told = (): Told => ({
    film: film?.id ?? null,
    answers: film
      ? form.people.flatMap((p) => {
          const answer = answers[p.person]!
          // Another film leaves the Nota she gave to this one behind.
          return ownOf(p) !== undefined ||
            (answer.rating === undefined && !answer.level)
            ? []
            : [answer]
        })
      : [],
    ...(last && { upTo: last }),
    ...(form.told && { correct: true as const }),
  })
  return {
    film,
    picking,
    answers,
    show,
    last,
    ownOf,
    told,
    change: () => setPicking(true),
    choose: (next: TellFilm | null) => {
      // A Nota from Como foi is about the film she saw, not this one.
      if (next?.id !== form.film?.id)
        setAnswers((all) => ({
          ...all,
          ...Object.fromEntries(
            form.people
              .filter((p) => p.own && all[p.person]?.rating === p.rating)
              .map(({ person }) => [person, { person }]),
          ),
        }))
      setFilm(next)
      setPicking(false)
    },
    give: (answer: TellAnswer) =>
      setAnswers((all) => ({ ...all, [answer.person]: answer })),
    setUpTo,
  }
}

/** Each other Presente gives her own Nota from her phone (#581). */
function Links({ links }: { links: NonNullable<TellForm['links']> }) {
  return (
    <View className="gap-3">
      <SectionTitle>{TELL.links}</SectionTitle>
      {links.map(({ person, name, url }) => (
        <Choice
          key={person}
          onPress={() =>
            void Share.share({ message: url }).catch(() => undefined)
          }
        >
          <Text className={label}>Mandar link para {name}</Text>
        </Choice>
      ))}
    </View>
  )
}

/** The whole screen, from what `TellButton` read. */
export function TellScreen({
  access,
  session,
  form,
  film: start,
  television,
  done,
  close,
}: {
  access: SessionAccess
  session: string
  form: TellForm
  /** The film just watched: the screen stands on its page, under its title. */
  film?: TellFilm
  television: boolean
  /** It was recorded: back to the Sessão, read again. */
  done: () => void
  /** Leaves with nothing recorded, where the page has no way back of its own. */
  close?: () => void
}) {
  const title = form.told ? TELL.correct : TELL.title
  const night = useTelling(form, start)
  const { film, picking, show } = night
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const alone = form.people.length === 1
  const save = async () => {
    if (state === 'busy') return
    setState('busy')
    try {
      await access.tell(session, night.told())
      done()
    } catch {
      setState('failed')
    }
  }
  const first = form.people.find((p) => night.ownOf(p) === undefined)
  return (
    <View className="gap-section">
      {start ? (
        <SectionTitle>{title}</SectionTitle>
      ) : (
        <PageTitle>{title}</PageTitle>
      )}
      <View className="gap-3">
        <SectionTitle>{TELL.film(alone)}</SectionTitle>
        {picking || film === undefined ? (
          <FilmGrid
            form={form}
            access={access}
            pick={{ film, choose: night.choose }}
            television={television}
          />
        ) : (
          <ChosenFilm
            film={film}
            alone={alone}
            change={night.change}
            preferred={film === null || !first}
          />
        )}
      </View>
      {!picking && show && show.episodes.length > 0 && (
        <EpisodeChoice
          episodes={show.episodes}
          episode={night.last}
          choose={night.setUpTo}
        />
      )}
      {!picking && film && (
        <View className="gap-4">
          <SectionTitle>{TELL.reactions(alone)}</SectionTitle>
          {form.people.map((person) => (
            <Reaction
              key={person.person}
              person={person}
              answer={night.answers[person.person]!}
              give={night.give}
              own={night.ownOf(person)}
              focus={person === first}
            />
          ))}
        </View>
      )}
      {!picking && film !== undefined && (
        <View className="gap-3">
          {dropped(form, film).map((line) => (
            <Text key={line} className={body}>
              {line}
            </Text>
          ))}
          {state === 'failed' && (
            <Text accessibilityRole="alert" className={alert}>
              Não deu para gravar. Confira a conexão e tente de novo.
            </Text>
          )}
          <Choice primary onPress={() => void save()}>
            <Text className={primaryLabel}>
              {state === 'busy'
                ? TELL.submitting
                : form.told
                  ? TELL.correctSubmit
                  : TELL.submit}
            </Text>
          </Choice>
        </View>
      )}
      {!picking && film && form.links && <Links links={form.links} />}
      {close && (
        <Choice onPress={close}>
          <Text className={label}>Agora não</Text>
        </Choice>
      )}
    </View>
  )
}
