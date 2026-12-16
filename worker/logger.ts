type Level = "info" | "warn" | "error";

/** Structured JSON logging (searchable in Workers Logs). Never log secrets or personal data. */
export function log(level: Level, message: string, fields: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ level, message, ...fields });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}
