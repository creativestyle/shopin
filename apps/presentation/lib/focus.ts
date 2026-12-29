/** True when focus was lost to the page (no active element or `<body>`), not moved on by the shopper: only then rescue it. */
export function focusFellToPage() {
  const active = document.activeElement
  return !active || active === document.body
}
