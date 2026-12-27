import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

export async function GET() {
  try {
    const file = await stat(path.join(process.cwd(), "private", "Rohit-Yadav-CV.pdf"));

    const stream = Readable.toWeb(
      createReadStream(path.join(process.cwd(), "private", "Rohit-Yadav-CV.pdf")),
    ) as unknown as ReadableStream;

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="Rohit-Yadav-CV.pdf"',
        "Content-Length": String(file.size),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
      },
    });
  } catch {
    return new Response("Resume not available", { status: 404 });
  }
}
