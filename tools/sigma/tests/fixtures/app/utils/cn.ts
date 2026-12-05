export const cn = (...parts: (string | false | undefined)[]): string =>
  parts.filter(Boolean).join(" ");
