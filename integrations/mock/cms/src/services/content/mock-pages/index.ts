import { NotFoundException } from '@nestjs/common'
import type { ContentPageResponse } from '@core/contracts/content/page'
import { placeholderImage } from './base'
import { getHomepage } from './homepage'
import { getAboutPage } from './about'
import { getSupportPage } from './support'
import { getDefaultPage } from './default-page'

export function getContentPageBySlug(slug: string): ContentPageResponse {
  const placeholder = placeholderImage
  switch (slug) {
    case 'homepage':
      return getHomepage(placeholder)
    case 'about':
      return getAboutPage(placeholder)
    case 'support':
      return getSupportPage()
    // the storefront's legal links (footer, checkout)
    case 'imprint':
    case 'terms':
    case 'privacy':
      return getDefaultPage(slug, placeholder)
    default:
      // like a real CMS: a page it does not have is not found (404), never a filler page
      throw new NotFoundException('Page not found')
  }
}
