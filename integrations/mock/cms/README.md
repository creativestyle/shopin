# @integrations/mock-cms

Mock CMS content for the SHOPin storefront accelerator: the sample home and content pages, header and footer
(`src/services/content`). No account needed.

Product media (`src/services/content/mock-product-media.ts`) links a video and an image to the mock commerce's
`e2e-product-with-media` (Recycled Metal Table) by its product id, and a PDF between them that the gallery cannot show
and leaves out. The product page shows them after the product's own images and 360° view, in that order. The files
are the storefront's own (`apps/presentation/public`).
