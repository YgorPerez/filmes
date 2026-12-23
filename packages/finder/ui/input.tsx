// React Native Reusables' Input (#2748), added by `pnpm --filter
// @filmes/finder ui:add input`, as the site's field: the sunken tone with
// the `line-strong` outline (shadcn's `bg-muted` and `border-input`), radius
// md, 52 tall, the control type, and the ink outline when focused.
import { TextInput } from 'react-native'
import { cn } from '@/cn'
import { useColors } from '../palette'

function Input({
  className,
  ...props
}: React.ComponentProps<typeof TextInput> & React.RefAttributes<TextInput>) {
  // The control's own colours, which are no class: the palette's
  // `muted-foreground` and the velvet's ink (ADR 0016, `useColors`).
  const colors = useColors()
  return (
    <TextInput
      className={cn(
        'min-h-control-lg self-stretch rounded-md border border-input bg-muted p-3 text-title-s text-foreground focus:border-ring',
        props.editable === false && 'opacity-50',
        className,
      )}
      placeholderTextColor={colors.fg2}
      selectionColor={colors.brandInk}
      {...props}
    />
  )
}

export { Input }
