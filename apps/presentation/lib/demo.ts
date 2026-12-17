import type { ComponentType } from 'react'

/** An installed integration as the demo switcher shows it: its declared name and description. */
export interface DemoIntegration {
  id: string
  name: string
  description: string
  requires?: Record<string, string>
}

export interface DemoSelectorLabels {
  title: string
  intro: string
  select: string
  selected: string
  currentSelection: string
  alsoSwitches: string
  notAvailable: string
  requires: string
  notConfigured: string
  categories: Record<string, string>
}

/**
 * The demo, as setup writes it to demo.generated.ts with the demo on (`npm run use demo`); `null` otherwise, and
 * then no demo package is in the app. Self-contained types: a shop build must not need the demo packages.
 */
export interface DemoBuild {
  components: {
    DisclaimerModal: ComponentType
    TrackingTags: ComponentType<{
      ready: boolean
      analytics: boolean
      marketing: boolean
    }>
    Selector: ComponentType<{
      build: DemoBuild
      current: string
      /** Per category, the integrations the BFF left out of this demo (their variables unset) */
      leftOut?: Partial<Record<string, string[]>>
      labels: DemoSelectorLabels
    }>
  }
  integrations: Record<string, DemoIntegration[]>
  /** The config's defaults, encoded */
  defaultSelection: string
  /** Every selection that can work, encoded */
  selections: string[]
}
