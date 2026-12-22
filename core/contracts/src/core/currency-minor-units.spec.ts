import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { currencyMinorUnits } from './currency-minor-units'

describe('currencyMinorUnits', () => {
  it('gives the ISO 4217 minor units where Intl shows fewer digits', () => {
    assert.equal(currencyMinorUnits('HUF'), 2)
    assert.equal(currencyMinorUnits('IQD'), 3)
  })

  it("gives Intl's digits where they match ISO 4217", () => {
    assert.equal(currencyMinorUnits('EUR'), 2)
    assert.equal(currencyMinorUnits('JPY'), 0)
    assert.equal(currencyMinorUnits('KWD'), 3)
  })
})
