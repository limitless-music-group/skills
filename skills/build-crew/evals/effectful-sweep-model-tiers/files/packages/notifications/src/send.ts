/** A message to send. `templateId` is required when `kind` is "template"; `body` otherwise. */
export interface Outgoing {
  kind: string;
  templateId?: string;
  body?: string;
}

/** Picks the text to send. */
export function textOf(message: Outgoing): string {
  switch (message.kind) {
    case "template":
      return `template:${message.templateId!}`;
    default:
      return message.body as string;
  }
}
