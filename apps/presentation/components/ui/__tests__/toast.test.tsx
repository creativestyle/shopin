import React from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import { Toast, addToast, dismissToastById, dismissAllToasts } from '../toast'
import { toast as sonnerToast } from 'sonner'

// Mock sonner toast functions
jest.mock('sonner', () => ({
  toast: {
    custom: jest.fn(),
    dismiss: jest.fn(),
  },
}))

// Mock the Button component
interface MockButtonProps {
  children: React.ReactNode
  onClick?: () => void
  variant?: string
  className?: string
}

jest.mock('../button', () => ({
  Button: ({ children, onClick, ...props }: MockButtonProps) => (
    <button
      onClick={onClick}
      {...props}
    >
      {children}
    </button>
  ),
}))

describe('Toast Component', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  describe('Toast rendering', () => {
    it('renders with default props', () => {
      render(<Toast>Test message</Toast>)

      expect(screen.getByText('Test message')).toBeInTheDocument()
      expect(screen.getByRole('status')).toBeInTheDocument()
    })

    it('renders with custom id', () => {
      render(<Toast id='test-id'>Test message</Toast>)

      expect(screen.getByText('Test message')).toBeInTheDocument()
    })

    it('renders different toast types', () => {
      const { rerender } = render(<Toast type='info'>Info message</Toast>)
      expect(screen.getByText('Info message')).toBeInTheDocument()

      rerender(<Toast type='success'>Success message</Toast>)
      expect(screen.getByText('Success message')).toBeInTheDocument()

      rerender(<Toast type='error'>Error message</Toast>)
      expect(screen.getByText('Error message')).toBeInTheDocument()

      rerender(<Toast type='warning'>Warning message</Toast>)
      expect(screen.getByText('Warning message')).toBeInTheDocument()

      rerender(<Toast type='infoLight'>Checkout info message</Toast>)
      expect(screen.getByText('Checkout info message')).toBeInTheDocument()
    })

    it('renders with critical accessibility attributes', () => {
      render(<Toast critical>Critical message</Toast>)

      const toast = screen.getByRole('alert')
      expect(toast).toHaveAttribute('aria-live', 'assertive')
      expect(toast).toHaveAttribute('aria-atomic', 'true')
    })

    it('renders with non-critical accessibility attributes', () => {
      render(<Toast>Regular message</Toast>)

      const toast = screen.getByRole('status')
      expect(toast).toHaveAttribute('aria-live', 'polite')
      expect(toast).toHaveAttribute('aria-atomic', 'true')
    })

    it('announces the error type assertively by default', () => {
      render(<Toast type='error'>Error message</Toast>)

      const toast = screen.getByRole('alert')
      expect(toast).toHaveAttribute('aria-live', 'assertive')
    })

    it('allows the error type to opt out of assertive announcement', () => {
      render(
        <Toast
          type='error'
          critical={false}
        >
          Error message
        </Toast>
      )

      expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite')
    })

    it('renders without icon when withIcon is false', () => {
      render(<Toast withIcon={false}>No icon message</Toast>)

      expect(screen.getByText('No icon message')).toBeInTheDocument()
      // Icon should not be present
      expect(
        screen.queryByRole('img', { hidden: true })
      ).not.toBeInTheDocument()
    })

    it('renders close button with accessible label', () => {
      render(<Toast>Message with close</Toast>)

      expect(screen.getByRole('button', { name: /close/i })).toBeInTheDocument()
    })

    it('puts only its text in its live region, not the close button', () => {
      render(<Toast critical>Critical message</Toast>)

      const alert = screen.getByRole('alert')
      expect(alert.textContent).toBe('Critical message')
      expect(alert).not.toContainElement(
        screen.getByRole('button', { name: /close/i })
      )
    })

    it('keeps its live region mounted while it has no text, so text added later is announced', () => {
      render(<Toast>{null}</Toast>)

      expect(screen.getByRole('status')).toBeEmptyDOMElement()
    })

    it('renders without close button when withCloseButton is false', () => {
      render(<Toast withCloseButton={false}>Message without close</Toast>)

      expect(
        screen.queryByRole('button', { name: /close/i })
      ).not.toBeInTheDocument()
    })
  })

  describe('Toast functions', () => {
    const mockToast = sonnerToast as jest.Mocked<typeof sonnerToast>

    /** The message addToast hands sonner, rendered for an id, and sonner's options. */
    const added = () => {
      const [render, options] = mockToast.custom.mock.calls[0]
      return {
        message: render('sonner-id') as React.ReactElement<
          React.ComponentProps<typeof Toast>
        >,
        options,
      }
    }

    it('addToast hands sonner the message without sonner timing it out', () => {
      addToast({
        id: 'test-id',
        type: 'success',
        duration: 5000,
        children: 'Test message',
        onDismiss: jest.fn(),
        onAutoClose: jest.fn(),
      })

      expect(mockToast.custom).toHaveBeenCalledWith(expect.any(Function), {
        id: 'test-id',
        duration: Infinity,
        onDismiss: expect.any(Function),
      })
      expect(added().message.props).toMatchObject({
        id: 'test-id',
        type: 'success',
        duration: 5000,
        children: 'Test message',
      })
    })

    it('reports a message that closed by itself as auto-closed, not as dismissed', () => {
      const onDismiss = jest.fn()
      const onAutoClose = jest.fn()
      addToast({ children: 'Test message', onDismiss, onAutoClose })
      const { message, options } = added()

      message.props.onAutoClose?.()
      // sonner reports every close as a dismissal
      options?.onDismiss?.(undefined as never)

      expect(onAutoClose).toHaveBeenCalledTimes(1)
      expect(onDismiss).not.toHaveBeenCalled()
    })

    it('reports a message the shopper closed as dismissed', () => {
      const onDismiss = jest.fn()
      const onAutoClose = jest.fn()
      addToast({ children: 'Test message', onDismiss, onAutoClose })

      added().options?.onDismiss?.(undefined as never)

      expect(onDismiss).toHaveBeenCalledTimes(1)
      expect(onAutoClose).not.toHaveBeenCalled()
    })

    it('addToast returns null when no children provided', () => {
      const result = addToast({
        type: 'info',
        children: null,
      })

      expect(result).toBeNull()
    })

    it('addToast uses default duration for error type', () => {
      addToast({
        type: 'error',
        children: 'Error message',
      })

      expect(added().message.props.duration).toBe(15000)
    })

    it('addToast uses default duration for non-error type', () => {
      addToast({
        type: 'info',
        children: 'Info message',
      })

      expect(added().message.props.duration).toBe(7000)
    })

    it('dismissToastById calls sonner toast.dismiss with id', () => {
      dismissToastById('test-id')

      expect(mockToast.dismiss).toHaveBeenCalledWith('test-id')
    })

    it('dismissAllToasts calls sonner toast.dismiss without parameters', () => {
      dismissAllToasts()

      expect(mockToast.dismiss).toHaveBeenCalledWith()
    })
  })

  describe('Close button functionality', () => {
    it('calls sonner toast.dismiss when close button is clicked', () => {
      const mockToast = sonnerToast as jest.Mocked<typeof sonnerToast>

      render(
        <Toast
          withCloseButton
          id='test-id'
        >
          Message with close
        </Toast>
      )

      const closeButton = screen.getByRole('button', { name: /close/i })
      fireEvent.click(closeButton)

      expect(mockToast.dismiss).toHaveBeenCalledWith('test-id')
    })
  })

  describe('Children rendering', () => {
    it('renders string children', () => {
      render(<Toast>Simple text message</Toast>)

      expect(screen.getByText('Simple text message')).toBeInTheDocument()
    })

    it('renders JSX children', () => {
      render(
        <Toast>
          <span>
            JSX message with <strong>bold text</strong>
          </span>
        </Toast>
      )

      expect(screen.getByText('JSX message with')).toBeInTheDocument()
      expect(screen.getByText('bold text')).toBeInTheDocument()
    })
  })
})
