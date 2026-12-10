# Pill

A rounded label.

- Source: `components/atoms/pill/pill.tsx:14`
- Folder: `atoms/pill`
- Import: `import { Pill } from '@/components/atoms/pill'`
- Stories: Time; Experience (not drawn: failed on ios (timeout: never settled))

## Props

- `label`: `string`. What the pill says.
- `variant?`: `"time" | "XP"`, default `"time"`
- `size?`: `number`, default `12`
- `tone?`: `"warm" | "cool"`, default `"warm"`
- `className?`: `string`
- `onPress`: `(label: string) => void`
