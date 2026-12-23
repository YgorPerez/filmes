// An entry of the Diário on the phone and the TV (#2983), in the sheet its poster opens, as the site's `diary-entry.tsx`:
// the day, where it came from, her Nota and what she wrote; on her own, Editar and Apagar, or where to change it.
import { useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Choice, dangerLabel, label, link, primaryLabel } from './access'
import { alert, Artwork, body } from './cinema'
import {
  DIARY,
  entryOrigin,
  refusalText,
  type DiaryDone,
  type DiaryPost,
} from './diary'
import { SectionTitle } from './page-parts'
import { dayText } from './personal'
import {
  ReactLine,
  titled,
  type OpenTitle,
  type SocialNav,
} from './social-parts'
import type { HistoryWatchView } from './social-views'
import { Stars, StarScale } from './star-scale'
import { TextField } from './text-field'
import { toast } from './toast'
import { Checkbox } from './ui/checkbox'
import { Dialog, DialogContent } from './ui/dialog'
import { PageFrameContext } from './use-landing'

export type EditDiary = (post: DiaryPost) => Promise<DiaryDone>

type EntryProps = {
  entry: HistoryWatchView
  /** Curtir and the comments of an entry others may see. */
  nav?: SocialNav
  openTitle?: OpenTitle
  /** On her own Diário. */
  edit?: EditDiary
  television: boolean
  close: () => void
}

export function DiaryEntrySheet({
  entry,
  ...props
}: Omit<EntryProps, 'entry'> & { entry: HistoryWatchView | null }) {
  return (
    <Dialog
      open={entry !== null}
      onOpenChange={(open) => open || props.close()}
    >
      <DialogContent side={props.television ? 'center' : 'bottom'}>
        {/* The sheet has a scroll of its own, not the page's. */}
        <PageFrameContext value={null}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            className="grow-0"
            contentContainerClassName="gap-group p-4"
          >
            {entry && <Entry key={entry.id} entry={entry} {...props} />}
          </ScrollView>
        </PageFrameContext>
      </DialogContent>
    </Dialog>
  )
}

function Entry(props: EntryProps) {
  const { entry, edit, television, close } = props
  const [open, setOpen] = useState<'edit' | 'remove'>()
  const [said, setSaid] = useState<{ failed?: string; warning?: string }>({})
  const [busy, setBusy] = useState(false)
  const origin = entryOrigin(entry.source.kind)
  async function send(post: Omit<DiaryPost, 'origin' | 'id'>) {
    if (busy || !edit || !origin) return
    setBusy(true)
    setSaid({})
    try {
      const { warning } = await edit({ ...post, origin, id: entry.id })
      if (warning) return setSaid({ warning: DIARY.warnings[warning] })
      toast(DIARY.notices[post.action === 'editar' ? 'editado' : 'apagado'])
      close()
    } catch (error) {
      setSaid({ failed: refusalText(error) })
    } finally {
      setBusy(false)
    }
  }
  // The change is made, and only Trakt is left to tell of.
  if (said.warning)
    return (
      <>
        <Text accessibilityRole="alert" className={body}>
          {said.warning}
        </Text>
        <Choice preferred={television} onPress={close}>
          <Text className={label}>{DIARY.close}</Text>
        </Choice>
      </>
    )
  const shared = {
    entry,
    busy,
    television,
    send,
    back: () => setOpen(undefined),
  }
  return (
    <>
      <SectionTitle>{titled(entry)}</SectionTitle>
      {said.failed && (
        <Text accessibilityRole="alert" className={alert}>
          {said.failed}
        </Text>
      )}
      {open === 'edit' && (
        <Edit
          {...shared}
          session={origin === 'sessao'}
          trakt={origin === 'trakt'}
        />
      )}
      {open === 'remove' && <Remove {...shared} trakt={origin === 'trakt'} />}
      {!open && <Read {...props} open={setOpen} />}
    </>
  )
}

const facts = (entry: HistoryWatchView) =>
  [
    entry.day === null ? DIARY.undated : dayText(entry.day),
    DIARY.source(entry.source.kind),
    entry.rewatch && DIARY.rewatch,
    entry.visibility === 'private' && DIARY.onlyYou,
    entry.hidden && DIARY.hidden,
  ]
    .filter(Boolean)
    .join(' · ')

function Read({
  entry,
  nav,
  openTitle,
  edit,
  television,
  close,
  open,
}: EntryProps & { open: (what: 'edit' | 'remove') => void }) {
  const [shown, setShown] = useState(!entry.spoiler)
  const editable = edit && entry.editable
  return (
    <>
      <View className="flex-row gap-group">
        <View className="w-24">
          <Artwork
            film={{ id: entry.film, title: entry.title, poster: entry.poster }}
            lettering
          />
        </View>
        <View className="flex-1 items-start gap-1.5">
          {entry.originalTitle && (
            <Text className="text-caption text-fg-2 italic">
              {entry.originalTitle}
            </Text>
          )}
          <Text className={body}>{facts(entry)}</Text>
          {entry.rating !== null && <Stars rating={entry.rating} />}
          {openTitle && (
            <Choice
              quiet
              preferred={television}
              onPress={() => {
                close()
                openTitle(entry.film)
              }}
            >
              <Text className={link}>{DIARY.openTitle}</Text>
            </Choice>
          )}
        </View>
      </View>
      {entry.text !== null &&
        (shown ? (
          <Text className="text-body-m text-fg">{entry.text}</Text>
        ) : (
          <Choice quiet onPress={() => setShown(true)}>
            <Text className={label}>Mostrar spoiler</Text>
          </Choice>
        ))}
      {nav && entry.visibility === 'public' && (
        <ReactLine
          nav={{
            ...nav,
            go: (route) => {
              close()
              nav.go(route)
            },
          }}
          target={entry.target}
          title={titled(entry)}
          hearts={0}
          comments={0}
        />
      )}
      {edit && !entry.editable && (
        <Text className={body}>{DIARY.readOnly(entry.source.kind)}</Text>
      )}
      <View className="flex-row flex-wrap gap-2">
        {editable && (
          <Choice onPress={() => open('edit')}>
            <Text className={label}>{DIARY.edit.open}</Text>
          </Choice>
        )}
        {editable && entry.source.kind !== 'session' && (
          <Choice danger onPress={() => open('remove')}>
            <Text className={dangerLabel}>{DIARY.remove.open}</Text>
          </Choice>
        )}
        {/* The TV has Back. */}
        {!television && (
          <Choice quiet onPress={close}>
            <Text className={label}>{DIARY.close}</Text>
          </Choice>
        )}
      </View>
    </>
  )
}

