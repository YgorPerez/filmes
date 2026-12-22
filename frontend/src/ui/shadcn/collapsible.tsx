import { Collapsible as CollapsiblePrimitive } from '@base-ui/react/collapsible'

// shadcn's Collapsible (#2833), from the CLI (`pnpm --filter frontend shadcn add collapsible`), on Base UI's: a
// trigger that shows and hides its panel. It draws nothing of its own: the caller gives the trigger a button's
// classes and places the panel, which mounts only while it is open.

function Collapsible(props: CollapsiblePrimitive.Root.Props) {
  return <CollapsiblePrimitive.Root data-slot="collapsible" {...props} />
}

function CollapsibleTrigger(props: CollapsiblePrimitive.Trigger.Props) {
  return (
    <CollapsiblePrimitive.Trigger data-slot="collapsible-trigger" {...props} />
  )
}

function CollapsibleContent(props: CollapsiblePrimitive.Panel.Props) {
  return (
    <CollapsiblePrimitive.Panel data-slot="collapsible-content" {...props} />
  )
}

export { Collapsible, CollapsibleContent, CollapsibleTrigger }
