import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common'
import type { OrderResponse } from '@core/contracts/order/order'
import type { ReturnsSettings } from '@core/contracts/order/return'
import { OrderService } from '../order.service'

const settings: ReturnsSettings = {
  enabled: true,
  windowDays: 14,
  cost: { EUR: 0 },
}
const price = { regularPriceInCents: 1000, currency: 'EUR' }
const priced = { price, total: price }

const delivered = (version: number): OrderResponse => ({
  id: 'order-1',
  version,
  orderNumber: '1001',
  createdAt: new Date().toISOString(),
  orderState: 'Delivered',
  lineItems: [
    { id: 'line-1', productId: 'p-1', name: 'One', quantity: 2, ...priced },
  ],
  subtotal: price,
  grandTotal: price,
  currency: 'EUR',
  itemCount: 2,
  deliveries: [
    {
      id: 'd-1',
      createdAt: new Date().toISOString(),
      items: [{ lineItemId: 'line-1', quantity: 2 }],
      parcels: [],
    },
  ],
  returnItems: [],
})

const request = {
  items: [{ lineItemId: 'line-1', quantity: 1 }],
  reason: 'damaged' as const,
}

function createService({
  returnsOff = false,
  signedIn = true,
  getOrder = jest.fn(async () => delivered(3)),
  createReturn = jest.fn(async (_id: string, version: number) => ({
    ...delivered(version + 1),
    returnItems: [
      {
        id: 'r-1',
        lineItemId: 'line-1',
        quantity: 1,
        status: 'requested' as const,
        createdAt: new Date().toISOString(),
      },
    ],
  })),
} = {}) {
  const service = new OrderService(
    {
      getServices: () => ({ orderService: { getOrder, createReturn } }),
    } as never,
    {} as never,
    { getAuthStatus: async () => signedIn } as never,
    returnsOff ? undefined : settings
  )
  return { service, getOrder, createReturn }
}

describe('OrderService.createReturn', () => {
  it('records the return at the version it checked and answers the order with its return options', async () => {
    const { service, createReturn } = createService()

    const order = await service.createReturn('order-1', request)

    expect(createReturn).toHaveBeenCalledWith('order-1', 3, request)
    expect(order.returnItems).toHaveLength(1)
    expect(order.returnOptions?.lines).toEqual([
      expect.objectContaining({ lineItemId: 'line-1', returnableQuantity: 1 }),
    ])
  })

  it('is not found while returns are off', async () => {
    const { service, getOrder } = createService({ returnsOff: true })

    await expect(service.createReturn('order-1', request)).rejects.toThrow(
      NotFoundException
    )
    expect(getOrder).not.toHaveBeenCalled()
  })

  it('refuses a guest', async () => {
    const { service, getOrder } = createService({ signedIn: false })

    await expect(service.createReturn('order-1', request)).rejects.toThrow(
      UnauthorizedException
    )
    expect(getOrder).not.toHaveBeenCalled()
  })

  it('refuses with the rule’s code and writes nothing', async () => {
    const { service, createReturn } = createService()

    const refusal = await service
      .createReturn('order-1', {
        ...request,
        items: [{ lineItemId: 'line-1', quantity: 3 }],
      })
      .catch((error: unknown) => error)

    expect(refusal).toBeInstanceOf(BadRequestException)
    expect((refusal as BadRequestException).getResponse()).toEqual(
      expect.objectContaining({ code: 'RETURN_QUANTITY_EXCEEDED' })
    )
    expect(createReturn).not.toHaveBeenCalled()
  })

  it('checks once more when the order changed between check and write, then gives up', async () => {
    const getOrder = jest
      .fn()
      .mockResolvedValueOnce(delivered(3))
      .mockResolvedValueOnce(delivered(4))
    const createReturn = jest.fn()
    createReturn.mockRejectedValue(new ConflictException())
    const { service } = createService({ getOrder, createReturn })

    await expect(service.createReturn('order-1', request)).rejects.toThrow(
      ConflictException
    )
    expect(createReturn.mock.calls.map((call) => call[1])).toEqual([3, 4])
  })

  it('checks the rule again after a conflict, so a return another tab made meanwhile is not recorded twice', async () => {
    const returnedMeanwhile: OrderResponse = {
      ...delivered(4),
      returnItems: [
        {
          id: 'r-other-tab',
          lineItemId: 'line-1',
          quantity: 2,
          status: 'requested',
          createdAt: new Date().toISOString(),
        },
      ],
    }
    const getOrder = jest
      .fn()
      .mockResolvedValueOnce(delivered(3))
      .mockResolvedValueOnce(returnedMeanwhile)
    const createReturn = jest.fn()
    createReturn.mockRejectedValue(new ConflictException())
    const { service } = createService({ getOrder, createReturn })

    const refusal = await service
      .createReturn('order-1', request)
      .catch((error: unknown) => error)

    expect(refusal).toBeInstanceOf(BadRequestException)
    expect((refusal as BadRequestException).getResponse()).toEqual(
      expect.objectContaining({ code: 'RETURN_QUANTITY_EXCEEDED' })
    )
    expect(createReturn.mock.calls.map((call) => call[1])).toEqual([3])
  })
})

describe('OrderService.getOrder', () => {
  it('adds return options to a delivered order while returns are on', async () => {
    expect(
      (await createService().service.getOrder('order-1')).returnOptions
    ).toEqual(expect.objectContaining({ windowDays: 14 }))
    expect(
      (await createService({ returnsOff: true }).service.getOrder('order-1'))
        .returnOptions
    ).toBeUndefined()
  })
})
