import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { withDistinctFacetLabels, type Facet } from './facet'

const facet = (name: string, label: string): Facet => ({
  name,
  label,
  displayType: 'text',
  terms: [{ term: 'a', label: 'A', count: 1 }],
})
const labels = (...facets: [string, string][]) =>
  withDistinctFacetLabels(
    facets.map(([name, label]) => facet(name, label))
  ).map((f) => f.label)

describe('withDistinctFacetLabels', () => {
  it('follows a shared label with what sets the attribute name apart, the shortest name keeping it plain', () => {
    assert.deepEqual(
      labels(
        ['demo_scale', 'Scale'],
        ['brand', 'Brand'],
        ['demo_scale_length', 'Scale']
      ),
      ['Scale', 'Brand', 'Scale (length)']
    )
    assert.deepEqual(
      labels(['demo_scale', 'Mensur'], ['demo_scale_length', 'Mensur']),
      ['Mensur', 'Mensur (length)']
    )
  })

  it('names each facet by its distinct words when none of them reads as the label', () => {
    assert.deepEqual(
      labels(['demo_body_material', 'Body'], ['demo_material', 'Body']),
      ['Body (body material)', 'Body (material)']
    )
  })

  it('keeps the label plain for the facet whose name, or distinct part, reads as it', () => {
    assert.deepEqual(
      labels(['demo_pickups', 'Pickups'], ['demo_pickup_config', 'Pickups']),
      ['Pickups', 'Pickups (pickup config)']
    )
    assert.deepEqual(labels(['size', 'Size'], ['demo_size', ' size ']), [
      'Size',
      'size (demo size)',
    ])
  })

  it('gives every facet its full name when the label is no attribute name, as a German one', () => {
    assert.deepEqual(labels(['color', 'Farbe'], ['demo_color', 'Farbe']), [
      'Farbe (color)',
      'Farbe (demo color)',
    ])
  })

  it('falls back to the raw names where the spelled-out ones read alike', () => {
    assert.deepEqual(labels(['demo_scale', 'Scale'], ['demo-scale', 'Scale']), [
      'Scale',
      'Scale (demo scale)',
    ])
    assert.deepEqual(
      labels(['a_size', 'Fit'], ['b-size', 'Fit'], ['b_size', 'Fit']),
      ['Fit (a_size)', 'Fit (b-size)', 'Fit (b_size)']
    )
  })

  it('leaves labels no other facet shares, and the facets themselves, as they are', () => {
    const facets = [facet('color', 'Color'), facet('size', 'Size')]
    const distinct = withDistinctFacetLabels(facets)
    assert.equal(distinct[0], facets[0])
    assert.equal(distinct[1], facets[1])
  })
})
