/**
 * Operating-system services a Mün program may call from an action closure:
 * `FileManager.readText(path)`, `FileManager.writeText(path, text)`,
 * `Workspace.open(url)`. The names and argument order are one contract shared
 * by every target. The native desktop host backs them with the real file
 * system; this module is the web implementation, a sandboxed per-origin file
 * store, which an embedding host (Electron, Tauri, a test) may replace with
 * `setMunHostServices`.
 */

export interface MunFileEntry {
  readonly name: string
  readonly path: string
  readonly isDirectory: boolean
  readonly size: number
  readonly hidden: boolean
}

export interface MunHostServices {
  readonly files: {
    homeDirectory(): string
    list(path: string): readonly MunFileEntry[]
    exists(path: string): boolean
    readText(path: string): string
    writeText(path: string, text: string): void
    createDirectory(path: string): void
    remove(path: string): void
    parent(path: string): string
    join(base: string, component: string): string
  }
  readonly workspace: {
    open(target: string): void
    reveal(path: string): void
  }
}

const WEB_HOME = "/home/mun"
const STORAGE_KEY = "mun.host.files"

interface WebStore {
  files: Record<string, string>
  directories: string[]
}

function loadStore(): WebStore {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<WebStore>
      return { files: parsed.files ?? {}, directories: parsed.directories ?? [] }
    }
  } catch {
    // Private windows and blocked storage fall back to memory.
  }
  return { files: {}, directories: [] }
}

let memoryStore: WebStore | undefined

function store(): WebStore {
  return memoryStore ??= loadStore()
}

function persist(): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(store()))
  } catch {
    // Memory-only when storage is unavailable.
  }
}

function normalize(path: string): string {
  let value = path.trim()
  if (value === "" ) throw new Error("path is empty")
  if (value === "~") value = WEB_HOME
  else if (value.startsWith("~/")) value = `${WEB_HOME}/${value.slice(2)}`
  else if (!value.startsWith("/")) value = `${WEB_HOME}/${value}`
  const parts: string[] = []
  for (const part of value.split("/")) {
    if (part === "" || part === ".") continue
    if (part === "..") parts.pop()
    else parts.push(part)
  }
  return `/${parts.join("/")}`
}

function parentOf(path: string): string {
  const index = path.lastIndexOf("/")
  return index <= 0 ? "/" : path.slice(0, index)
}

function isDirectory(path: string): boolean {
  if (path === "/" || path === WEB_HOME) return true
  const data = store()
  const prefix = `${path}/`
  return data.directories.includes(path) || Object.keys(data.files).some(file => file.startsWith(prefix))
}

const webFiles: MunHostServices["files"] = {
  homeDirectory: () => WEB_HOME,
  list(path) {
    const directory = normalize(path)
    if (!isDirectory(directory)) throw new Error(`cannot list ${directory}: not a directory`)
    const data = store()
    const prefix = directory === "/" ? "/" : `${directory}/`
    const names = new Map<string, MunFileEntry>()
    const add = (full: string, size: number | undefined) => {
      if (!full.startsWith(prefix) || full === directory) return
      const name = full.slice(prefix.length).split("/")[0]
      if (!name || names.has(name)) return
      const childPath = `${prefix}${name}`
      const dir = size === undefined || full !== childPath
      names.set(name, { name, path: childPath, isDirectory: dir, size: dir ? 0 : size ?? 0, hidden: name.startsWith(".") })
    }
    if (directory === "/" || WEB_HOME.startsWith(prefix)) add(WEB_HOME, undefined)
    for (const dir of data.directories) add(dir, undefined)
    for (const [file, text] of Object.entries(data.files)) add(file, new TextEncoder().encode(text).length)
    return [...names.values()].sort((a, b) =>
      a.isDirectory === b.isDirectory ? a.name.localeCompare(b.name) : a.isDirectory ? -1 : 1)
  },
  exists(path) {
    const full = normalize(path)
    return full in store().files || isDirectory(full)
  },
  readText(path) {
    const full = normalize(path)
    const text = store().files[full]
    if (text === undefined) throw new Error(`cannot read ${full}: no such file`)
    return text
  },
  writeText(path, text) {
    const full = normalize(path)
    if (isDirectory(full)) throw new Error(`cannot write ${full}: is a directory`)
    store().files[full] = String(text ?? "")
    persist()
  },
  createDirectory(path) {
    const full = normalize(path)
    if (full in store().files) throw new Error(`cannot create ${full}: a file exists there`)
    if (!store().directories.includes(full)) store().directories.push(full)
    persist()
  },
  remove(path) {
    const full = normalize(path)
    const data = store()
    if (full in data.files) {
      delete data.files[full]
    } else if (isDirectory(full)) {
      if (Object.keys(data.files).some(file => file.startsWith(`${full}/`))) {
        throw new Error(`cannot remove ${full}: directory not empty`)
      }
      data.directories = data.directories.filter(dir => dir !== full && !dir.startsWith(`${full}/`))
    } else {
      throw new Error(`cannot remove ${full}: no such file or directory`)
    }
    persist()
  },
  parent: path => parentOf(normalize(path)),
  join: (base, component) => normalize(`${normalize(base)}/${component}`),
}

const webWorkspace: MunHostServices["workspace"] = {
  open(target) {
    const opener = (globalThis as { open?: (url: string, target: string, features: string) => unknown }).open
    if (typeof opener === "function") opener(target, "_blank", "noopener")
  },
  reveal() {
    // A browser has no file browser to reveal into; this is deliberately a no-op.
  },
}

let active: MunHostServices = { files: webFiles, workspace: webWorkspace }

/** Replace the host services (an Electron/Tauri bridge, or a test double). */
export function setMunHostServices(services: MunHostServices): void {
  active = services
}

export function munHostServices(): MunHostServices {
  return active
}

/** File-system service; every method forwards to the active host. */
export class FileManager {
  static homeDirectory(): string { return active.files.homeDirectory() }
  static list(path: string): readonly MunFileEntry[] { return active.files.list(path) }
  static exists(path: string): boolean { return active.files.exists(path) }
  static readText(path: string): string { return active.files.readText(path) }
  static writeText(path: string, text: string): void { active.files.writeText(path, text) }
  static createDirectory(path: string): void { active.files.createDirectory(path) }
  static remove(path: string): void { active.files.remove(path) }
  static parent(path: string): string { return active.files.parent(path) }
  static join(base: string, component: string): string { return active.files.join(base, component) }
}

/** Hands paths and URLs to the operating system (or the browser). */
export class Workspace {
  static open(target: string): void { active.workspace.open(target) }
  static reveal(path: string): void { active.workspace.reveal(path) }
}
