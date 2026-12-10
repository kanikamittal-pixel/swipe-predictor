import { runScan } from "@/lib/trends";
import { writeRuntime } from "@/lib/store";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST() {
  const snap = await runScan("manual");
  const hours = Number(process.env.SCAN_INTERVAL_HOURS ?? 4);
  await writeRuntime("scheduler.json", {
    intervalHours: hours,
    lastRun: snap.scannedAt,
    nextRun: new Date(Date.now() + hours * 3600_000).toISOString(),
  });
  return Response.json(snap);
}
