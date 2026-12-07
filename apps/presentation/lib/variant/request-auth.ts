import { decodeSelection } from '@core/integration-kit/core'
import { demo } from '@/lib/demo.generated'
import { getRequestVariant } from '@/lib/request-context/variant'

/**
 * The auth integration serving this request, as the BFF names it in the session cookie. Demo only: with the demo
 * off every request has the config's one, and this is undefined.
 */
export function requestAuthId(): string | undefined {
  if (!demo) {
    return undefined
  }
  const selection =
    decodeSelection(getRequestVariant()?.integrations ?? '') ??
    decodeSelection(demo.defaultSelection)
  return selection?.auth ?? 'none'
}
