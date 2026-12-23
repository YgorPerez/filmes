// React Native Reusables' Tabs (#2748), added by `pnpm --filter
// @filmes/finder ui:add tabs`: a tab list whose triggers are the site's
// buttons (choice-look.ts), the open one in the velvet outline. The screen draws
// the open tab's panel after it, keyed by the tab, so a tab starts afresh.
import {
  List as TabsListPrimitive,
  Root as TabsRoot,
  Trigger as TabsTriggerPrimitive,
  useRootContext as useTabsRoot,
} from '@rn-primitives/tabs'
import { View } from 'react-native'
import { cn } from '@/cn'
import { choiceLook } from '../choice-look'
import { TextClassContext } from './text'

function Tabs({ className, ...props }: React.ComponentProps<typeof TabsRoot>) {
  return <TabsRoot className={cn('gap-2', className)} {...props} />
}

function TabsList({
  className,
  ...props
}: React.ComponentProps<typeof TabsListPrimitive>) {
  return (
    <TabsListPrimitive
      className={cn('flex-row flex-wrap gap-2', className)}
      {...props}
    />
  )
}

function TabsTrigger({
  className,
  children,
  line = false,
  ...props
}: React.ComponentProps<typeof TabsTriggerPrimitive> & {
  children?: React.ReactNode
  /** Words over a line, as the title page's row, not buttons (#2975). */
  line?: boolean
}) {
  const { value } = useTabsRoot()
  if (line)
    return (
      <LineTrigger open={value === props.value} {...props}>
        {children}
      </LineTrigger>
    )
  const look = choiceLook({
    compact: false,
    quiet: false,
    card: false,
    primary: false,
    disabled: !!props.disabled,
    selected: value === props.value,
  })
  return (
    <TextClassContext.Provider value={look.label}>
      <TabsTriggerPrimitive
        focusable
        className={cn(look.box, className)}
        {...props}
      >
        {look.face && <View className={look.face} />}
        {children}
      </TabsTriggerPrimitive>
    </TextClassContext.Provider>
  )
}

/** The open one stands on the velvet; the ring is the TV's focus. */
function LineTrigger({
  open,
  children,
  ...props
}: React.ComponentProps<typeof TabsTriggerPrimitive> & {
  open: boolean
  children?: React.ReactNode
}) {
  return (
    <TextClassContext.Provider
      value={cn('text-title-s', open ? 'text-fg' : 'text-fg-2')}
    >
      <TabsTriggerPrimitive
        focusable
        className="ml-[-9px] min-h-[50px] justify-center rounded-md border-[3px] border-transparent px-1.5 focus:border-fg active:bg-lifted"
        {...props}
      >
        {children}
        <View
          className={cn(
            'absolute inset-x-1.5 bottom-0 h-[3px]',
            open && 'bg-brand',
          )}
        />
      </TabsTriggerPrimitive>
    </TextClassContext.Provider>
  )
}

export { Tabs, TabsList, TabsTrigger }
