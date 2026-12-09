// Typed HTTP boundary: reject anything that is not a task record.
export function decodeTask(raw) {
  if (typeof raw?.id !== "number" || typeof raw?.title !== "string" || typeof raw?.done !== "boolean") {
    throw new TypeError("Invalid task")
  }
  return { id: raw.id, title: raw.title, done: raw.done }
}

export function decodeTasks(raw) {
  if (!Array.isArray(raw)) throw new TypeError("Invalid task list")
  return raw.map(decodeTask)
}
