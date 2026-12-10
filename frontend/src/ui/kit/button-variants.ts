import { cva } from 'class-variance-authority'
import { withMergedClasses } from './class-merge'

// The buttons of the screens that still draw them with this kit, as
// classes: `shadcn/button.tsx`'s Button (Base UI underneath) takes them, and
// so do links and the Cartaz. They are the room's buttons (DESIGN.md,
// Botões; `ds/button-class.ts`), so a screen that has not moved yet does
// not keep the old orange sticker (#1213). `primary` is the screen's main
// action: the velvet seat, `brand` with `on-brand`, Archivo `control-m`,
// a 44px button with the `md` corner (The One Velvet Rule: one per
// screen). `big` is the same velvet at the whole width, 52px tall. `option`
// is every other action, the room's secondary: a 1.5px `rule-strong`
// outline on `surface`; pressed (`aria-pressed`), the one chosen look
// (`ds/chosen.ts`, #1215, #1350): the velvet outline, 2px, on the light
// velvet, in ink and bold. `commit` is the secondary in bold, for the decisive
// step of a form. `link` is "Pular", "Retomar" and the smaller actions: no
// box, `ink-2`, underlined. Only `primary` and `big` name the room's
// colours: the neutrals keep the old names, which the bridge
// (`ds/bridge.css`) points at the room's inside a moved screen, so the
// secondary sits on the ground of the screen it is on. A `className` passed in replaces the
// variant's classes it conflicts with (`mergeClasses`): `min-h-[64px]` wins
// over `min-h-touch`.
const variants = cva(
  'inline-flex min-h-touch cursor-pointer items-center justify-center gap-sm font-ui no-underline select-none transition-[border-color,transform] duration-(--duration-state) ease-(--ease-house) active:scale-[0.98] disabled:cursor-default disabled:opacity-50 disabled:active:scale-100',
  {
    variants: {
      variant: {
        // Disabled, neutral: a faded velvet read as chosen (#1350).
        primary:
          'rounded-md bg-brand px-xl text-control-m text-on-brand hover:brightness-110 disabled:bg-sunken disabled:text-fg-2 disabled:hover:brightness-100',
        big: 'min-h-13 w-full rounded-md bg-brand px-3xl text-control-m text-on-brand hover:brightness-110 disabled:bg-sunken disabled:text-fg-2 disabled:hover:brightness-100',
        option:
          'rounded-md border-(length:--border-width-stroke) border-rule-strong bg-surface px-xl text-control-m text-ink hover:border-ink aria-pressed:border-2 aria-pressed:border-brand aria-pressed:bg-brand-tint aria-pressed:text-fg aria-pressed:font-bold aria-pressed:hover:border-brand',
        // The step a form exists for when the screen's one velvet is taken
        // or too loud (#330: "Gravar" of an edit, "Tirar de vez"): the
        // secondary in bold. Never the pressed look, which says chosen:
        // under a marked group option, it read as one more choice (#347).
        commit:
          'rounded-md border-(length:--border-width-stroke) border-rule-strong bg-surface px-xl text-control-m font-bold text-ink hover:border-ink',
        link: 'justify-start px-0 text-control-s text-ink-2 underline underline-offset-3 active:scale-100',
      },
    },
    defaultVariants: { variant: 'primary' },
  },
)

export const buttonVariants = withMergedClasses(variants)
