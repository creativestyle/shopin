import type { Meta, StoryObj } from '@storybook/react'
import { ProductGallery } from '@/components/ui/product-gallery'

const image = (n: number) => ({
  type: 'image' as const,
  src: './product-image.png',
  alt: `Product image ${n}`,
})

const meta: Meta<typeof ProductGallery> = {
  title: 'UI/ProductGallery',
  component: ProductGallery,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
}

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  args: {
    media: Array.from({ length: 10 }, (_, i) => image(i + 1)),
    initialVisible: 6,
  },
}

export const WithVideoAnd360View: Story = {
  args: {
    media: [
      image(1),
      {
        type: 'video',
        src: './videos/product-media.webm',
        poster: './images/product-media/video-poster.svg',
        alt: 'Metal table turning on the spot',
      },
      {
        type: 'spin',
        frames: Array.from(
          { length: 24 },
          (_, i) =>
            `./images/product-media/spin-${String(i + 1).padStart(2, '0')}.svg`
        ),
        alt: 'Metal table',
      },
      image(2),
    ],
  },
}
