import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ConfigurableOptions } from '@/components/ui/configurable-options/configurable-options'

const mockRouterReplace = jest.fn()
const mockUpdateUrl = jest.fn()

jest.mock('next/navigation', () => ({
  __esModule: true,
  useRouter: () => ({ replace: mockRouterReplace }),
  usePathname: () => '/p/test-product',
  useSearchParams: () => new URLSearchParams(),
}))

type UseVariantUrlReturn = {
  updateUrl: typeof mockUpdateUrl
  variantId: string | null
}

const mockUseVariantUrl: jest.Mock<UseVariantUrlReturn, []> = jest
  .fn()
  .mockReturnValue({
    updateUrl: mockUpdateUrl,
    variantId: null,
  })

// Values show in the text, so a test can read what the live region announces
jest.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, string>) =>
    [key, ...Object.values(values ?? {})].join(' '),
}))

jest.mock('../use-variant-url', () => ({
  useVariantUrl: () => mockUseVariantUrl(),
}))

// Sparse: Red only in S, Blue only in M
const sparseOptions = [
  {
    key: 'color',
    label: 'Color',
    type: 'string' as const,
    options: [{ label: 'Red' }, { label: 'Blue' }],
  },
  {
    key: 'size',
    label: 'Size',
    type: 'string' as const,
    options: [{ label: 'S' }, { label: 'M' }],
  },
]
const sparseVariants = [
  {
    id: '1',
    attributes: [
      { name: 'color', label: 'Color', value: 'Red' },
      { name: 'size', label: 'Size', value: 'S' },
    ],
  },
  {
    id: '2',
    attributes: [
      { name: 'color', label: 'Color', value: 'Blue' },
      { name: 'size', label: 'Size', value: 'M' },
    ],
  },
]

