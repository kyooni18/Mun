import { dialogModifiers } from "../deferred-modifiers.js"
import { withContextMenu } from "../graph/context-menu.js"
import { withAlert, withConfirmationDialog, withSheet } from "../graph/presentation-dialogs.js"

/** `.sheet`, `.alert`, `.confirmationDialog` and `.contextMenu`. */
export const runtime = { withAlert, withConfirmationDialog, withContextMenu, withSheet }
dialogModifiers.install(runtime)
