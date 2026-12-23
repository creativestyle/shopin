/** My Data's sections: the route segment below /account/my-data, the label and the path of each. */
export const MY_DATA_SECTIONS = [
  { segment: null, labelKey: 'personalDataLabel', href: '/account/my-data' },
  {
    segment: 'addresses',
    labelKey: 'addressesLabel',
    href: '/account/my-data/addresses',
  },
  {
    segment: 'change-password',
    labelKey: 'changePasswordLabel',
    href: '/account/my-data/change-password',
  },
] as const

export type MyDataSection = (typeof MY_DATA_SECTIONS)[number]

export type MyDataSectionKey = MyDataSection['labelKey']
