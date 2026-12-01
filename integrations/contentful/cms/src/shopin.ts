import { defineIntegration } from '@core/integration-kit'
import { CONTENTFUL_IMAGE_API_HOSTS } from './image-hosts'
import { contentfulEnv } from './env'

export const contentful = () =>
  defineIntegration({
    id: 'contentful',
    label: 'Contentful',
    description: 'Pages and navigation from the space',
    env: { cms: contentfulEnv },
    // lazy: a port's Nest module and SDK load only when the config chooses it
    /* eslint-disable @typescript-eslint/no-require-imports */
    ports: {
      cms: () =>
        (
          require('./contentful-api.module') as typeof import('./contentful-api.module')
        ).default,
    },
    storefront: {
      // Contentful Images API: ?w=<width>&q=<quality>&fm=webp
      contentImages: {
        hosts: CONTENTFUL_IMAGE_API_HOSTS,
        resize: {
          kind: 'query',
          width: 'w',
          quality: 'q',
          fixed: { fm: 'webp' },
        },
      },
      // the entry editor's preview pane frames the storefront
      previewOrigins: ['https://app.contentful.com'],
      slots: {
        cms: {
          PreviewRequest: '@integrations/contentful-cms/preview#previewRequest',
        },
      },
    },
  })
