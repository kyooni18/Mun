# Forms

`@mun-ui/core/form` provides `Form` and `Field`. Use them on the web when a form has rules and a server that can reject input.

```swift
import { Form, Field } from "@mun-ui/core/form"

struct NewTask: View {
  @State var title = ""

  func save() async {
    let response = await fetch("/api/tasks", { method: "POST", body: title })
    if (response.status === 422) { return { title: "That title is taken." } }
  }

  var body: some View {
    Form(save) {
      Field("title", () => title.trim().length === 0 ? "Enter a title." : null) {
        TextField("New task", text: $title)
      }
      Button("Start over", role: .reset) { }
      Button("Add task", role: .submit) { }
    }
  }
}
```

## What happens on submit

1. Every `Field` rule runs. A rule returns a message string, or `null` when the value is fine.
2. If any rule returns a message, the action does not run. Each message is shown under its field and linked to the field's control:
   - `aria-invalid="true"` is set on the control;
   - `aria-describedby` points the control at the message;
   - `setCustomValidity` is called, so `:invalid` styles and `validationMessage` agree.

   The first invalid control gets focus.
3. Once a submit has failed, fields are checked again on every input. A message goes away as soon as the value is fixed.
4. While an async action runs, the form has `aria-busy="true"` and further submits are ignored.
5. The action can return field errors, for example `{ title: "That title is taken." }` for a 422 response. They are shown exactly like rule errors.
6. If the action throws, the error's message is shown in a `role="alert"` paragraph under the form.

Only one place shows each field's message. That place is the same for client rules and for the server.

## Buttons in a form

A Button submits only when you say so:

| Button | HTML | In a `Form` |
| --- | --- | --- |
| `Button("Add") { ... }` | `type="button"` | runs its action; never submits |
| `Button("Add", role: .submit) { ... }` | `type="submit"` | runs its action, then the form submits once |
| `Button("Clear", role: .reset) { ... }` | `type="reset"` | runs its action, then the form resets |
| `Button("Delete", role: .destructive) { ... }` | `type="button"` | red tint (`--mun-destructive-tint`, default `#d70015`); author CSS wins |
| `Button("Cancel", role: .cancel) { ... }` | `type="button"` | no visual change; marks intent |

`Button(role:action:label:)` takes the same roles with a custom label.

Why submit is not the default: HTML makes every `<button>` in a form a submit
button. A form usually also holds icon buttons, toggles, "show password" and
Cancel, and each of those would submit by accident. So a Mün Button is
`type="button"` unless its role is `.submit` or `.reset`.

The action rule: the closure runs on activation (a click, or the click the
browser makes for Enter or Space). After it returns, the browser submits or
resets the form. One activation therefore gives one action call and one run of
the form's submit path. The action runs even when the form's rules then block
the save, so put saving in the `Form` action, not in the Button. Pressing Enter in a text field submits through the
form's submit button the same way; Enter that only commits an IME composition
does not submit.

Reset puts each control back to the value it had when the form was first
focused or mounted, clears all field messages and the form error, and sends
`input`/`change` events so each control's binding, and so its `@State`,
follows. A reset is ignored while the form is busy.

| Control | Reset |
| --- | --- |
| `TextField`, `SecureField`, `TextEditor`, `Slider`, `Toggle` (any `.toggleStyle`), `Picker` (menu) | restored (`input`/`change`) |
| `Picker` with `.segmented`/`.radioGroup`/`.inline`, `RadioGroup` | restored; only the radio that becomes checked gets `change`, as in the browser |
| `Switch` (`<button role="switch">`) | restored by clicking it, so its own handler updates the binding |
| `ContentEditable` | text restored, then `input` |
| `Stepper` | **not reset**: it has no element that holds its value (see Limits) |

`.submit` or `.reset` outside a form does nothing beyond the action; in
development the first such click logs a console warning naming the role.

Native: button roles are web-only. The native compiler reports
`Button(_:role:action:) is implemented only by the compatibility Web graph`.

## Text input semantics

`TextField`, `SecureField` and `TextEditor` take SwiftUI's text-input modifiers.
On the web each one sets HTML attributes on the same `<input>` or `<textarea>`,
in server HTML and in the browser alike. A modifier whose value depends on state
updates the attribute in place: the node, focus, caret and any IME composition
are kept.

```swift
Field("email", () => email.includes("@") ? null : "Enter an email address.") {
  TextField("Email", text: $email)
    .textContentType(.emailAddress)        // type="email" autocomplete="email"
    .textInputAutocapitalization(.never)   // autocapitalize="none"
    .autocorrectionDisabled()              // autocorrect="off" spellcheck="false"
    .submitLabel(.go)                      // enterkeyhint="go"
}
SecureField("New password", text: $password)  // type="password"
  .textContentType(.newPassword)              // autocomplete="new-password"
  .fieldName("password")                      // name="password"
TextField("Sign-in code", text: $code)
  .textContentType(.oneTimeCode)              // autocomplete="one-time-code" inputmode="numeric"
```

`.textContentType` says what the value *is*, so it decides `autocomplete` and,
only where that is unambiguous, the input `type`. `.keyboardType` says which
keyboard to show, so it decides `inputmode` and nothing else: a
`.keyboardType(.emailAddress)` field stays `type="text"` and is not validated
by the browser as an email.

