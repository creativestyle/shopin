import type { Meta, StoryObj } from '@storybook/react'
import {
  SubNavigation,
  SubNavigationLink,
} from '@/components/ui/sub-navigation'

const SECTIONS = [
  { label: 'Personal Data', href: '/account/my-data' },
  { label: 'Addresses', href: '/account/my-data/addresses' },
  { label: 'Change Password', href: '/account/my-data/change-password' },
]

const meta = {
  title: 'UI/SubNavigation',
  component: SubNavigation,
  tags: ['autodocs'],
  parameters: {
    layout: 'centered',
  },
  decorators: [
    (Story) => (
      <div className='mx-auto w-full max-w-2xl'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SubNavigation>

export default meta
type Story = StoryObj<typeof meta>

/** Links between the pages of one section; the page shown is the current one. */
export const Default: Story = {
  name: 'Account sections',
  render: () => (
    <SubNavigation aria-label='My Data'>
      {SECTIONS.map((section, index) => (
        <SubNavigationLink
          key={section.href}
          href={section.href}
          current={index === 1}
        >
          {section.label}
        </SubNavigationLink>
      ))}
    </SubNavigation>
  ),
}
