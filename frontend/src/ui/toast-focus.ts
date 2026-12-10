/** Whether the focus is in a toast's region, the region itself included. */
export const focusInToast = () =>
  document.activeElement?.closest('.ds-toast-region') != null
