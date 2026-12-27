const URL_KEY = process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;

export function upstashEnabled(): boolean {
  return Boolean(URL_KEY && TOKEN);
}

export async function fixedWindowIncrement(
  key: string,
  windowSeconds: number,
): Promise<number | null> {
  if (!upstashEnabled()) return null;

  try {
    const res = await fetch(URL_KEY as string, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${TOKEN as string}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["INCR", key],
        ["EXPIRE", key, windowSeconds, "NX"],
      ]),
      cache: "no-store",
    });

    if (!res.ok) return null;

    const data = (await res.json()) as Array<{ result: string | number | null }>;
    const count = Number(data?.[0]?.result);
    return Number.isFinite(count) ? count : null;
  } catch {
    return null;
  }
}
