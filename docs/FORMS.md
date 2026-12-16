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

Reset puts every control back to the value it had when the form was first
focused or mounted, clears all field messages and the form error, and sends
`input`/`change` events so each control's binding, and so its `@State`,
follows. A reset is ignored while the form is busy.

`.submit` or `.reset` outside a form does nothing beyond the action; in
development the first such click logs a console warning naming the role.

Native: button roles are web-only. The native compiler reports
`Button(_:role:action:) is implemented only by the compatibility Web graph`.

## Limits

- Web only. Native has no form semantics, so SwiftUI's `Form` layout container is still unsupported there. This `Form` is a Mün extension imported from its own subpath.
- Reset restores the values seen when the form was first focused or mounted, not
  values set later by code. A control added after that point resets to its own
  `defaultValue`.
- A field links to the first `input`, `textarea`, `select` or `[contenteditable]` inside it.
- Field names must be unique within a form. They also form the message element ids (`mun-field-error-<name>`), so two forms on one page should not use the same field name.
