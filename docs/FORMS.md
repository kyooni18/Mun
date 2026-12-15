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
      Element("button", { type: "submit" }) { Text("Add task") }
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

## Limits

- Web only. Native has no form semantics, so SwiftUI's `Form` layout container is still unsupported there. This `Form` is a Mün extension imported from its own subpath.
- A field links to the first `input`, `textarea`, `select` or `[contenteditable]` inside it.
- Field names must be unique within a form. They also form the message element ids (`mun-field-error-<name>`), so two forms on one page should not use the same field name.
