'use client'

import { FC, ReactNode } from 'react'
import { useSelectedLayoutSegment } from 'next/navigation'
import { MY_DATA_SECTIONS, MyDataSectionKey } from './my-data-sections'

interface MyDataSectionSlotProps {
  /** What to show on each section, rendered by the layout. */
  bySection: Record<MyDataSectionKey, ReactNode>
}

/** Shows what the My Data layout rendered for the section the route opens, which the layout itself cannot tell. */
export const MyDataSectionSlot: FC<MyDataSectionSlotProps> = ({
  bySection,
}) => {
  const segment = useSelectedLayoutSegment()
  const section =
    MY_DATA_SECTIONS.find((candidate) => candidate.segment === segment) ??
    MY_DATA_SECTIONS[0]

  return bySection[section.labelKey]
}
