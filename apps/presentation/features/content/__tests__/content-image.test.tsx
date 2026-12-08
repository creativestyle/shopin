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

  it('lazy-loads an image by default', () => {
    render(
      <ContentImage image={{ url: 'https://cdn.example/a.jpg', alt: 'A' }} />
    )
    expect(screen.getByRole('img', { name: 'A' })).toHaveAttribute(
      'loading',
      'lazy'
    )
  })

  it('loads an eager image right away without raising its priority', () => {
    render(
      <ContentImage
        image={{ url: 'https://cdn.example/a.jpg', alt: 'A' }}
        eager
      />
    )
    const img = screen.getByRole('img', { name: 'A' })
    expect(img).toHaveAttribute('loading', 'eager')
    expect(img).not.toHaveAttribute('fetchpriority')
  })

  it('gives a preloaded image high priority, even when also eager', () => {
    render(
      <ContentImage
        image={{ url: 'https://cdn.example/a.jpg', alt: 'A' }}
        preload
        eager
      />
    )
    expect(screen.getByRole('img', { name: 'A' })).toHaveAttribute(
      'fetchpriority',
      'high'
    )
  })
})
