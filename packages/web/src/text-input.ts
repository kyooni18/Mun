/**
 * The type a content type asks for (`textInputProps` in @mun-ui/core) travels under this key and is renamed to
 * `type` only for a text-like `<input>`: a SecureField stays a password field
 * and a TextEditor (a textarea, whose `type` is read-only) is never touched.
 */
const textTypeProp = "data-mun-input-type"
const retypable = new Set(["text", "email", "url", "tel", "search"])

/** Rename the requested type to `type` when `localName`/`currentType` allow it. */
export function resolveTextType(props: Record<string, unknown>, localName: string, currentType: string | null | undefined): Record<string, unknown> {
  if (!Object.prototype.hasOwnProperty.call(props, textTypeProp)) return props
  const { [textTypeProp]: requested, ...rest } = props
  if (localName.toLowerCase() !== "input" || !retypable.has(String(currentType ?? "text").toLowerCase())) return rest
  return { ...rest, type: requested }
}