type FormProps = {
  entry: HistoryWatchView
  busy: boolean
  television: boolean
  send: (post: Omit<DiaryPost, 'origin' | 'id'>) => Promise<void>
  back: () => void
}

/** Apagar asks first. */
function Remove({
  busy,
  television,
  send,
  back,
  trakt,
}: FormProps & { trakt: boolean }) {
  const { remove } = DIARY
  return (
    <>
      <Text className="text-body-m text-fg">
        {trakt ? remove.confirmTrakt : remove.confirm}
      </Text>
      <View className="flex-row flex-wrap gap-2">
        <Choice danger onPress={() => void send({ action: 'apagar' })}>
          <Text className={dangerLabel}>
            {busy ? remove.pending : remove.button}
          </Text>
        </Choice>
        <Choice quiet preferred={television} onPress={back}>
          <Text className={label}>{DIARY.back}</Text>
        </Choice>
      </View>
    </>
  )
}

/** A mark of the form: its words beside the box. */
function Mark({
  on,
  change,
  children,
}: {
  on: boolean
  change: (on: boolean) => void
  children: string
}) {
  return (
    <Checkbox
      checked={on}
      onCheckedChange={change}
      focusable
      accessibilityLabel={children}
      className="-mx-1.5"
    >
      <Text className={label + ' shrink'}>{children}</Text>
    </Checkbox>
  )
}

const mark = (on: boolean) => (on ? 'sim' : undefined)

/** The entry's form: all of a watch of the app, the day and the Nota of one Trakt gave (#1745), only "só eu" of a
 * Sessão's (map #1740). */
function Edit({
  entry,
  busy,
  television,
  send,
  back,
  session,
  trakt,
}: FormProps & { session: boolean; trakt: boolean }) {
  const { edit } = DIARY
  const [day, setDay] = useState(entry.day === null ? '' : dayText(entry.day))
  const [forgot, setForgot] = useState(entry.day === null)
  const [rating, setRating] = useState(entry.rating)
  const [rewatch, setRewatch] = useState(entry.rewatch)
  const [thought, setThought] = useState(entry.text ?? '')
  const [spoiler, setSpoiler] = useState(entry.spoiler)
  const [onlyMe, setOnlyMe] = useState(entry.visibility === 'private')
  const save = () =>
    void send({
      action: 'editar',
      onlyMe: mark(onlyMe),
      ...(!session && {
        ...(day.trim() && { day }),
        unknownDay: mark(forgot && !trakt),
        ...(rating !== null && { rating: String(Math.round(rating)) }),
        thought,
        rewatch: mark(rewatch),
        spoiler: mark(spoiler),
      }),
    })
  return (
    <>
      {!session && (
        <>
          <Text className={label}>{edit.day}</Text>
          {!forgot && (
            <TextField
              label={edit.dayFormat}
              television={television}
              preferred={television}
              value={day}
              onChangeText={setDay}
              maxLength={10}
              keyboardType="number-pad"
            />
          )}
          {!trakt && (
            <Mark on={forgot} change={setForgot}>
              {edit.forgot}
            </Mark>
          )}
          <StarScale
            title={edit.rating}
            rating={rating}
            choose={setRating}
            focus={television && entry.day === null}
          />
          {rating !== null && (
            <View className="items-start">
              <Choice compact quiet onPress={() => setRating(null)}>
                <Text className={label}>{edit.noRating}</Text>
              </Choice>
            </View>
          )}
        </>
      )}
      {!session && !trakt && (
        <>
          <Mark on={rewatch} change={setRewatch}>
            {edit.rewatch}
          </Mark>
          <Text className={label}>{edit.text}</Text>
          <TextField
            label={edit.text}
            television={television}
            value={thought}
            onChangeText={setThought}
            maxLength={20000}
            multiline
          />
          <Mark on={spoiler} change={setSpoiler}>
            {edit.spoiler}
          </Mark>
        </>
      )}
      {!trakt && (
        <Mark on={onlyMe} change={setOnlyMe}>
          {edit.onlyMe}
        </Mark>
      )}
      <Text className={body}>
        {trakt ? edit.traktHint : session ? edit.sessionHint : edit.onlyMeHint}
      </Text>
      <View className="flex-row flex-wrap gap-2">
        <Choice primary preferred={television && session} onPress={save}>
          <Text className={primaryLabel}>{busy ? edit.saving : edit.save}</Text>
        </Choice>
        <Choice quiet onPress={back}>
          <Text className={label}>{DIARY.back}</Text>
        </Choice>
      </View>
    </>
  )
}
