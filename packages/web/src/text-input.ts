/**
 * Text input semantics for TextField, SecureField and TextEditor: the SwiftUI
 * text-input modifiers mapped to HTML attributes. One table per modifier; the
 * docs (docs/FORMS.md#text-input-semantics) mirror these tables.
 *
 * `.textContentType` says what the value is, so it decides `autocomplete` and,
 * where that is unambiguous, the input `type`. `.keyboardType` only says which
 * keyboard to show, so it decides `inputmode` and nothing else.
 */

interface ContentType { readonly autocomplete: string; readonly type?: string; readonly inputmode?: string }

const contentTypes: Readonly<Record<string, ContentType>> = {
  name: { autocomplete: "name" },
  namePrefix: { autocomplete: "honorific-prefix" },
  givenName: { autocomplete: "given-name" },
  middleName: { autocomplete: "additional-name" },
  familyName: { autocomplete: "family-name" },
  nameSuffix: { autocomplete: "honorific-suffix" },
  nickname: { autocomplete: "nickname" },
  jobTitle: { autocomplete: "organization-title" },
  organizationName: { autocomplete: "organization" },
  location: { autocomplete: "street-address" },
  fullStreetAddress: { autocomplete: "street-address" },
  streetAddressLine1: { autocomplete: "address-line1" },
  streetAddressLine2: { autocomplete: "address-line2" },
  addressCity: { autocomplete: "address-level2" },
  addressState: { autocomplete: "address-level1" },
  addressCityAndState: { autocomplete: "address-level2" },
  sublocality: { autocomplete: "address-level3" },
  countryName: { autocomplete: "country-name" },
  postalCode: { autocomplete: "postal-code" },
  telephoneNumber: { autocomplete: "tel", type: "tel" },
  emailAddress: { autocomplete: "email", type: "email" },
  URL: { autocomplete: "url", type: "url" },
  creditCardNumber: { autocomplete: "cc-number", inputmode: "numeric" },
  creditCardName: { autocomplete: "cc-name" },
  creditCardExpiration: { autocomplete: "cc-exp" },
  creditCardSecurityCode: { autocomplete: "cc-csc", inputmode: "numeric" },
  username: { autocomplete: "username" },
  password: { autocomplete: "current-password" },
  newPassword: { autocomplete: "new-password" },
  oneTimeCode: { autocomplete: "one-time-code", inputmode: "numeric" },
  birthdate: { autocomplete: "bday" },
}

const keyboardTypes: Readonly<Record<string, string | undefined>> = {
  default: undefined,
  asciiCapable: "text",
  numbersAndPunctuation: "text",
  URL: "url",
  numberPad: "numeric",
  asciiCapableNumberPad: "numeric",
  phonePad: "tel",
  namePhonePad: "text",
  emailAddress: "email",
  decimalPad: "decimal",
  twitter: "text",
  webSearch: "search",
}

const autocapitalization: Readonly<Record<string, string>> = {
  never: "none",
  words: "words",
  sentences: "sentences",
  characters: "characters",
}

const submitLabels: Readonly<Record<string, string>> = {
  done: "done",
  go: "go",
  send: "send",
  join: "go",
  route: "go",
  search: "search",
  return: "enter",
  next: "next",
  continue: "next",
}

const warned = new Set<string>()
function unknownValue(modifier: string, value: unknown, table: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const key = `${modifier}:${String(value)}`
  if (!warned.has(key) && typeof console !== "undefined") {
    warned.add(key)
    console.warn(`[Mün] .${modifier}(.${String(value)}) has no web mapping and is ignored. Known values: ${Object.keys(table).map(name => `.${name}`).join(", ")}.`)
  }
  return {}
}

/** Text-input modifier → attributes, or undefined when `name` is not one of them. */
export function textInputProps(name: string, args: readonly unknown[]): Record<string, unknown> | undefined {
  const [value] = args
  switch (name) {
    case "textContentType": {
      if (value == null) return { autocomplete: null }
      const spec = contentTypes[String(value)]
      if (!spec) return unknownValue(name, value, contentTypes)
      return {
        autocomplete: spec.autocomplete,
        ...(spec.type ? { [textTypeProp]: spec.type } : {}),
        ...(spec.inputmode ? { inputmode: spec.inputmode } : {}),
      }
    }
    case "keyboardType": {
      if (value == null || !(String(value) in keyboardTypes)) return value == null ? {} : unknownValue(name, value, keyboardTypes)
      return { inputmode: keyboardTypes[String(value)] ?? null }
    }
    case "autocorrectionDisabled":
      return value === false ? { autocorrect: "on", spellcheck: "true" } : { autocorrect: "off", spellcheck: "false" }
    case "textInputAutocapitalization": {
      if (value == null) return { autocapitalize: null }
      const mapped = autocapitalization[String(value)]
      return mapped ? { autocapitalize: mapped } : unknownValue(name, value, autocapitalization)
    }
    case "submitLabel": {
      const mapped = submitLabels[String(value)]
      return mapped ? { enterkeyhint: mapped } : unknownValue(name, value, submitLabels)
    }
    case "fieldName": return { name: value == null ? null : String(value) }
    default: return undefined
  }
}

/**
 * The type a content type asks for travels under this key and is renamed to
 * `type` only for a text-like `<input>`: a SecureField stays a password field
 * and a TextEditor (a textarea, whose `type` is read-only) is never touched.
 */
export const textTypeProp = "data-mun-input-type"
const retypable = new Set(["text", "email", "url", "tel", "search"])

/** Rename the requested type to `type` when `localName`/`currentType` allow it. */
export function resolveTextType(props: Record<string, unknown>, localName: string, currentType: string | null | undefined): Record<string, unknown> {
  if (!Object.prototype.hasOwnProperty.call(props, textTypeProp)) return props
  const { [textTypeProp]: requested, ...rest } = props
  if (localName.toLowerCase() !== "input" || !retypable.has(String(currentType ?? "text").toLowerCase())) return rest
  return { ...rest, type: requested }
}
