import { Logger } from '@nestjs/common'
import {
  PRODUCT_ATTRIBUTE_GROUPS,
  type Client,
} from '@integrations/commercetools-core'
import {
  AttributeGroupPagedQueryApiResponseSchema,
  type AttributeGroupApiResponse,
} from '../schemas/attribute-group'

const logger = new Logger('AttributeGroups')

/** How long a read is kept: a Merchant Center change shows within this time. */
const GROUPS_TTL_MS = 5 * 60_000
/** The next try after a failed read, so a missing scope does not cost a request per page. */
const RETRY_MS = 60_000

type Read = { groups: Promise<AttributeGroupApiResponse[]>; expires: number }
const reads = new WeakMap<Client, Read>()

async function readShownGroups(
  client: Client
): Promise<AttributeGroupApiResponse[]> {
  // A project has at most 100 groups
  const { body } = await client
    .attributeGroups()
    .get({ queryArgs: { limit: 500 } })
    .execute()
  const { results } = AttributeGroupPagedQueryApiResponseSchema.parse(body)
  return PRODUCT_ATTRIBUTE_GROUPS.flatMap((key) => {
    const group = results.find((g) => g.key === key)
    if (!group) {
      logger.warn(
        `The commercetools project has no attribute group "${key}" (PRODUCT_ATTRIBUTE_GROUPS): the product page leaves it out.`
      )
    }
    return group ?? []
  })
}

/** The PRODUCT_ATTRIBUTE_GROUPS in their order; a failed read is logged and gives the last good answer, else none. */
export async function fetchAttributeGroups(
  client: Client
): Promise<AttributeGroupApiResponse[]> {
  if (PRODUCT_ATTRIBUTE_GROUPS.length === 0) {
    return []
  }
  const last = reads.get(client)
  if (last && last.expires > Date.now()) {
    return last.groups
  }
  const read: Read = {
    expires: Date.now() + GROUPS_TTL_MS,
    groups: readShownGroups(client).catch((err: unknown) => {
      logger.warn({ err }, 'Failed to read commercetools attribute groups.')
      read.expires = Date.now() + RETRY_MS
      return last?.groups ?? []
    }),
  }
  reads.set(client, read)
  return read.groups
}
