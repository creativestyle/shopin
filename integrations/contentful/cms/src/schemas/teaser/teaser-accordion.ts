import { z } from 'zod'
import { RichTextLinksSchema } from '../rich-text'
import { linkedItems } from '../linked-items'

/** Accordion item body: plain string or rich text document wrapper. */
export const AccordionItemBodySchema = z.union([
  z.string(),
  z.object({ json: z.unknown(), links: RichTextLinksSchema.optional() }),
])

const AccordionItemEntryApiResponseSchema = z.object({
  title: z.string().optional().nullable(),
  expanded: z.boolean().optional().nullable(),
  body: AccordionItemBodySchema.optional().nullable(),
})

export const TeaserAccordionApiResponseSchema = z.object({
  __typename: z.literal('TeaserAccordion'),
  title: z.string().optional().nullable(),
  accordion: z
    .object({
      title: z.string().optional().nullable(),
      mode: z.enum(['single', 'multiple']).optional().nullable(),
      itemsCollection: z
        .object({
          items: linkedItems(AccordionItemEntryApiResponseSchema),
        })
        .optional()
        .nullable(),
    })
    .optional()
    .nullable(),
})

export type TeaserAccordionApiResponse = z.infer<
  typeof TeaserAccordionApiResponseSchema
>
