import { render, screen } from '@testing-library/react'
import type { CategoryTreeNode } from '@core/contracts/product-collection/product-collection'
import { CategoryTree } from '../components/category-tree'

const CATEGORIES: CategoryTreeNode[] = [
  { id: 'shoes', name: 'Shoes', slug: 'shoes' },
  { id: 'bags', name: 'Bags', slug: 'bags' },
]

describe('CategoryTree', () => {
  it('draws the current category in gray-950 and the others in gray-500, the theme tokens', () => {
    render(
      <CategoryTree
        categories={CATEGORIES}
        currentCategoryId='shoes'
      />
    )

    expect(screen.getByRole('link', { name: 'Shoes' })).toHaveClass(
      'text-gray-950'
    )
    expect(screen.getByRole('link', { name: 'Bags' })).toHaveClass(
      'text-gray-500'
    )
  })
})
