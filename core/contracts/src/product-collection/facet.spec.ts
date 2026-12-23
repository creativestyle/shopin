import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { withDistinctFacetLabels, type Facet } from './facet'

const facet = (name: string, label: string): Facet => ({
  name,
  label,
  displayType: 'text',
  terms: [{ term: 'a', label: 'A', count: 1 }],
})
const labels = (facets: Facet[]) =>
  withDistinctFacetLabels(facets).map((f) => f.label)

describe('withDistinctFacetLabels', () => {
  it('follows each shared label with the attribute name, spelled out', () => {
    assert.deepEqual(
      labels([
        facet('demo_scale', 'Scale'),
        facet('brand', 'Brand'),
        facet('demo_scale-length', 'Scale'),
      ]),
      ['Scale (demo scale)', 'Brand', 'Scale (demo scale length)']
    )
  })

  it('keeps the label of the facet whose name reads the same, in any case or spacing', () => {
    assert.deepEqual(
      labels([facet('size', 'Size'), facet('demo_size', ' size ')]),
      ['Size', ' size  (demo size)']
    )
  })

  it('leaves labels no other facet shares, and the facets themselves, as they are', () => {
    const facets = [facet('color', 'Color'), facet('size', 'Size')]
    const distinct = withDistinctFacetLabels(facets)
    assert.equal(distinct[0], facets[0])
    assert.equal(distinct[1], facets[1])
  })
})
