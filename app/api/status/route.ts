import type { NextRequest } from "next/server";
import { SYSTEMS, getSnapshot } from "@/lib/pq/snapshot";
import type { SystemId } from "@/lib/pq/types";

export async function GET(req: NextRequest) {
  const system = (req.nextUrl.searchParams.get("system") ?? "tippayment") as SystemId;
  if (!SYSTEMS.includes(system)) {
    return Response.json({ error: `unknown system: ${system}` }, { status: 400 });
  }
  try {
    return Response.json(await getSnapshot(system), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
