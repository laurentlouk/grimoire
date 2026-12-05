/**
 * Storybook's story ids, spelled the way `@storybook/csf` does: the title and
 * the export name are each sanitized and joined with `--`.
 */

const sanitize = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[ ’–—―′¿'`~!@#$%^&*()_|+\-=?;:'",.<>{}[\]\\/]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '')

/** `TranslatedDefaults` → `Translated Defaults`, `Step2Done` → `Step 2 Done`. */
export const storyNameFromExport = (exportName: string): string =>
  exportName
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([A-Za-z])(\d)/g, '$1 $2')
    .replace(/(\d)([A-Za-z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()

export const storyId = (title: string, exportName: string): string => `${sanitize(title)}--${sanitize(storyNameFromExport(exportName))}`
