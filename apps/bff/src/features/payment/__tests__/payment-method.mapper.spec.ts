import { toPaymentMethods } from '../payment-method.mapper'

const method = (id: string, change: object = {}) => ({
  id,
  name: `Method ${id}`,
  method: 'card',
  provider: 'psp',
  ...change,
})

describe('toPaymentMethods', () => {
  it('keeps the methods in the provider’s order', () => {
    const answer = {
      paymentMethods: [
        method('c'),
        method('a', { method: 'invoice' }),
        method('b'),
      ],
    }

    expect(toPaymentMethods(answer)).toEqual(answer)
  })

  it.each([
    ['no id', { id: undefined }],
    ['an empty id', { id: '' }],
    ['no name', { name: undefined }],
    ['an empty name', { name: '' }],
    ['no type', { method: undefined }],
    ['no provider', { provider: undefined }],
    ['an empty provider', { provider: '' }],
    ['a type the shop does not support', { method: 'crypto' }],
  ])('leaves out a method with %s', (_, change) => {
    const answer = {
      paymentMethods: [method('a'), method('b', change), method('c')],
    }

    expect(toPaymentMethods(answer).paymentMethods.map(({ id }) => id)).toEqual(
      ['a', 'c']
    )
  })

  it.each([
    ['an empty logo', { logo: '' }],
    ['descriptions that are not texts', { localizedDescription: 'x' }],
    ['a default that is not a boolean', { isDefault: 'yes' }],
  ])('keeps a method with %s, without that field', (_, change) => {
    const { paymentMethods } = toPaymentMethods({
      paymentMethods: [method('a', change)],
    })

    // toEqual reads a field set to undefined as left out, as the JSON answer does
    expect(paymentMethods).toEqual([method('a')])
  })

  it.each([
    ['no list', {}],
    ['a list that is no array', { paymentMethods: 'card' }],
  ])('answers none for %s', (_, answer) => {
    expect(toPaymentMethods(answer)).toEqual({ paymentMethods: [] })
  })
})
