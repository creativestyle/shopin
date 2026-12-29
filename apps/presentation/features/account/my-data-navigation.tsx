'use client'

import { FC } from 'react'
import { useTranslations } from 'next-intl'
import { useSelectedLayoutSegment } from 'next/navigation'
import {
  SubNavigation,
  SubNavigationLink,
} from '@/components/ui/sub-navigation'
import { MY_DATA_SECTIONS } from './my-data-sections'

interface MyDataNavigationProps {
  /** Id of the heading that names the navigation. */
  labelledBy: string
}

export const MyDataNavigation: FC<MyDataNavigationProps> = ({ labelledBy }) => {
  const t = useTranslations('account.myAccount')
  // The route marks the current section, so the mark changes with the content
  const currentSegment = useSelectedLayoutSegment()

  return (
    <SubNavigation aria-labelledby={labelledBy}>
      {MY_DATA_SECTIONS.map(({ segment, labelKey, href }) => (
        <SubNavigationLink
          key={labelKey}
          href={href}
          current={segment === currentSegment}
        >
          {t(labelKey)}
        </SubNavigationLink>
      ))}
    </SubNavigation>
  )
}
