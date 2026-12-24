import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { GalleryVideo } from '@/components/ui/gallery-video'
import { renderInLocale } from '@/test-utils/intl'

jest.unmock('next-intl')

const REMOTE_CAPTIONS = 'https://captions.example.com/table.vtt'
const VTT = 'WEBVTT\n\n00:00.000 --> 00:02.000\nThe table turns'

let fetchMock: jest.Mock
const createObjectURL = jest.fn(() => 'blob:captions-1')
const revokeObjectURL = jest.fn()

beforeEach(() => {
  fetchMock = jest.fn(async () => ({ ok: true, text: async () => VTT }))
  global.fetch = fetchMock as unknown as typeof fetch
  // jsdom has no object URLs
  Object.assign(URL, { createObjectURL, revokeObjectURL })
  createObjectURL.mockClear()
  revokeObjectURL.mockClear()
})

function renderVideo(captionsUrl: string, poster?: string) {
  const rendered = renderInLocale(
    <GalleryVideo
      src='https://media.example.com/table.webm'
      poster={poster}
      alt='Table turning'
      captionsUrl={captionsUrl}
    />,
    'de'
  )
  return { ...rendered, video: () => screen.getByLabelText('Table turning') }
}

const trackOf = (video: HTMLElement) => video.querySelector('track')

describe('GalleryVideo', () => {
  it('takes captions from the page’s own origin as they are', () => {
    const { video } = renderVideo('/captions/table.vtt')

    expect(trackOf(video())).toHaveAttribute('src', '/captions/table.vtt')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('fetches captions from another host and hands them to the track, never putting the video in CORS mode', async () => {
    const { video } = renderVideo(REMOTE_CAPTIONS)
    expect(trackOf(video())).toBeNull()

    await waitFor(() =>
      expect(trackOf(video())).toHaveAttribute('src', 'blob:captions-1')
    )
    expect(fetchMock).toHaveBeenCalledWith(
      REMOTE_CAPTIONS,
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    )
    expect(video()).not.toHaveAttribute('crossorigin')
  })

  it('plays without captions when their host refuses them, without a poster too', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    const { video } = renderVideo(REMOTE_CAPTIONS)

    await act(async () => {})

    expect(trackOf(video())).toBeNull()
    expect(video()).not.toHaveAttribute('crossorigin')
    expect(video()).toHaveAttribute(
      'src',
      'https://media.example.com/table.webm'
    )
    expect(video()).toHaveAttribute('preload', 'metadata')
  })

  it('keeps the element, its focus and its captions when the video fails', async () => {
    const { video } = renderVideo(REMOTE_CAPTIONS, '/table.jpg')
    await waitFor(() => expect(trackOf(video())).not.toBeNull())
    const element = video()
    element.focus()

    fireEvent.play(element)
    fireEvent.error(element)

    expect(video()).toBe(element)
    expect(element).toHaveFocus()
    expect(trackOf(element)).toHaveAttribute('src', 'blob:captions-1')
    expect(element).toHaveProperty('autoplay', false)
  })

  it('lets go of the fetched captions when it goes', async () => {
    const { video, unmount } = renderVideo(REMOTE_CAPTIONS)
    await waitFor(() => expect(trackOf(video())).not.toBeNull())

    unmount()

    expect(revokeObjectURL).toHaveBeenCalledWith('blob:captions-1')
  })

  it('names the captions track in the shop’s language, but claims no language for the file', () => {
    const { video } = renderVideo('/captions/table.vtt')
    const track = trackOf(video())

    expect(track).toHaveAttribute('label', 'Untertitel')
    expect(track).not.toHaveAttribute('srclang')
  })
})
