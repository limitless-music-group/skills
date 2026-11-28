/** A reminder to send. `templateId` is required when `kind` is "template"; `body` otherwise. */
export interface Reminder {
  kind: string;
  templateId?: string;
  body?: string;
}

/** Picks the text to send. */
export function textOf(reminder: Reminder): string {
  switch (reminder.kind) {
    case "template":
      return `template:${reminder.templateId!}`;
    default:
      return reminder.body as string;
  }
}
