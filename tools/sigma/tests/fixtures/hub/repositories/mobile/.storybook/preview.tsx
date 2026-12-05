import type { Preview } from '@storybook/react'

let sigma = null
try { sigma = require("@grimoire/sigma-runtime"); } catch {}

const preview: Preview = {
  decorators: [...(sigma ? [sigma.decorator] : [])],
}

export default preview
