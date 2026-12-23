import { fireEvent, screen } from '@testing-library/react'
import { GalleryVideo } from '@/components/ui/gallery-video'
import { renderInLocale } from '@/test-utils/intl'

jest.unmock('next-intl')

function renderVideo(captionsUrl: string) {
  renderInLocale(
    <GalleryVideo
      src='https://media.example.com/table.webm'
      poster='https://media.example.com/table.jpg'
      alt='Table turning'
      captionsUrl={captionsUrl}
    />,
    'de'
  )
  return () => screen.getByLabelText('Table turning')
}

describe('GalleryVideo', () => {
  it('loads captions from the page’s own origin without CORS, so any video host plays', () => {
    const video = renderVideo('/captions/table.vtt')

    expect(video()).not.toHaveAttribute('crossorigin')
    expect(video().querySelector('track')).toHaveAttribute(
      'src',
      '/captions/table.vtt'
    )
  })

  it('asks for CORS when the captions sit on another host', () => {
    const video = renderVideo('https://media.example.com/table.vtt')

    expect(video()).toHaveAttribute('crossorigin', 'anonymous')
  })

  it('plays without captions when the video host refuses CORS', () => {
    const video = renderVideo('https://media.example.com/table.vtt')

    fireEvent.play(video())
    fireEvent.error(video())

    expect(video()).not.toHaveAttribute('crossorigin')
    expect(video().querySelector('track')).toBeNull()
    expect(video()).toHaveProperty('autoplay', true)
  })

  it('does not start a video nobody played when it falls back', () => {
    const video = renderVideo('https://media.example.com/table.vtt')

    fireEvent.error(video())

    expect(video().querySelector('track')).toBeNull()
    expect(video()).toHaveProperty('autoplay', false)
  })

  it('names the captions track in the shop’s language, but claims no language for the file', () => {
    const video = renderVideo('/captions/table.vtt')
    const track = video().querySelector('track')

    expect(track).toHaveAttribute('label', 'Untertitel')
    expect(track).not.toHaveAttribute('srclang')
  })
})
