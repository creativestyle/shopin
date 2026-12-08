import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CarouselNavigation } from '../carousel-navigation'

describe('CarouselNavigation', () => {
  const defaultProps = {
    currentIndex: 1,
    isNextSlidePossible: true,
    onSlideToPrev: jest.fn(),
    onSlideToNext: jest.fn(),
    carouselId: 'test-carousel-id',
  }

  beforeEach(() => {
    jest.clearAllMocks()
  })

  // Helper function to get next button by aria-label
  const getNextButton = () => {
    return screen.queryByRole('button', { name: /next/i })
  }

  // Helper function to get previous button by aria-label
  const getPrevButton = () => {
    return screen.queryByRole('button', { name: /previous/i })
  }

  describe('Basic rendering', () => {
    it('renders next button when next slide is possible', () => {
      render(<CarouselNavigation {...defaultProps} />)

      const nextButton = getNextButton()
      expect(nextButton).toBeInTheDocument()
    })

    it('does not render previous button when at start', () => {
      render(
        <CarouselNavigation
          {...defaultProps}
          currentIndex={1}
        />
      )

      const prevButton = getPrevButton()
      expect(prevButton).not.toBeInTheDocument()
    })

    it('renders previous button when not at start', () => {
      render(
        <CarouselNavigation
          {...defaultProps}
          currentIndex={2}
        />
      )

      const prevButton = getPrevButton()
      expect(prevButton).toBeInTheDocument()
    })

    it('does not render next button when next slide is not possible', () => {
      render(
        <CarouselNavigation
          {...defaultProps}
          isNextSlidePossible={false}
        />
      )

      const nextButton = getNextButton()
      expect(nextButton).not.toBeInTheDocument()
    })
  })

  describe('User interactions', () => {
    it('calls onSlideToPrev when previous button is clicked', async () => {
      const user = userEvent.setup()
      const onSlideToPrev = jest.fn()

      render(
        <CarouselNavigation
          {...defaultProps}
          currentIndex={2}
          onSlideToPrev={onSlideToPrev}
        />
      )

      const prevButton = getPrevButton()
      expect(prevButton).toBeInTheDocument()
      await user.click(prevButton!)

      expect(onSlideToPrev).toHaveBeenCalledTimes(1)
    })

    it('calls onSlideToNext when next button is clicked', async () => {
      const user = userEvent.setup()
      const onSlideToNext = jest.fn()

      render(
        <CarouselNavigation
          {...defaultProps}
          onSlideToNext={onSlideToNext}
        />
      )

      const nextButton = getNextButton()
      expect(nextButton).toBeInTheDocument()
      await user.click(nextButton!)

      expect(onSlideToNext).toHaveBeenCalledTimes(1)
    })
  })

  describe('Edge cases', () => {
    it('renders with only next button visible', () => {
      render(
        <CarouselNavigation
          {...defaultProps}
          currentIndex={1}
          isNextSlidePossible={true}
        />
      )

      expect(getPrevButton()).not.toBeInTheDocument()
      expect(getNextButton()).toBeInTheDocument()
    })

    it('renders with no buttons when at start and next not possible', () => {
      render(
        <CarouselNavigation
          {...defaultProps}
          currentIndex={1}
          isNextSlidePossible={false}
        />
      )

      expect(getPrevButton()).not.toBeInTheDocument()
      expect(getNextButton()).not.toBeInTheDocument()
    })
  })

  describe('size', () => {
    it('renders large hover-revealed buttons by default', () => {
      render(<CarouselNavigation {...defaultProps} />)

      const nextButton = getNextButton()
      expect(nextButton).toHaveClass('size-14', 'opacity-0')
    })

    it('renders small always-visible buttons when size is sm', () => {
      render(
        <CarouselNavigation
          {...defaultProps}
          size='sm'
        />
      )

      const nextButton = getNextButton()
      expect(nextButton).toHaveClass('size-8')
      expect(nextButton).not.toHaveClass('size-14')
      expect(nextButton).not.toHaveClass('opacity-0')
    })
  })

  describe('Focus at the carousel boundary', () => {
    const renderWithScroller = (props: Partial<typeof defaultProps> = {}) => {
      const ui = (p: Partial<typeof defaultProps>) => (
        <>
          <CarouselNavigation
            {...defaultProps}
            {...props}
            {...p}
          />
          <div
            id={defaultProps.carouselId}
            tabIndex={0}
            data-testid='scroller'
          />
        </>
      )
      const result = render(ui({}))
      return {
        ...result,
        rerenderWith: (p: Partial<typeof defaultProps>) =>
          result.rerender(ui(p)),
      }
    }

    const getScroller = () => screen.getByTestId('scroller')

    it('moves focus to the slides container when the focused previous arrow disappears', () => {
      const { rerenderWith } = renderWithScroller({ currentIndex: 2 })
      getPrevButton()!.focus()

      rerenderWith({ currentIndex: 1 })

      expect(getPrevButton()).not.toBeInTheDocument()
      expect(getScroller()).toHaveFocus()
    })

    it('moves focus to the slides container when the focused next arrow disappears', () => {
      const { rerenderWith } = renderWithScroller({ currentIndex: 2 })
      getNextButton()!.focus()

      rerenderWith({ currentIndex: 2, isNextSlidePossible: false })

      expect(getNextButton()).not.toBeInTheDocument()
      expect(getScroller()).toHaveFocus()
    })

    it('moves focus to the slides container when no arrow is left', () => {
      const { rerenderWith } = renderWithScroller({ currentIndex: 2 })
      getPrevButton()!.focus()

      rerenderWith({ currentIndex: 1, isNextSlidePossible: false })

      expect(getScroller()).toHaveFocus()
    })

    it('moves focus without scrolling the page', () => {
      const { rerenderWith } = renderWithScroller({ currentIndex: 2 })
      getPrevButton()!.focus()
      const focus = jest.spyOn(getScroller(), 'focus')

      rerenderWith({ currentIndex: 1 })

      expect(focus).toHaveBeenCalledWith({ preventScroll: true })
    })

    it('moves focus even when the arrow is not keyboard-focused', () => {
      const { rerenderWith } = renderWithScroller({ currentIndex: 2 })
      const prevButton = getPrevButton()!
      prevButton.focus()
      jest
        .spyOn(prevButton, 'matches')
        .mockImplementation((selector) => selector !== ':focus-visible')

      rerenderWith({ currentIndex: 1 })

      expect(getScroller()).toHaveFocus()
    })

    it('leaves focus alone when an unfocused arrow disappears', () => {
      const { rerenderWith } = renderWithScroller({ currentIndex: 2 })
      getNextButton()!.focus()

      rerenderWith({ currentIndex: 1 })

      expect(getNextButton()).toHaveFocus()
    })

    it('keeps focus on an arrow that stays across re-renders', () => {
      const { rerenderWith } = renderWithScroller({ currentIndex: 2 })
      getPrevButton()!.focus()

      rerenderWith({ currentIndex: 2, onSlideToPrev: jest.fn() })

      expect(getPrevButton()).toHaveFocus()
    })
  })
})
