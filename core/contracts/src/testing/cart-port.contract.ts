import { describe, expect, it } from '@jest/globals'
import type { CartService } from '../core/data-source-interfaces'

export interface CartPortContractSetup {
  /** The integration's cart port, as the BFF gets it. */
  service: () => CartService | Promise<CartService>
  /** A new cart that discount codes can match (e.g. holding an item); returns its id. */
  newCart: (service: CartService) => Promise<string>
  /** Two codes that apply to that cart together (stackable), exactly as the cart answers them, and one the platform does not know. */
  discountCodes: { valid: [string, string]; invalid: string }
  /** A field the integration declares writable, taking a string. */
  writableField: string
}

/** What every commerce integration's cart port does, whichever platform is behind it. */
export function describeCartPortContract(
  name: string,
  setup: CartPortContractSetup
) {
  const [first, second] = setup.discountCodes.valid
  const start = async () => {
    const service = await setup.service()
    return { service, cartId: await setup.newCart(service) }
  }
  const codesOf = (cart: Awaited<ReturnType<CartService['getCart']>>) =>
    (cart.discountCodes ?? []).map(({ code, applied }) => ({ code, applied }))
  const idOf = (cart: Awaited<ReturnType<CartService['getCart']>>) =>
    cart.discountCodes?.[0]?.id ?? 'no code on the cart'

  describe(`${name} cart port: discount codes`, () => {
    it('applies a code', async () => {
      const { service, cartId } = await start()

      await service.addDiscountCode(cartId, first)

      expect(codesOf(await service.getCart(cartId))).toEqual([
        { code: first, applied: true },
      ])
    })

    it('removes a code by its id', async () => {
      const { service, cartId } = await start()
      const applied = await service.addDiscountCode(cartId, first)

      await service.removeDiscountCode(cartId, idOf(applied))

      expect(codesOf(await service.getCart(cartId))).toEqual([])
    })

    it('holds one code at a time: a new code replaces the one named', async () => {
      const { service, cartId } = await start()
      const applied = await service.addDiscountCode(cartId, first)

      await service.addDiscountCode(cartId, second, {
        replaceDiscountCodeIds: [idOf(applied)],
      })

      expect(codesOf(await service.getCart(cartId))).toEqual([
        { code: second, applied: true },
      ])
    })

    it('holds a second code next to the first when none is named to replace', async () => {
      const { service, cartId } = await start()
      await service.addDiscountCode(cartId, first)

      await service.addDiscountCode(cartId, second)

      expect(codesOf(await service.getCart(cartId))).toEqual([
        { code: first, applied: true },
        { code: second, applied: true },
      ])
    })

    it('refuses a code checked against an older cart version', async () => {
      const { service, cartId } = await start()
      const checked = await service.getCart(cartId)
      await service.addDiscountCode(cartId, first)

      await expect(
        service.addDiscountCode(cartId, second, {
          expectedVersion: checked.version,
        })
      ).rejects.toMatchObject({ name: 'CartVersionConflictError' })
      expect(codesOf(await service.getCart(cartId))).toEqual([
        { code: first, applied: true },
      ])
    })

    it('refuses an unknown code and leaves the cart without it', async () => {
      const { service, cartId } = await start()

      await expect(
        service.addDiscountCode(cartId, setup.discountCodes.invalid)
      ).rejects.toMatchObject({ name: 'DiscountCodeError', reason: 'invalid' })
      expect(codesOf(await service.getCart(cartId))).toEqual([])
    })
  })

  describe(`${name} cart port: cart fields`, () => {
    it('declares the writable field', async () => {
      const service = await setup.service()

      expect(service.writableCartFields).toContain(setup.writableField)
    })

    it('saves a field and reads it back with the cart', async () => {
      const { service, cartId } = await start()

      await service.setCartFields(cartId, { [setup.writableField]: 'Hello' })

      expect((await service.getCart(cartId)).fields).toEqual({
        [setup.writableField]: 'Hello',
      })
    })

    it('removes a field set to null', async () => {
      const { service, cartId } = await start()
      await service.setCartFields(cartId, { [setup.writableField]: 'Hello' })

      await service.setCartFields(cartId, { [setup.writableField]: null })

      expect((await service.getCart(cartId)).fields).toBeUndefined()
    })
  })
}
