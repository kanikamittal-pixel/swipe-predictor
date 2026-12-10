import { latestSnapshot } from "@/lib/trends";
import { schedulerState } from "@/lib/scheduler";

export const runtime = "nodejs";

export async function GET() {
  return Response.json({ snapshot: await latestSnapshot(), scheduler: await schedulerState() });
}
