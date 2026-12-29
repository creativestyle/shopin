import { render, screen } from '@testing-library/react'
import { useFocusOnMount } from '../use-focus-on-mount'

function Heading() {
  const ref = useFocusOnMount<HTMLHeadingElement>()
  return (
    <h1
      ref={ref}
      tabIndex={-1}
    >
      title
    </h1>
  )
}

describe('useFocusOnMount', () => {
  it('focuses its element when focus fell to the page', () => {
    render(<Heading />)

    expect(screen.getByRole('heading', { name: 'title' })).toHaveFocus()
  })

  it('focuses its element when focus sits on a container around it', () => {
    const { rerender } = render(<main tabIndex={-1} />)
    screen.getByRole('main').focus()

    rerender(
      <main tabIndex={-1}>
        <Heading />
      </main>
    )

    expect(screen.getByRole('heading', { name: 'title' })).toHaveFocus()
  })

  it('leaves focus where the shopper moved it', () => {
    render(<button type='button'>elsewhere</button>)
    const elsewhere = screen.getByRole('button', { name: 'elsewhere' })
    elsewhere.focus()

    render(<Heading />)

    expect(elsewhere).toHaveFocus()
  })
})