| `.textContentType(…)` | `autocomplete` | also sets |
| --- | --- | --- |
| `.emailAddress` | `email` | `type="email"` |
| `.URL` | `url` | `type="url"` |
| `.telephoneNumber` | `tel` | `type="tel"` |
| `.oneTimeCode` | `one-time-code` | `inputmode="numeric"` |
| `.creditCardNumber`, `.creditCardSecurityCode` | `cc-number`, `cc-csc` | `inputmode="numeric"` |
| `.creditCardName`, `.creditCardExpiration` | `cc-name`, `cc-exp` | |
| `.username` / `.password` / `.newPassword` | `username` / `current-password` / `new-password` | |
| `.name`, `.namePrefix`, `.givenName`, `.middleName`, `.familyName`, `.nameSuffix`, `.nickname` | `name`, `honorific-prefix`, `given-name`, `additional-name`, `family-name`, `honorific-suffix`, `nickname` | |
| `.jobTitle`, `.organizationName` | `organization-title`, `organization` | |
| `.fullStreetAddress` / `.location`, `.streetAddressLine1`, `.streetAddressLine2` | `street-address`, `address-line1`, `address-line2` | |
| `.addressCity` / `.addressCityAndState`, `.addressState`, `.sublocality` | `address-level2`, `address-level1`, `address-level3` | |
| `.countryName`, `.postalCode`, `.birthdate` | `country-name`, `postal-code`, `bday` | |

The type only changes on a text-like `<input>` (`text`, `email`, `url`, `tel`,
`search`). A `SecureField` stays `type="password"` and a `TextEditor` (a
`<textarea>`) never gets a type; both still get `autocomplete`.

| `.keyboardType(…)` (iOS name) | `inputmode` |
| --- | --- |
| `.default` | removed |
| `.numberPad`, `.asciiCapableNumberPad` | `numeric` |
| `.decimalPad` | `decimal` |
| `.phonePad` | `tel` |
| `.emailAddress` | `email` |
| `.URL` | `url` |
| `.webSearch` | `search` |
| `.asciiCapable`, `.numbersAndPunctuation`, `.namePhonePad`, `.twitter` | `text` |

| Modifier | Attributes |
| --- | --- |
| `.autocorrectionDisabled()` / `(true)` | `autocorrect="off" spellcheck="false"` |
| `.autocorrectionDisabled(false)` | `autocorrect="on" spellcheck="true"` |
| `.textInputAutocapitalization(.never / .words / .sentences / .characters)` | `autocapitalize="none" / "words" / "sentences" / "characters"` |
| `.submitLabel(.done / .go / .send / .search / .next)` | `enterkeyhint` with the same word |
| `.submitLabel(.join / .route)`, `(.return)`, `(.continue)` | `enterkeyhint="go"`, `"enter"`, `"next"` |
| `.fieldName("…")` (Mün, web only) | `name="…"` |

An unknown value logs one console warning and sets nothing.

**Names.** All but one are SwiftUI's own. `.keyboardType` and
`.textInputAutocapitalization` are iOS-only in SwiftUI (the macOS SDK snapshot
Mün checks against does not have them), so they are registered as Mün
extensions under their iOS names. `.fieldName` is invented, because SwiftUI has
no form field names. It is not `.name` because a `Field` already calls the same
thing its "field name", and `.name` reads like a label. A search field (HTML
`type="search"`) is `.accessibilityAddTraits(.isSearchField)`, which is SwiftUI's
own way to say it (see [accessibility traits](ACCESSIBILITY.md#traits)); add
`.submitLabel(.search)` for the Enter key label.

**IME.** Typing with a Korean, Japanese or Chinese input method updates the
binding at every composition step without breaking the composition. Enter that
commits a composition does not submit the form: Chromium already sends it as a
"Process" key (keyCode 229), and `Form` also cancels a plain Enter keydown that
arrives with `isComposing` set, which some IME and browser pairs send.

**Native.** `.textContentType`, `.autocorrectionDisabled` and `.submitLabel` are
rejected with "implemented only by the compatibility Web graph"; `.keyboardType`,
`.textInputAutocapitalization` and `.fieldName` with "a compatibility-only Mün
modifier". `SecureField` itself compiles on both targets.

## Settings forms

`Form { … }` without a submit action is SwiftUI's container of `Section`s; it renders a plain
`div`, not a `<form>`, so there is no validation or submit. It needs no import in `.mun`.

```swift
Form {
  Section {
    LabeledContent("Server") {
      TextField("Server", text: $server, prompt: Text("https://notes.example.com"))
    }
    Toggle("Check Spelling", isOn: $spelling)
  } header: {
    Text("Editor")
  } footer: {
    Text("Changes apply at once.")
  }
}.formStyle(.grouped)
```

Controls do not show their title inside a Form the way SwiftUI's do: wrap `TextField`,
`SecureField`, `Picker` and `Stepper` in `LabeledContent`. `Toggle` shows its own.
Colours come from `--mun-form-separator`, `--mun-form-row-background`, `--mun-form-secondary`
and `--mun-form-control-fill`; spacing from `--mun-form-padding` and `--mun-form-section-spacing`.

## Limits

- Web only. Native has no form semantics, so SwiftUI's `Form` layout container is still unsupported there. This `Form` is a Mün extension imported from its own subpath.
- Reset restores the values seen when the form was first focused or mounted, not
  values set later by code. A control added after that point resets to its own
  `defaultValue`.
- Reset skips `Stepper`. Its value lives only in its binding (the `<output>` is
  display text, the +/− are plain buttons), so the form has nothing to read or
  replay. Reset it in the reset Button's action (`count = 0`) for now. Fixing it
  needs a reset hook on the control side (porting gap 9).
- Text input modifiers are tested on TextField, SecureField and TextEditor through
  SSR, hydration and Chromium. Mobile keyboards (what `inputmode`,
  `enterkeyhint` and `autocapitalize` actually show) and password-manager
  autofill are not tested; they are up to the browser.
- A field links to the first `input`, `textarea`, `select` or `[contenteditable]` inside it.
- Field names must be unique within a form. They also form the message element ids (`mun-field-error-<name>`), so two forms on one page should not use the same field name.
