import { readdirSync, existsSync } from 'node:fs'
import path from 'node:path'
import type TS from 'typescript'
import { ts } from '../ts-api.ts'

/** Skipped at any depth. */
const SKIPPED_ANYWHERE = new Set(['node_modules', '.git', '.expo', '.worktrees'])

export const isTestFile = (file: string): boolean => /\.test\.tsx?$/.test(file) || /(^|\/)__[a-z-]+__\//.test(file) || /(^|\/)e2e\//.test(file)

export const isStoryFile = (file: string): boolean => /\.stories\.tsx?$/.test(file)

/** Every source file under `dir`; `skipAtRoot` names the directories the app root's scan leaves out. */
const walk = (root: string, dir: string, found: string[], skipAtRoot: ReadonlySet<string>): void => {
  for (const entry of readdirSync(path.join(root, dir), {
    withFileTypes: true,
  })) {
    if (entry.isDirectory()) {
      const skipped = SKIPPED_ANYWHERE.has(entry.name) || (dir === '.' && skipAtRoot.has(entry.name))
      if (!skipped) walk(root, path.join(dir, entry.name), found, skipAtRoot)
    } else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      found.push(path.join(dir, entry.name))
    }
  }
}

export type Project = {
  root: string
  /** Repo-relative, `/`-separated paths of every source file scanned. */
  files: string[]
  program: TS.Program
  checker: TS.TypeChecker
  /** The source file at a repo-relative path. */
  source(file: string): TS.SourceFile
  /** Repo-relative path of a source file. */
  relative(source: TS.SourceFile): string
  /** The file a module path written in `from` (an absolute file name) resolves to, as the program resolves it; null when none. */
  resolveModule(name: string, from: string): string | null
}

/** The project's tsconfig, or a bundler setup with `importAlias` mapped to the root when it has none. */
const compilerOptions = (root: string, importAlias: string | null): TS.CompilerOptions => {
  const configPath = path.join(root, 'tsconfig.json')
  const base: TS.CompilerOptions = existsSync(configPath)
    ? ts.parseJsonConfigFileContent(ts.readConfigFile(configPath, ts.sys.readFile).config as object, ts.sys, root).options
    : {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        jsx: ts.JsxEmit.ReactJSX,
        strict: true,
        esModuleInterop: true,
        ...(importAlias === null ? {} : { paths: { [`${importAlias}*`]: ['./*'] }, pathsBasePath: root }),
      }
  return {
    ...base,
    noEmit: true,
    incremental: false,
    composite: false,
    skipLibCheck: true,
    types: [],
  }
}

/**
 * A compiler program over every `.ts`/`.tsx` file under `root` (tests included, so stories and
 * screens resolve), the root's directories named in `skipAtRoot` left out. Without a tsconfig,
 * `importAlias` (`@/`) maps to the root. `storiesOnly`: only the stories files, their imports not
 * followed (what each declares is read from its own text, in a fraction of the time).
 */
export const openProject = (
  root: string,
  { skipAtRoot = [], importAlias = null, storiesOnly = false }: { skipAtRoot?: readonly string[]; importAlias?: string | null; storiesOnly?: boolean } = {},
): Project => {
  const found: string[] = []
  walk(root, '.', found, new Set(skipAtRoot))
  const files = found
    .map((file) => file.split(path.sep).join('/').replace(/^\.\//, ''))
    .filter((file) => !storiesOnly || isStoryFile(file))
    .sort()
  const declarations = storiesOnly
    ? []
    : readdirSync(root)
        .filter((name) => name.endsWith('.d.ts'))
        .map((name) => path.join(root, name))
  const options = { ...compilerOptions(root, importAlias), ...(storiesOnly ? { noResolve: true, noLib: true } : {}) }
  const host = ts.createCompilerHost(options)
  const program = ts.createProgram({
    rootNames: [...files.map((file) => path.join(root, file)), ...declarations],
    options,
    host,
  })
  const checker = program.getTypeChecker()
  const cache = ts.createModuleResolutionCache(root, (name) => host.getCanonicalFileName(name), options)
  return {
    root,
    files,
    program,
    checker,
    source: (file) => {
      const source = program.getSourceFile(path.join(root, file))
      if (!source) throw new Error(`${file} is not in the program`)
      return source
    },
    relative: (source) => path.relative(root, source.fileName).split(path.sep).join('/'),
    resolveModule: (name, from) => ts.resolveModuleName(name, from, options, host, cache).resolvedModule?.resolvedFileName ?? null,
  }
}
