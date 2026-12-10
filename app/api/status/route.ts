import { loadCorpus } from "@/lib/rag";
import { readData } from "@/lib/store";
import type { Rubric } from "@/lib/heuristics";
import { transcriptCount, transcriptPython } from "@/lib/transcripts";

export const runtime = "nodejs";

export async function GET() {
  const corpus = await loadCorpus();
  const rubric = await readData<Rubric & { note?: string }>("rubric.json", { version: "none", criteria: [] });
  return Response.json({
    claude: !!process.env.ANTHROPIC_API_KEY,
    youtube: !!process.env.YOUTUBE_API_KEY,
    corpus: { sample: corpus.isSample, dramas: corpus.dramas.length, beats: corpus.docs.length },
    transcripts: { ready: !!transcriptPython(), ...(await transcriptCount()) },
    rubric: { version: rubric.version, criteria: rubric.criteria.map((c) => ({ id: c.id, name: c.name, weight: c.weight })), note: rubric.note },
    scanIntervalHours: Number(process.env.SCAN_INTERVAL_HOURS ?? 4),
  });
}
