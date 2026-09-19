const MAX_LENGTHS = {
  name: 100,
  email: 254,
  subject: 200,
  message: 5000,
} as const;

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

export function sanitizeInput(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

export function sanitizeContactFields(body: Record<string, unknown>) {
  const name = sanitizeInput(body.name, MAX_LENGTHS.name);
  const email = sanitizeInput(body.email, MAX_LENGTHS.email);
  const subject = sanitizeInput(body.subject, MAX_LENGTHS.subject);
  const message = sanitizeInput(body.message, MAX_LENGTHS.message);
  return { name, email, subject, message };
}
