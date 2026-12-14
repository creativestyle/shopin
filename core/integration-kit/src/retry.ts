/** Retries after the first attempt. */
const RETRY_LIMIT = 2
/** The wait before retry n is `RETRY_BASE_DELAY_MS * 2^(n-1)`: 100 ms, then 200 ms. */
const RETRY_BASE_DELAY_MS = 100
/** A 429 is retried only when its wait header asks for this long or less. */
const RETRY_AFTER_CAP_MS = 2_000

const RETRIED_STATUSES = new Set([502, 503])

/**
 * `fetch` that retries a read on a network error, 502 or 503 (`RETRY_LIMIT` times, backing off from
 * `RETRY_BASE_DELAY_MS`), and on a 429 only after the wait in `waitHeader` (`retryAfterMs`: seconds or an HTTP date),
 * when that is at most `RETRY_AFTER_CAP_MS`.
 * A write (`isRead` false) and an aborted request are never retried; the waits end on the request's signal, so the
 * caller's timeout bounds all attempts together.
 */
export function retryingFetch(
  isRead: (url: string, init?: Parameters<typeof fetch>[1]) => boolean,
  waitHeader = 'retry-after'
): typeof fetch {
  return async (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    const read = isRead(url, init)
    for (let retry = 1; ; retry++) {
      const last = !read || retry > RETRY_LIMIT
      let response: Response
      try {
        response = await fetch(input, init)
      } catch (error) {
        if (last) {
          throw error
        }
        await sleep(backoff(retry), init?.signal)
        continue
      }
      const wait = last ? undefined : retryWait(response, retry, waitHeader)
      if (wait === undefined) {
        return response
      }
      await response.body?.cancel()
      await sleep(wait, init?.signal)
    }
  }
}

const backoff = (retry: number) => RETRY_BASE_DELAY_MS * 2 ** (retry - 1)

/** How long to wait before retrying this answer; `undefined`: not retried. */
function retryWait(
  response: Response,
  retry: number,
  waitHeader: string
): number | undefined {
  if (RETRIED_STATUSES.has(response.status)) {
    return backoff(retry)
  }
  return response.status === 429
    ? retryAfterMs(response.headers.get(waitHeader))
    : undefined
}

/** A wait header (Retry-After, or one naming seconds the same way) in ms, when it is at most `RETRY_AFTER_CAP_MS`; else `undefined`. */
export function retryAfterMs(
  header: string | null | undefined
): number | undefined {
  if (header == null) {
    return undefined
  }
  // A date already past means now (the server's clock may run a little behind ours)
  const ms = /^\d+$/.test(header.trim())
    ? Number(header) * 1000
    : Math.max(0, Date.parse(header) - Date.now())
  return ms <= RETRY_AFTER_CAP_MS ? ms : undefined
}

function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      return reject(signal.reason)
    }
    const done = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
    }
    const abort = () => {
      done()
      reject(signal?.reason)
    }
    const timer = setTimeout(() => {
      done()
      resolve()
    }, ms)
    signal?.addEventListener('abort', abort, { once: true })
  })
}
