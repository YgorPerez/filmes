import { Checkbox as CheckboxPrimitive } from '@base-ui/react/checkbox'
import { useEffect, useRef, useState } from 'react'
import { Icon } from '../ds/icons'
import { cn } from './utils'

// shadcn's Checkbox (#2747), from the CLI (`pnpm --filter frontend shadcn add checkbox`), on Base UI's Checkbox,
// redrawn for the room as the app's (`packages/finder/ui/checkbox.tsx`, #2748): a 24px box in the `line-strong`
// outline (shadcn's `input`), filled with the velvet and the house check when marked, the focus ring of every control
// around it. Base UI keeps a hidden `<input>` beside it, so a form posts it with its `name` and `value`. The box
// follows that input where Base UI does not (#2870): a tick made before the page hydrates, and the form's reset.

function Checkbox({
  className,
  checked,
  defaultChecked = false,
  onCheckedChange,
  ...props
}: CheckboxPrimitive.Root.Props) {
  const input = useRef<HTMLInputElement>(null)
  const [own, setOwn] = useState(defaultChecked)
  useEffect(() => {
    const box = input.current
    if (box === null) return
    setOwn(box.checked)
    const reset = () => setOwn(defaultChecked)
    const { form } = box
    form?.addEventListener('reset', reset)
    return () => form?.removeEventListener('reset', reset)
  }, [defaultChecked])
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      inputRef={input}
      checked={checked ?? own}
      onCheckedChange={(on, details) => {
        setOwn(on)
        onCheckedChange?.(on, details)
      }}
      className={cn(
        'relative grid size-6 shrink-0 cursor-pointer place-items-center rounded-xs border-[1.5px] border-input bg-raised text-raised transition-colors duration-(--duration-state) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink has-[+input:checked]:border-fg has-[+input:checked]:bg-fg data-checked:border-fg data-checked:bg-fg data-disabled:cursor-default data-disabled:opacity-50',
        String(className ?? ''),
      )}
      {...props}
    >
      {/* Always there, in the colour of the empty box: a tick made before
          the page hydrates shows by the box's fill alone. */}
      <CheckboxPrimitive.Indicator data-slot="checkbox-indicator" keepMounted>
        <Icon name="check" size={16} />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

export { Checkbox }
