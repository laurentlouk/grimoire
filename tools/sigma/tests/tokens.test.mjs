// grimoire · tests for the catalog's source scan: class names, literal style values and colour literals of a file.
//   Run:  node tools/sigma/tests/tokens.test.mjs   (needs npm ci --prefix tools/sigma: the compiler API)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HAS_DEPS, NEEDS_DEPS, sigma } from './support.mjs'

const ts = HAS_DEPS ? await sigma.loadTypeScript({ install: false }) : null

const tokens = (code) => sigma.tokensOf(ts.createSourceFile('x.tsx', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX))

test('tokensOf reads class names from className attributes, cn() calls and template fragments', { skip: NEEDS_DEPS }, () => {
  assert.deepEqual(
    tokens(`
        const base = cn("flex-1 p-4", active && "bg-red-500", variant === "XP" && "font-bold");
        export const A = () => (
          <View className={\`rounded-full \${size} w-[120px]\`} labelClassName="text-sm -mt-2">
            <View className={active ? "opacity-50" : "opacity-100"} />
          </View>
        );
      `),
    {
      classes: ['-mt-2', 'bg-red-500', 'flex-1', 'font-bold', 'opacity-100', 'opacity-50', 'p-4', 'rounded-full', 'text-sm', 'w-[120px]'],
      styles: [],
      colors: [],
    },
  )
})

test('tokensOf reads literal style values from style props and StyleSheet.create, nested objects as paths', { skip: NEEDS_DEPS }, () => {
  assert.deepEqual(
    tokens(`
        const styles = StyleSheet.create({
          box: { padding: 8, margin: -4, backgroundColor: "#FFC5ED", gap: size },
          shadow: { shadowOffset: { width: 0, height: 2 }, ...base },
        });
        export const A = () => (
          <View style={[styles.box, { opacity: 0.5, flex: true }]} contentContainerStyle={{ paddingTop: "10%" }} />
        );
      `),
    {
      classes: [],
      styles: [
        { property: 'backgroundColor', value: '#FFC5ED' },
        { property: 'flex', value: 'true' },
        { property: 'margin', value: '-4' },
        { property: 'opacity', value: '0.5' },
        { property: 'padding', value: '8' },
        { property: 'paddingTop', value: '10%' },
        { property: 'shadowOffset.height', value: '2' },
        { property: 'shadowOffset.width', value: '0' },
      ],
      colors: ['#ffc5ed'],
    },
  )
})

test('tokensOf collects colour literals wherever they are, but not module names', { skip: NEEDS_DEPS }, () => {
  assert.deepEqual(
    tokens(`
        import x from "#not-a-color";
        const stops = ["#FFC5ED", "rgba(0, 0, 0, 0.5)", "#12", "tomato"];
      `),
    { classes: [], styles: [], colors: ['#ffc5ed', 'rgba(0, 0, 0, 0.5)'] },
  )
})
