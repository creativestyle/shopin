import {
  HeaderResponseSchema,
  FooterResponseSchema,
  type HeaderResponse,
  type FooterResponse,
  type FooterSectionResponse,
} from '@core/contracts/content/layout'
import type {
  FooterItemApiResponse,
  FooterLinkApiResponse,
} from '../schemas/footer'
import type { TopBarItemApiResponse } from '../schemas/header'
import { LinkTargetSchema } from '@core/contracts/content/cms-link'
import { mapLinkEntryToCmsLink } from './cms-link'

/**
 * Maps Contentful top bar item to contract HeaderResponse.
 * Validates output with HeaderResponseSchema from @core/contracts.
 * Expects a single top bar entry (service passes items[0]).
 */
export function mapTopBarItemToHeaderResponse(
  item: TopBarItemApiResponse | null | undefined
): HeaderResponse | null {
  if (item == null) {
    return null
  }
  const messages = item.topBarMessages
    ? String(item.topBarMessages)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
    : []
  return HeaderResponseSchema.parse({ topBarMessages: messages })
}

/**
 * Maps Contentful footer item to contract FooterResponse.
 * Validates output with FooterResponseSchema from @core/contracts.
 * linkedPage slugs map to unprefixed paths; the presentation Link adds the locale.
 */
export function mapFooterItemToFooterResponse(
  footer: FooterItemApiResponse
): FooterResponse {
  const resolveLinkUrl = (footerLink: FooterLinkApiResponse): string => {
    const pageSlug = footerLink.linkedPage?.slug?.trim().replace(/^\/+/, '')
    if (pageSlug) {
      return `/${pageSlug}`
    }
    return (footerLink.url ?? '').trim() || '#'
  }

  const linkLabel = (footerLink: FooterLinkApiResponse): string => {
    const trimmedLabel = (footerLink.label ?? '').trim()
    if (trimmedLabel && trimmedLabel.toLowerCase() !== 'untitled') {
      return trimmedLabel
    }
    return (footerLink.url ?? '').trim()
  }

  const toCmsLink = (footerLink: FooterLinkApiResponse) => {
    const base = mapLinkEntryToCmsLink(footerLink)
    const resolvedUrl = resolveLinkUrl(footerLink)
    const url = resolvedUrl !== '#' ? resolvedUrl : (base?.url ?? '#')
    if (!base) {
      return { label: linkLabel(footerLink), url }
    }
    const target = footerLink.target?.trim()
      ? LinkTargetSchema.parse(footerLink.target.trim())
      : base.target
    return {
      ...base,
      label: base.label.trim() || linkLabel(footerLink),
      url,
      target,
    }
  }

  // A link without a destination (its page unpublished, no url of its own) would do nothing: left out
  const toCmsLinks = (
    footerLinks: FooterLinkApiResponse[] | null | undefined
  ) =>
    (footerLinks ?? [])
      .map(toCmsLink)
      .filter((link) => link.label && !['', '#'].includes(link.url.trim()))

  const sections: FooterSectionResponse[] = (
    footer.footerLinksCollection?.items ?? []
  ).flatMap((footerSection) => {
    const entries = footerSection.linksCollection?.items ?? []
    const links = toCmsLinks(entries)
    const title = (footerSection.title ?? '').trim()
    // A column whose every link was left out goes with them
    return (title || links.length) && (links.length || !entries.length)
      ? [{ title, links }]
      : []
  })

  const legalLinks = toCmsLinks(footer.legalLinksCollection?.items)

  const optionalString = (value: unknown): string | undefined =>
    value != null && String(value).trim() !== ''
      ? String(value).trim()
      : undefined

  const paymentMethodsList = optionalString(footer.paymentMethodsList)
  const paymentMethods = paymentMethodsList
    ? {
        title: optionalString(footer.paymentMethodsTitle) ?? '',
        methods: paymentMethodsList
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean),
      }
    : undefined

  const customerServicePhone = optionalString(footer.customerServicePhone)
  const customerServiceHours = optionalString(footer.customerServiceHours)
  const customerServiceContactUs = toCmsLinks(
    footer.customerServiceContactUs && [footer.customerServiceContactUs]
  )[0]
  const customerService =
    customerServicePhone || customerServiceHours || customerServiceContactUs
      ? {
          title: optionalString(footer.customerServiceTitle) ?? '',
          phone: customerServicePhone,
          hours: customerServiceHours,
          contactUs: customerServiceContactUs,
        }
      : undefined

  const newsletterSignUp = toCmsLinks(
    footer.newsletterSignUpLink && [footer.newsletterSignUpLink]
  )[0]

  const built = {
    sections,
    legalLinks,
    copyright: optionalString(footer.copyright),
    newsletter:
      optionalString(footer.newsletterTitle) ||
      optionalString(footer.newsletterDescription)
        ? {
            title: optionalString(footer.newsletterTitle) ?? '',
            description: optionalString(footer.newsletterDescription) ?? '',
            voucherText: optionalString(footer.newsletterVoucherText),
            descriptionEnd: optionalString(footer.newsletterDescriptionEnd),
            signUp: newsletterSignUp,
          }
        : undefined,
    customerService,
    paymentMethods,
    country: optionalString(footer.languageTitle)
      ? { title: optionalString(footer.languageTitle) ?? '' }
      : undefined,
  }
  return FooterResponseSchema.parse(built)
}
