import { RadioGroup, RadioGroupItem } from '../shadcn/radio-group'
import type { SegmentedProps } from './segmented'

/** The segmented control's track, shadcn's RadioGroup (`segmented.tsx`
 * loads it). Named by `labelledBy` when the label is shown above it, by
 * `label` otherwise. */
export function SegmentedGroup({
  label,
  options,
  value,
  onChange,
  name,
  onReselect,
  labelledBy,
}: SegmentedProps<string> & { labelledBy: string | undefined }) {
  return (
    <RadioGroup
      aria-label={labelledBy === undefined ? label : undefined}
      aria-labelledby={labelledBy}
      name={name}
      value={value}
      onValueChange={(next) => onChange(next as string)}
    >
      {options.map((o) => (
        <RadioGroupItem
          key={o.value}
          value={o.value}
          size={options.length > 4 ? 'tight' : 'default'}
          onClick={o.value === value ? onReselect : undefined}
        >
          {o.label}
        </RadioGroupItem>
      ))}
    </RadioGroup>
  )
}
