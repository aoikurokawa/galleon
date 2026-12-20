import { getSnapshot } from "@/lib/pq/snapshot";

export async function GET() {
  try {
    return Response.json(await getSnapshot(), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
