import { IncomingMessage, ServerResponse } from 'http'
import { Socket } from 'net'
import type { Request, Response } from 'express'
import { CORRELATION_ID_HEADER } from '@config/constants'
import { createLoggerConfig, createRequestLogger } from '../logger.config'

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

type GenReqId = (req: IncomingMessage, res: ServerResponse) => string

function genReqId(): GenReqId {
  const { pinoHttp } = createLoggerConfig()
  return (pinoHttp as { genReqId: GenReqId }).genReqId
}

function call(incomingId?: string) {
  const req = {
    headers: incomingId ? { [CORRELATION_ID_HEADER]: incomingId } : {},
  } as unknown as IncomingMessage
  const res = { setHeader: jest.fn() }
  const id = genReqId()(req, res as unknown as ServerResponse)
  return { id, setHeader: res.setHeader }
}

describe('createLoggerConfig genReqId', () => {
  it('echoes a valid incoming correlation id on the response', () => {
    const incoming = '3f1c2b7e-8a4d-4c1e-9b2a-6d5e4f3a2b1c'
    const { id, setHeader } = call(incoming)
    expect(id).toBe(incoming)
    expect(setHeader).toHaveBeenCalledWith(CORRELATION_ID_HEADER, incoming)
  })

  it('generates a fresh id for an invalid incoming value', () => {
    const { id, setHeader } = call('not-a-uuid')
    expect(id).not.toBe('not-a-uuid')
    expect(id).toMatch(UUID_V4)
    expect(setHeader).toHaveBeenCalledWith(CORRELATION_ID_HEADER, id)
  })

  it('generates a fresh id when no header is sent', () => {
    const { id, setHeader } = call()
    expect(id).toMatch(UUID_V4)
    expect(setHeader).toHaveBeenCalledWith(CORRELATION_ID_HEADER, id)
  })
})

describe('createLoggerConfig customProps', () => {
  type CustomProps = (
    req: IncomingMessage,
    res: ServerResponse
  ) => Record<string, unknown>

  function customProps(req: object) {
    const { pinoHttp } = createLoggerConfig()
    const props = (pinoHttp as { customProps: CustomProps }).customProps
    // A real request always carries headers
    return props(
      { headers: {}, ...req } as IncomingMessage,
      {} as ServerResponse
    )
  }

  it('adds the exception the filter attached, with the BFF layer', () => {
    const exception = { status: 500, code: 'TypeError', frames: ['    at x'] }

    const props = customProps({ id: 'req-1', __nestException: exception })

    expect(props).toEqual({
      correlationId: 'req-1',
      layer: 'bff',
      exception,
    })
  })

  it('logs only the correlation id when no exception was attached', () => {
    expect(customProps({ id: 'req-1' })).toEqual({ correlationId: 'req-1' })
  })
})

describe('createRequestLogger', () => {
  function send(path: string) {
    const req = Object.assign(new IncomingMessage(new Socket()), {
      method: 'POST',
      url: path,
      path,
    })
    const res = new ServerResponse(req)
    const next = jest.fn()
    createRequestLogger('bff')(
      req as unknown as Request,
      res as unknown as Response,
      next
    )
    return { next, correlationId: res.getHeader(CORRELATION_ID_HEADER) }
  }

  it.each(['/bff', '/bff/cart/items', '/BFF/cart/items'])('logs %s', (path) => {
    const { next, correlationId } = send(path)
    expect(correlationId).toMatch(UUID_V4)
    expect(next).toHaveBeenCalledTimes(1)
  })

  it.each(['/health', '/bffx/cart', '/other/bff/cart'])(
    'leaves %s outside the prefix unlogged',
    (path) => {
      const { next, correlationId } = send(path)
      expect(correlationId).toBeUndefined()
      expect(next).toHaveBeenCalledTimes(1)
    }
  )
})
