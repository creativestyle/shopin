/**
 * @jest-environment node
 */
import { runInNewContext } from 'node:vm'
import { localizedRedirectScript } from '../localized-redirect-script'

function run(script: string, search: string, hash: string): string[] {
  const replaced: string[] = []
  runInNewContext(script, {
    location: { search, hash, replace: (to: string) => replaced.push(to) },
  })
  return replaced
}

describe('localizedRedirectScript', () => {
  it("moves to the path with the address's query and hash", () => {
    expect(
      run(localizedRedirectScript('/de/ueber-uns'), '?utm_source=news', '#team')
    ).toEqual(['/de/ueber-uns?utm_source=news#team'])
  })

  it('cannot end its script element or run code from the path', () => {
    const path = '/a"</script><script>alert(1)</script>'
    const script = localizedRedirectScript(path)
    expect(script).not.toContain('</script')
    expect(run(script, '', '')).toEqual([path])
  })
})
