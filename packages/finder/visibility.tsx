import type { SwitchProps } from './administration'

export function VisibilitySwitch({
  action,
  title,
  description,
  person,
  on,
  web,
}: SwitchProps) {
  if (!web) return null
  const busy = web.busy[action]
  const shown = busy ? !on : on
  const control = web.form(
    { action, person, value: !on },
    <button
      type="submit"
      role="switch"
      aria-checked={shown}
      aria-busy={busy || undefined}
      className={web.className}
    >
      <span
        aria-hidden
        className={`relative inline-block h-[22px] w-[38px] shrink-0 rounded-full border-(length:--border-width-stroke) transition-colors duration-(--duration-state) ${shown ? 'border-fg bg-fg' : 'border-line bg-sunken'}`}
      >
        <span
          className={`absolute top-[2px] size-[14px] rounded-full transition-[left] duration-(--duration-state) ${shown ? 'left-[19px] bg-raised' : 'left-[2px] bg-fg-2'}`}
        />
      </span>
      {title}
    </button>,
  )
  return action === 'public' ? (
    control
  ) : (
    <div className="flex flex-col gap-1">
      {control}
      <p className="text-body-m text-fg-2">{description}</p>
    </div>
  )
}
