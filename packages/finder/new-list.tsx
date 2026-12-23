// The form of a new Lista (#2986), in the site's words (`list-card.ts`): it
// opens in a sheet from the + of Listas, and takes the place of the options in
// the sheet of a film's card.
import { useState, type ReactNode } from 'react'
import { ScrollView, View } from 'react-native'
import { LIST_TITLE_MAX, NEW_LIST } from './list-card'
import { PageTitle, SectionTitle } from './page-parts'
import { Failed } from './social-parts'
import { TextField } from './text-field'
import { Button } from './ui/button'
import { Dialog, DialogContent } from './ui/dialog'
import { Text } from './ui/text'

export function NewListForm({
  hint,
  television,
  create,
}: {
  hint: string
  television: boolean
  /** Rejects when it made no Lista. */
  create: (title: string) => Promise<void>
}) {
  const [title, setTitle] = useState('')
  const [state, setState] = useState<'idle' | 'busy' | 'missing' | 'failed'>(
    'idle',
  )
  async function submit() {
    if (state === 'busy') return
    if (!title.trim()) return setState('missing')
    setState('busy')
    try {
      await create(title.trim())
    } catch {
      setState('failed')
    }
  }
  return (
    <View className="gap-3">
      <TextField
        label={NEW_LIST.field}
        television={television}
        // The TV's keyboard covers the sheet: she opens it on the field.
        start={!television}
        preferred={television}
        maxLength={LIST_TITLE_MAX}
        value={title}
        onChangeText={(text) => {
          setTitle(text)
          setState('idle')
        }}
        onSubmitEditing={television ? undefined : () => void submit()}
      />
      {state === 'missing' && <Failed>{NEW_LIST.missing}</Failed>}
      {state === 'failed' && <Failed>{NEW_LIST.failed}</Failed>}
      <Text className="text-body-m text-fg-2">{hint}</Text>
      <Button
        variant="primary"
        focusable
        accessibilityState={{ busy: state === 'busy' }}
        onPress={() => void submit()}
      >
        <Text>{NEW_LIST.submit}</Text>
      </Button>
    </View>
  )
}

/** The + of a page that makes Listas. */
function Plus({ onPress }: { onPress: () => void }) {
  return (
    <Button
      variant="primary"
      focusable
      accessibilityLabel={NEW_LIST.title}
      onPress={onPress}
    >
      <View className="size-5 items-center justify-center">
        <View className="absolute h-0.5 w-4 rounded-full bg-on-brand" />
        <View className="absolute h-4 w-0.5 rounded-full bg-on-brand" />
      </View>
    </Button>
  )
}

/** The head of Listas and what makes a new one: beside the title while she
 * has some, else under the page's one message. `children` get the door for
 * that message, and `more` stands under the form (the TV's shared Lista). */
export function NewListHead({
  title,
  detail,
  television,
  empty,
  create,
  more,
}: {
  title: string
  /** Whose they are, on a TV many share. */
  detail?: string
  television: boolean
  /** The page's message, when she has none. */
  empty?: { title: string; hint: string }
  create: (title: string) => Promise<void>
  more?: (close: () => void) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  const show = () => setOpen(true)
  return (
    <>
      <View className="flex-row items-center justify-between gap-3">
        <View className="flex-1 gap-1">
          <PageTitle>{title}</PageTitle>
          {detail && <Text className="text-body-m text-fg-2">{detail}</Text>}
        </View>
        {!empty && <Plus onPress={show} />}
      </View>
      {empty && (
        <View className="items-center gap-2 px-4 pt-section">
          <Text variant="h2" className="text-center">
            {empty.title}
          </Text>
          <Text className="max-w-[340px] text-center text-body-m text-fg-2">
            {empty.hint}
          </Text>
          <View className="pt-3">
            <Button variant="primary" focusable onPress={show}>
              <Text>{NEW_LIST.title}</Text>
            </Button>
          </View>
        </View>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent side={television ? 'center' : 'bottom'}>
          <ScrollView
            className="grow-0"
            keyboardShouldPersistTaps="handled"
            contentContainerClassName="gap-3 p-4"
          >
            <SectionTitle>{NEW_LIST.title}</SectionTitle>
            <NewListForm
              hint={NEW_LIST.hint}
              television={television}
              create={async (name) => {
                await create(name)
                close()
              }}
            />
            {more?.(close)}
          </ScrollView>
        </DialogContent>
      </Dialog>
    </>
  )
}
