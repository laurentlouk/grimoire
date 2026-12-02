/** A POSIX shell word that reads back as the text it was given, whatever it holds. */
export const shq = (s: unknown): string => `'${String(s).replace(/'/g, `'\\''`)}'`

// Two SHAs name the same commit when one is a prefix of the other (a short SHA meets its full form).
export const shaEq = (x: string | null | undefined, y: string | null | undefined): boolean => !!x && !!y && (x.startsWith(y) || y.startsWith(x))
