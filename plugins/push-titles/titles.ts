const ICONS: Record<string, string> = {
  "pending-interaction": "❓",
  "thread-error": "❌",
  "turn-finished": "✅",
};

interface PushMessage {
  title?: string;
  data?: { kind?: string; projectId?: string };
}

/** Тихие пуши (без заголовка) и пуши неизвестного вида возвращаются без изменений. */
export function decorate<T extends PushMessage>(
  message: T,
  projectNames: ReadonlyMap<string, string>,
): T {
  const icon = ICONS[message.data?.kind ?? ""];
  if (!icon || !message.title) return message;
  const project = projectNames.get(message.data?.projectId ?? "");
  return {
    ...message,
    title: `${icon} ${project ? `${project} · ` : ""}${message.title}`,
  };
}
