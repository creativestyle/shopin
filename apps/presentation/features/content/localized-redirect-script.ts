/**
 * The inline script that moves to `path` (this host, checked by the caller) before the page is painted, keeping the
 * visitor's query and hash: a cached page cannot redirect with them on the server. Inline scripts run only on a
 * document load; LocalizedPageRedirect covers a client navigation.
 */
export function localizedRedirectScript(path: string): string {
  // JSON keeps it one string literal; `<` escaped, so no `</script>` in it can end the element
  const target = JSON.stringify(path).replace(/</g, '\\u003c')
  return `location.replace(${target}+location.search+location.hash)`
}
