import { runScan } from "@/lib/trends";

export const runtime = "nodejs";
export const maxDuration = 300;

// Deployed scheduler entry point (Vercel cron). Requires CRON_SECRET.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const snap = await runScan("cron");
  return Response.json({ scannedAt: snap.scannedAt, videos: snap.videos.length, errors: snap.errors });
}
