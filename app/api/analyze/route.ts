import { analyzeScript } from "@/lib/analyze";
import { writeRuntime, readRuntime } from "@/lib/store";
import type { AnalysisResult } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { script?: string; title?: string } | null;
  const script = body?.script?.trim();
  if (!script) return Response.json({ error: "Paste a script first." }, { status: 400 });
  if (script.length > 60_000) return Response.json({ error: "Script is too long (60k characters max per episode)." }, { status: 413 });
  const result = await analyzeScript(script, body?.title?.trim() || "Untitled episode");
  const history = await readRuntime<AnalysisResult[]>("analyses.json", []);
  await writeRuntime("analyses.json", [result, ...history].slice(0, 25));
  return Response.json(result);
}

export async function GET() {
  return Response.json(await readRuntime<AnalysisResult[]>("analyses.json", []));
}
