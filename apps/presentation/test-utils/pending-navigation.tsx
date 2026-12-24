import {
  createContext,
  Suspense,
  use,
  useContext,
  useState,
  type ReactNode,
} from 'react'
import { act, fireEvent } from '@testing-library/react'

/**
 * A stand-in for Next's router whose navigations stay pending until `arrive()`, as a page still loading from the
 * server does: the update `push` makes suspends inside the caller's transition. Mock `next/navigation` (or
 * `@/lib/navigation`) with `useRouter: () => ({ push: navigation.push })`, `useSearchParams` and `usePathname`.
 */
export function createPendingNavigation(initialUrl: string) {
  const UrlContext = createContext(initialUrl)
  let navigateTo: (url: string) => void = () => {}
  let gates: Array<() => void> = []

  const push = jest.fn((url: string) => navigateTo(url))
  const parse = (url: string) => new URL(url, 'http://shop.test')

  function Router({ children }: { children: ReactNode }) {
    const [target, setTarget] = useState<{
      url: string
      ready?: Promise<void>
    }>({ url: initialUrl })
    navigateTo = (url) =>
      setTarget({
        url,
        ready: new Promise<void>((resolve) => gates.push(resolve)),
      })
    if (target.ready) {
      use(target.ready)
    }
    return <UrlContext value={target.url}>{children}</UrlContext>
  }

  return {
    push,
    useSearchParams: () => parse(useContext(UrlContext)).searchParams,
    usePathname: () => parse(useContext(UrlContext)).pathname,
    /** Wraps the rendered tree: the router whose page each `push` leaves loading. */
    wrapper: ({ children }: { children: ReactNode }) => (
      <Suspense fallback={null}>
        <Router>{children}</Router>
      </Suspense>
    ),
    /** Clicks inside an awaited act, which a suspending navigation needs: user-event's own act leaves it stuck. */
    click: async (element: Element) => {
      await act(async () => {
        fireEvent.click(element)
      })
    },
    /** Every page asked for so far arrives. */
    arrive: async () => {
      const opened = gates
      gates = []
      await act(async () => {
        opened.forEach((resolve) => resolve())
        // React retries the suspended render on a later task
        await new Promise((resolve) => setTimeout(resolve, 0))
      })
    },
  }
}
