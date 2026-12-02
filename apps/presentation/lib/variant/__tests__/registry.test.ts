// The real registry (the other variant tests use a fixture dimension: see jest.setup.ts), on a demo build each case
// gives: the result does not depend on the config setup last wrote
jest.unmock('@/lib/variant/registry')

describe('variant registry', () => {
  it('has one fixed value on a shop config: no visitor can choose integrations', () => {
    jest.isolateModules(() => {
      jest.doMock('@/lib/demo.generated', () => ({ demo: null }))
      const { VARIANT_DIMENSIONS } = jest.requireActual<
        typeof import('@/lib/variant/registry')
      >('@/lib/variant/registry')

      expect(VARIANT_DIMENSIONS).toEqual([
        expect.objectContaining({
          name: 'integrations',
          allowed: ['shop'],
          defaultValue: 'shop',
        }),
      ])
    })
  })

  it('offers every selection setup wrote, with the demo on', () => {
    jest.isolateModules(() => {
      jest.doMock('@/lib/demo.generated', () => ({
        demo: {
          selections: [
            'mock_none_mock_mock_mock',
            'mock-b_none_mock_mock_standin',
          ],
          defaultSelection: 'mock_none_mock_mock_mock',
        },
      }))
      const { VARIANT_DIMENSIONS } = jest.requireActual<
        typeof import('@/lib/variant/registry')
      >('@/lib/variant/registry')

      expect(VARIANT_DIMENSIONS[0]).toMatchObject({
        cookie: 'integrations',
        header: 'X-Integrations',
        allowed: ['mock_none_mock_mock_mock', 'mock-b_none_mock_mock_standin'],
        defaultValue: 'mock_none_mock_mock_mock',
      })
    })
  })

  it("lets the browser send every variant dimension's header to the BFF (CORS)", () => {
    const { DEFAULT_CORS_HEADERS } =
      jest.requireActual<typeof import('@config/constants')>(
        '@config/constants'
      )
    const allowed = DEFAULT_CORS_HEADERS.map((h) => h.toLowerCase())
    for (const demo of [
      null,
      {
        selections: ['mock_none_mock_mock_mock'],
        defaultSelection: 'mock_none_mock_mock_mock',
      },
    ]) {
      jest.isolateModules(() => {
        jest.doMock('@/lib/demo.generated', () => ({ demo }))
        const { VARIANT_DIMENSIONS } = jest.requireActual<
          typeof import('@/lib/variant/registry')
        >('@/lib/variant/registry')
        for (const { header } of VARIANT_DIMENSIONS) {
          expect(allowed).toContain(header.toLowerCase())
        }
      })
    }
  })
})
