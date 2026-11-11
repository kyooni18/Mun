import { invoke, isTauri } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'

/** An opaque, session-only authorization issued by a native picker. Never a path. */
export interface LocationGrant { readonly id: string; readonly name: string; readonly kind: 'file' | 'directory' }
export interface DirectoryEntry { readonly name: string; readonly kind: 'file' | 'directory' }
export interface WindowInfo { readonly label: string; readonly title: string; readonly scaleFactor: number }
export type DesktopErrorCode = 'NOT_DESKTOP' | 'PERMISSION_DENIED' | 'INVALID_ARGUMENT' | 'INVALID_GRANT' | 'IO' | 'TOO_LARGE' | 'CONFLICT' | 'NATIVE_ERROR'
export class DesktopError extends Error {
  constructor(readonly code: DesktopErrorCode, message: string) { super(message); this.name = 'DesktopError' }
}
export function isDesktop(): boolean { return isTauri() }

async function nativeCall<T>(operation: () => Promise<T>): Promise<T> {
  if (!isDesktop()) throw new DesktopError('NOT_DESKTOP', 'Open this application with mun dev or mun run to use native services.')
  try { return await operation() }
  catch (error) {
    if (error && typeof error === 'object' && 'code' in error && 'message' in error) {
      throw new DesktopError(error.code as DesktopErrorCode, String(error.message))
    }
    const message = String(error)
    throw new DesktopError(/not allowed|denied|permission/i.test(message) ? 'PERMISSION_DENIED' : 'NATIVE_ERROR', message)
  }
}
function request<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  return nativeCall(() => invoke<T>(`plugin:mun-desktop|${command}`, args))
}
/** Picker cancellation resolves to null. Closing the native picker cancels the request. */
export function openFolder(): Promise<LocationGrant | null> { return request('open_folder') }
export function openFile(): Promise<LocationGrant | null> { return request('open_file') }
/** Lists one level; paths are relative to a directory grant. Symlinks are omitted. */
export function listDirectory(grant: LocationGrant, path = ''): Promise<DirectoryEntry[]> { return request('list_directory', { grant: grant.id, path }) }
/** File grants use an empty path; directory grants require a relative path. UTF-8, at most 8 MiB. */
export function readText(grant: LocationGrant, path = ''): Promise<string> { return request('read_text', { grant: grant.id, path }) }
/** Existing files only. expectedText protects against overwriting an external edit. */
export function writeText(grant: LocationGrant, path: string, text: string, expectedText: string): Promise<void> {
  return request('write_text', { grant: grant.id, path, text, expectedText })
}
export function revokeLocation(grant: LocationGrant): Promise<void> { return request('revoke_location', { grant: grant.id }) }
export function windowInfo(): Promise<WindowInfo> { return request('window_info') }
/** Listeners are explicit resources: call the returned unlisten function on disposal. */
export async function onCloseRequested(handler: () => boolean | Promise<boolean>): Promise<() => void> {
  return nativeCall(() => getCurrentWindow().onCloseRequested(async event => {
    try { if (!(await handler())) event.preventDefault() }
    catch (error) { event.preventDefault(); console.error('Mün close handler failed; window kept open.', error) }
  }))
}
export async function closeWindow(): Promise<void> {
  await nativeCall(() => getCurrentWindow().close())
}
