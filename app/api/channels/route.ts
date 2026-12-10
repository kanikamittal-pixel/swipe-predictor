import { allChannels, getMonitored, MAX_MONITORED, setMonitored } from "@/lib/trends";
import { readRuntime } from "@/lib/store";
import type { Channel } from "@/lib/types";

export const runtime = "nodejs";

export async function GET() {
  const { sample, note, channels } = await allChannels();
  const meta = await readRuntime<Record<string, Partial<Channel>>>("channel-meta.json", {});
  return Response.json({
    sample,
    note,
    max: MAX_MONITORED,
    monitored: await getMonitored(),
    channels: channels.map((c) => ({ ...c, ...meta[c.handle] })),
  });
}

export async function PUT(req: Request) {
  const body = (await req.json().catch(() => null)) as { monitored?: string[] } | null;
  if (!Array.isArray(body?.monitored)) return Response.json({ error: "monitored must be a list of handles" }, { status: 400 });
  if (body.monitored.length > MAX_MONITORED) return Response.json({ error: `Pick at most ${MAX_MONITORED} channels.` }, { status: 400 });
  return Response.json({ monitored: await setMonitored(body.monitored) });
}
