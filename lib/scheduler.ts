import { readRuntime, writeRuntime } from "./store";
import { runScan } from "./trends";

// In-process scheduler for local runs: rescans monitored channels every SCAN_INTERVAL_HOURS.
// When deployed, Vercel cron hits /api/cron/scan instead (see vercel.json).

type SchedState = { intervalHours: number; lastRun?: string; nextRun?: string; lastError?: string };

const g = globalThis as unknown as { __swipeTimer?: NodeJS.Timeout };

export async function schedulerState(): Promise<SchedState> {
  return readRuntime<SchedState>("scheduler.json", { intervalHours: Number(process.env.SCAN_INTERVAL_HOURS ?? 4) });
}

async function tick(reason: string) {
  const hours = Number(process.env.SCAN_INTERVAL_HOURS ?? 4);
  const state: SchedState = { intervalHours: hours };
  try {
    await runScan(reason);
  } catch (err) {
    state.lastError = (err as Error).message;
    console.error("[scheduler]", err);
  }
  state.lastRun = new Date().toISOString();
  state.nextRun = new Date(Date.now() + hours * 3600_000).toISOString();
  await writeRuntime("scheduler.json", state);
}

export async function startScheduler() {
  const hours = Number(process.env.SCAN_INTERVAL_HOURS ?? 4);
  if (!hours || g.__swipeTimer) return;
  const ms = hours * 3600_000;
  const prev = await schedulerState();
  const due = !prev.lastRun || Date.now() - new Date(prev.lastRun).getTime() >= ms;
  // Run once on boot if the last scan is stale, then on the interval.
  if (due) setTimeout(() => void tick("startup"), 5_000);
  else await writeRuntime("scheduler.json", { ...prev, intervalHours: hours, nextRun: new Date(new Date(prev.lastRun!).getTime() + ms).toISOString() });
  g.__swipeTimer = setInterval(() => void tick("interval"), ms);
  console.log(`[scheduler] every ${hours}h`);
}