describe('ConfigurableOptions', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockUseVariantUrl.mockReturnValue({
      updateUrl: mockUpdateUrl,
      variantId: null,
    })
  })

  it('renders and handles selection changes', async () => {
    const user = userEvent.setup()
    const onChange = jest.fn()

    render(
      <ConfigurableOptions
        options={[
          {
            key: 'color',
            label: 'Color',
            type: 'color',
            options: [
              { label: 'Black', swatch: '#000000' },
              { label: 'White', swatch: '#FFFFFF' },
            ],
          },
          {
            key: 'size',
            label: 'Size',
            type: 'string',
            options: [{ label: 'S' }, { label: 'M' }],
          },
        ]}
        onChangeOption={onChange}
      />
    )

    expect(screen.getByText('Color')).toBeInTheDocument()
    expect(screen.getByText('Size')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'M' }))
    expect(onChange).toHaveBeenCalledWith('size', 'M')
  })

  it('groups each option set under its label', () => {
    render(
      <ConfigurableOptions
        options={[
          {
            key: 'color',
            label: 'Color',
            type: 'color',
            options: [{ label: 'Black', swatch: '#000000' }],
          },
          {
            key: 'size',
            label: 'Size',
            type: 'string',
            options: [{ label: 'S' }, { label: 'M' }],
          },
        ]}
      />
    )

    const color = screen.getByRole('group', { name: 'Color' })
    const size = screen.getByRole('group', { name: 'Size' })
    expect(
      within(color).getByRole('button', { name: 'Black' })
    ).toBeInTheDocument()
    expect(within(size).getAllByRole('button')).toHaveLength(2)
  })

  it('calls updateUrl with variant ID when selecting options that match an existing variant', async () => {
    const user = userEvent.setup()
    const variantId = 'variant-123'

    render(
      <ConfigurableOptions
        options={[
          {
            key: 'color',
            label: 'Color',
            type: 'color',
            options: [
              { label: 'Black', swatch: '#000000' },
              { label: 'White', swatch: '#FFFFFF' },
            ],
          },
          {
            key: 'size',
            label: 'Size',
            type: 'string',
            options: [{ label: 'S' }, { label: 'M' }],
          },
        ]}
        variants={[
          {
            id: variantId,
            attributes: [
              { name: 'color', label: 'Color', value: 'Black' },
              { name: 'size', label: 'Size', value: 'M' },
            ],
          },
          {
            id: 'variant-456',
            attributes: [
              { name: 'color', label: 'Color', value: 'White' },
              { name: 'size', label: 'Size', value: 'S' },
            ],
          },
        ]}
      />
    )

    // Select first option (color: Black)
    await user.click(screen.getByTitle('Black'))

    // updateUrl should be called without variant ID when not all options are selected
    expect(mockUpdateUrl).toHaveBeenCalledWith()

    jest.clearAllMocks()

    // Select second option (size: M) - now all options match variant-123
    await user.click(screen.getByRole('button', { name: 'M' }))

    // updateUrl should be called with the matching variant ID
    expect(mockUpdateUrl).toHaveBeenCalledWith(variantId)
  })

  it('preselects options based on variant ID from URL', () => {
    const variantId = 'variant-123'

    // Mock useVariantUrl to return a variantId from URL
    mockUseVariantUrl.mockReturnValueOnce({
      updateUrl: mockUpdateUrl,
      variantId,
    })

    render(
      <ConfigurableOptions
        options={[
          {
            key: 'color',
            label: 'Color',
            type: 'color',
            options: [
              { label: 'Black', swatch: '#000000' },
              { label: 'White', swatch: '#FFFFFF' },
            ],
          },
          {
            key: 'size',
            label: 'Size',
            type: 'string',
            options: [{ label: 'S' }, { label: 'M' }],
          },
        ]}
        variants={[
          {
            id: variantId,
            attributes: [
              { name: 'color', label: 'Color', value: 'Black' },
              { name: 'size', label: 'Size', value: 'M' },
            ],
          },
          {
            id: 'variant-456',
            attributes: [
              { name: 'color', label: 'Color', value: 'White' },
              { name: 'size', label: 'Size', value: 'S' },
            ],
          },
        ]}
      />
    )

    // Check that the selected values are displayed in the labels
    // Text is split across spans, so we find the label and check the parent's textContent
    const colorLabel = screen.getByText('Color')
    expect(colorLabel.closest('div')?.textContent).toBe('Color: Black')

    const sizeLabel = screen.getByText('Size')
    expect(sizeLabel.closest('div')?.textContent).toBe('Size: M')

    // Check that the color button is selected (aria-pressed="true")
    const blackButton = screen.getByTitle('Black')
    expect(blackButton).toHaveAttribute('aria-pressed', 'true')

    // Check that the size button is selected (aria-pressed="true")
    const sizeMButton = screen.getByRole('button', { name: 'M' })
    expect(sizeMButton).toHaveAttribute('aria-pressed', 'true')
  })

  it('preselects the variant the page renders when the URL holds none', () => {
    render(
      <ConfigurableOptions
        options={[
          {
            key: 'size',
            label: 'Size',
            type: 'string',
            options: [{ label: 'S' }, { label: 'M' }],
          },
        ]}
        variants={[
          {
            id: '1',
            attributes: [{ name: 'size', label: 'Size', value: 'S' }],
          },
          {
            id: '2',
            attributes: [{ name: 'size', label: 'Size', value: 'M' }],
          },
        ]}
        renderedVariantId='2'
      />
    )

    expect(screen.getByRole('button', { name: 'M' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
  })

  it('keeps the rendered variant selected when the URL names an unknown variant', () => {
    mockUseVariantUrl.mockReturnValue({
      updateUrl: mockUpdateUrl,
      variantId: '999',
    })

    render(
      <ConfigurableOptions
        options={sparseOptions}
        variants={sparseVariants}
        renderedVariantId='1'
      />
    )

    expect(screen.getByRole('button', { name: 'S' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
  })

  it('lets a value that exists only outside the current picks be clicked, and lands on a variant that has it', async () => {
    const user = userEvent.setup()
    render(
      <ConfigurableOptions
        options={sparseOptions}
        variants={sparseVariants}
        renderedVariantId='1'
      />
    )

    const blue = screen.getByRole('button', { name: 'Blue' })
    expect(blue).toBeEnabled()

    await user.click(blue)

    expect(mockUpdateUrl).toHaveBeenCalledWith('2')
    expect(blue).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'M' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
  })

  it('keeps the picks and the URL when the selected value is clicked again', async () => {
    const user = userEvent.setup()
    render(
      <ConfigurableOptions
        options={sparseOptions}
        variants={sparseVariants}
        renderedVariantId='1'
      />
    )

    await user.click(screen.getByRole('button', { name: 'S' }))

    expect(mockUpdateUrl).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Red' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(screen.getByRole('button', { name: 'S' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
  })

  it('falls back to the variant with the clicked value that keeps the most current picks', async () => {
    const user = userEvent.setup()
    const option = (key: string, labels: string[]) => ({
      key,
      label: key,
      type: 'string' as const,
      options: labels.map((label) => ({ label })),
    })
    const variant = (id: string, color: string, size: string, fit: string) => ({
      id,
      attributes: [
        { name: 'color', label: 'color', value: color },
        { name: 'size', label: 'size', value: size },
        { name: 'fit', label: 'fit', value: fit },
      ],
    })
    render(
      <ConfigurableOptions
        options={[
          option('color', ['Red', 'Blue']),
          option('size', ['M', 'L']),
          option('fit', ['Classic', 'Slim']),
        ]}
        variants={[
          variant('1', 'Red', 'M', 'Classic'),
          variant('2', 'Blue', 'L', 'Slim'),
          variant('3', 'Red', 'L', 'Slim'),
        ]}
        renderedVariantId='1'
      />
    )

    await user.click(screen.getByRole('button', { name: 'L' }))

    expect(mockUpdateUrl).toHaveBeenCalledWith('3')
    expect(screen.getByRole('button', { name: 'Red' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(screen.getByRole('button', { name: 'Slim' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(screen.getByRole('status')).toHaveTextContent(
      /^optionChanged fit Slim$/
    )
  })

  it('disables a value that makes no variant with the picks a parent controls', () => {
    render(
      <ConfigurableOptions
        options={sparseOptions}
        variants={sparseVariants}
        selected={{ color: 'Red', size: 'S' }}
      />
    )

    expect(screen.getByRole('button', { name: 'Blue' })).toBeDisabled()
  })

  it('does not name a value out of stock that the picks a parent controls disable', () => {
    render(
      <ConfigurableOptions
        options={sparseOptions}
        variants={[
          sparseVariants[0],
          { ...sparseVariants[1], availableQuantity: 0 },
        ]}
        selected={{ color: 'Red', size: 'S' }}
      />
    )

    // No Blue in S: a click would fall back to the sold-out Blue M, but it cannot be clicked
    const blue = screen.getByRole('button', { name: 'Blue' })
    expect(blue).toBeDisabled()
    expect(blue).not.toHaveClass('line-through')
  })

  it('preselects options when variants load after the URL already holds a variant ID', () => {
    mockUseVariantUrl.mockReturnValue({
      updateUrl: mockUpdateUrl,
      variantId: 'variant-123',
    })
    const options = [
      {
        key: 'size',
        label: 'Size',
        type: 'string' as const,
        options: [{ label: 'S' }, { label: 'M' }],
      },
    ]

    const { rerender } = render(<ConfigurableOptions options={options} />)
    expect(screen.getByRole('button', { name: 'M' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )

    rerender(
      <ConfigurableOptions
        options={options}
        variants={[
          {
            id: 'variant-123',
            attributes: [{ name: 'size', label: 'Size', value: 'M' }],
          },
        ]}
      />
    )

    expect(screen.getByRole('button', { name: 'M' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
  })

  it('names a value whose variants are sold out as out of stock, and keeps it selectable', async () => {
    const user = userEvent.setup()
    render(
      <ConfigurableOptions
        options={[
          {
            key: 'size',
            label: 'Size',
            type: 'string',
            options: [{ label: 'S' }, { label: 'M' }],
          },
        ]}
        variants={[
          {
            id: '1',
            attributes: [{ name: 'size', label: 'Size', value: 'S' }],
          },
          {
            id: '2',
            availableQuantity: 0,
            attributes: [{ name: 'size', label: 'Size', value: 'M' }],
          },
        ]}
        renderedVariantId='1'
      />
    )

    expect(screen.getByRole('button', { name: 'S' })).toBeEnabled()
    const soldOut = screen.getByRole('button', { name: 'optionOutOfStock M' })
    expect(soldOut).toBeEnabled()
    expect(soldOut).not.toHaveAttribute('aria-disabled')
    expect(soldOut).toHaveClass('line-through')

    await user.click(soldOut)

    expect(mockUpdateUrl).toHaveBeenCalledWith('2')
  })

  it('names a swatch out of stock when the variant a click lands on is sold out', () => {
    render(
      <ConfigurableOptions
        options={[
          {
            key: 'color',
            label: 'Color',
            type: 'color',
            options: [
              { label: 'Red', swatch: '#ff0000' },
              { label: 'Blue', swatch: '#0000ff' },
            ],
          },
          {
            key: 'size',
            label: 'Size',
            type: 'string',
            options: [{ label: 'S' }, { label: 'M' }],
          },
        ]}
        variants={[
          sparseVariants[0],
          { ...sparseVariants[1], availableQuantity: 0 },
        ]}
        renderedVariantId='1'
      />
    )

    // No Blue in S: a click falls back to the sold-out Blue M
    expect(
      screen.getByRole('button', { name: 'optionOutOfStock Blue' })
    ).toHaveAttribute('title', 'optionOutOfStock Blue')
    expect(screen.getByRole('button', { name: 'Red' })).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'optionOutOfStock M' })
    ).toBeInTheDocument()
  })

  it('falls back to a variant in stock before one that keeps as many picks', async () => {
    const user = userEvent.setup()
    render(
      <ConfigurableOptions
        options={[
          {
            key: 'color',
            label: 'Color',
            type: 'string',
            options: [{ label: 'Red' }, { label: 'Blue' }],
          },
          {
            key: 'size',
            label: 'Size',
            type: 'string',
            options: [{ label: 'S' }, { label: 'M' }, { label: 'L' }],
          },
        ]}
        variants={[
          sparseVariants[0],
          { ...sparseVariants[1], availableQuantity: 0 },
          {
            id: '3',
            attributes: [
              { name: 'color', label: 'Color', value: 'Blue' },
              { name: 'size', label: 'Size', value: 'L' },
            ],
            availableQuantity: 2,
          },
        ]}
        renderedVariantId='1'
      />
    )

    // No Blue in S: the sold-out Blue M and Blue L keep no pick each, and Blue L has stock
    await user.click(screen.getByRole('button', { name: 'Blue' }))

    expect(mockUpdateUrl).toHaveBeenCalledWith('3')
  })

  it('does not mark a value while one of its variants has stock or tracks none', () => {
    render(
      <ConfigurableOptions
        options={sparseOptions}
        variants={[
          { ...sparseVariants[0], availableQuantity: 3 },
          sparseVariants[1],
        ]}
        renderedVariantId='1'
      />
    )

    for (const name of ['Red', 'Blue', 'S', 'M']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument()
    }
  })
})
