import { useState, type ReactNode } from 'react'
import {
  CUSTOMIZE,
  PADRAO,
  SAMPLE_CUE,
  SUBTITLE_PRESETS,
  appearanceOf,
  presetOf,
  type SubtitleAppearance,
} from '@filmes/finder/subtitle-appearance'
import { Button } from './ds/button'
import { Option } from './ds/option'
import { Sheet } from './ds/sheet'
import { CueArea, CueLine } from './subtitle-cue'
import { LookControls } from './subtitle-look-controls'

// Você › Reprodução › Aparência da legenda (#2045, map #2041): the same presets and controls as the player's Legenda
// (`finder-player-appearance.tsx`), in the page's form, with the line drawn live over a bright and a dark frame. Personalizar opens them in a sheet, a
// dialog on the desktop, with the preview over them (#3369).

/** The look's one field in the form (`audioProfileInput`), as JSON. */
const FIELD = 'legenda-aparencia'

function SubtitlePreview({
  appearance,
  className,
}: {
  appearance: SubtitleAppearance
  className: string
}) {
  return (
    <div
      data-cue-preview
      role="img"
      aria-label={`Prévia da legenda: ${presetOf(appearance)?.label ?? 'Personalizada'}`}
      className={
        '@container relative aspect-[5/2] w-full overflow-hidden rounded-md border border-line ' +
        className
      }
    >
      <CueArea appearance={appearance}>
        <CueLine appearance={appearance}>{SAMPLE_CUE}</CueLine>
      </CueArea>
    </div>
  )
}

function Presets({
  appearance,
  choose,
}: {
  appearance: SubtitleAppearance
  choose: (values: SubtitleAppearance) => void
}) {
  const preset = presetOf(appearance)
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-caption text-fg-2">Estilo</legend>
      <div className="flex flex-wrap gap-2">
        {SUBTITLE_PRESETS.map(({ id, label, values }) => (
          <Option
            key={id}
            type="radio"
            name="legenda-pronta"
            value={id}
            checked={preset?.id === id}
            onChange={() => choose(values)}
          >
            {label}
          </Option>
        ))}
        {!preset && (
          <Option type="radio" name="legenda-pronta" value="" checked>
            Personalizada
          </Option>
        )}
      </div>
    </fieldset>
  )
}

/** The preview, still, over the choices that change it: a sheet on the phone,
 * a dialog on the desktop. */
function CustomizeSheet({
  open,
  close,
  look,
  choose,
  undo,
  failure,
}: {
  open: boolean
  close: () => void
  look: SubtitleAppearance
  choose: (look: SubtitleAppearance) => void
  undo: () => void
  failure: ReactNode
}) {
  return (
    <Sheet
      open={open}
      onClose={close}
      size="center"
      title={CUSTOMIZE.title}
      action={
        <Button type="button" variant="quiet" onClick={undo}>
          {CUSTOMIZE.undo}
        </Button>
      }
      footer={open && failure}
    >
      <div className="flex h-full flex-col gap-4">
        {/* Low on a phone held sideways, where the choices need the room. */}
        <SubtitlePreview appearance={look} className="max-h-[32dvh] shrink-0" />
        {/* Its own scroll, so nothing that takes the focus goes under the
            preview. */}
        <div className="-mx-4 -mb-4 flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-4 pb-4">
          <LookControls look={look} change={choose} />
        </div>
      </div>
    </Sheet>
  )
}

/** The preview and the presets, and every choice of a look of her own in
 * Personalizar's sheet (#3369), all posted with the form. */
export function SubtitleAppearanceFields({
  initial,
  changed,
  failure,
}: {
  initial: SubtitleAppearance
  /** Saves the form: a button's press is no change of a field. */
  changed: () => void
  /** The last save failed, said over the page the sheet covers. */
  failure: ReactNode
}) {
  const [look, setLook] = useState(() => appearanceOf(initial))
  const [open, setOpen] = useState(false)
  return (
    <div className="flex flex-col gap-3">
      <input type="hidden" name={FIELD} value={JSON.stringify(look)} />
      <SubtitlePreview
        appearance={look}
        className="max-w-[560px] sm:aspect-video"
      />
      <Presets appearance={look} choose={setLook} />
      <Button
        type="button"
        variant="secondary"
        className="self-start"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {CUSTOMIZE.open}
      </Button>
      <CustomizeSheet
        open={open}
        close={() => setOpen(false)}
        look={look}
        choose={setLook}
        undo={() => {
          setLook(PADRAO)
          changed()
        }}
        failure={failure}
      />
    </div>
  )
}
