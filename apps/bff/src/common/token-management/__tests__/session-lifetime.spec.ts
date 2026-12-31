import { sessionMaxLifetime } from '../session-lifetime'

const HOUR = 60 * 60 * 1000

describe('SESSION_MAX_LIFETIME_HOURS', () => {
  it.each([
    [undefined, 720],
    ['', 720],
    ['1', 1],
    [' 8 ', 8],
    ['4800', 4800],
  ])('%j is %d hours', (value, hours) => {
    expect(sessionMaxLifetime(value)).toBe(hours * HOUR)
  })

  it.each(['0', '4801', '-1', '1.5', '8h', '1e2', 'thirty days'])(
    'refuses %j, naming the variable and the range',
    (value) => {
      expect(() => sessionMaxLifetime(value)).toThrow(
        /SESSION_MAX_LIFETIME_HOURS .*1 to 4800/
      )
    }
  )
})
