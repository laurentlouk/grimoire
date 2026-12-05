import { Text as RNText } from 'react-native'

export const TextTypography = {
  title: 'text-xl font-bold',
  body: 'text-base',
}

export const Text = ({ variant }: { variant: keyof typeof TextTypography }) => <RNText className={TextTypography[variant]} />
