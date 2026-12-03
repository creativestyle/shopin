import { render, screen } from '@testing-library/react'
import { ContentImage } from '../content-image'

jest.mock('@/lib/images.generated', () => ({
  imageSources: [
    {
      hosts: ['cdn.example'],
      loader: ({ src, width }: { src: string; width: number }) =>
        `${src}?w=${width}`,
    },
  ],
}))

describe('ContentImage', () => {
  it('shows an image from a host no integration declares as given, unoptimised', () => {
    const url = 'https://editor.example/uploads/banner.jpg'
    render(
      <ContentImage
        image={{ url, alt: 'Banner' }}
        sizes='100vw'
      />
    )
    expect(screen.getByRole('img', { name: 'Banner' })).toHaveAttribute(
      'src',
      url
    )
  })

  it("sizes an image on a declared host with that integration's loader", () => {
    render(
      <ContentImage
        image={{ url: 'https://cdn.example/a.jpg', alt: 'Hero' }}
        sizes='100vw'
      />
    )
    expect(screen.getByRole('img', { name: 'Hero' })).toHaveAttribute(
      'src',
      'https://cdn.example/a.jpg?w=3840'
    )
  })
})
