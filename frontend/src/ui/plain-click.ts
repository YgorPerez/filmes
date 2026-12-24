/** A click that opens the link here: no modifier, no other button. */
export const plainClick = (
  event: React.MouseEvent<HTMLAnchorElement> | MouseEvent,
) =>
  !event.defaultPrevented &&
  event.button === 0 &&
  ![event.metaKey, event.ctrlKey, event.altKey, event.shiftKey].some(Boolean)
