import { handleChat, productionDeps } from "@/lib/chat/service";
import { MAX_BODY_BYTES } from "@/lib/chat/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const invalid = () => Response.json({ code: "invalid" }, { status: 400, headers: { "Cache-Control": "no-store" } });

/** Reads the body as text and gives up once more than the limit has arrived, whatever Content-Length says. */
async function readBody(request: Request): Promise<string | null> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

export async function POST(request: Request): Promise<Response> {
  const raw = await readBody(request);
  if (raw === null) return invalid();
  const result = await handleChat(raw, request.headers.get("x-forwarded-for"), productionDeps(), request.signal);
  if (result.status !== 200) return Response.json({ code: result.code }, { status: result.status, headers: { "Cache-Control": "no-store" } });
  return new Response(result.stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}
