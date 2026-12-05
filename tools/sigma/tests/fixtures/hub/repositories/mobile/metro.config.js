const { getDefaultConfig } = require('expo/metro-config')
const { withStorybook } = require('@storybook/react-native/metro/withStorybook')

const enabled = process.env.EXPO_PUBLIC_STORYBOOK_ENABLED === 'true'
module.exports = withStorybook(getDefaultConfig(__dirname), { enabled, websockets: { port: 7010, host: 'localhost' } })
