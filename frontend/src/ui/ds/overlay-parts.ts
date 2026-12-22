// What the popovers and the comboboxes load on the first need (`popover.tsx`, `combobox.tsx`, #2745): Base UI's
// pieces under them, in one chunk, so the floating layer they share comes once.
export { LoadedCombobox } from './combobox-parts'
export { LoadedPopover } from './popover-parts'
