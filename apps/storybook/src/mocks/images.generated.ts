import type { ImageSource } from '@core/integration-kit'

// Stories show components, not a configured shop: no integration serves images (absolute URLs load as given).
// Stands in for apps/presentation/lib/images.generated.ts (tsconfig paths and a module replacement in main.ts).
export const imageSources: readonly ImageSource[] = []
