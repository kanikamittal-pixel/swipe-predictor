import { execFile } from "child_process";
import { existsSync, promises as fs } from "fs";
import path from "path";

// Transcripts come from scripts/transcripts.py (youtube-transcript-api). Node only spawns it
// and reads the cached JSON it writes to data/runtime/transcripts/.

const ROOT = process.cwd();
const DIR = path.join(ROOT, "data", "runtime", "transcripts");
const SCRIPT = path.join(ROOT, "scripts", "transcripts.py");

type Transcript = { videoId: string; languageCode?: string; snippets?: { start: number; end: number; text: string }[]; error?: string };

export function transcriptPython(): string | null {
  const venv = path.join(ROOT, ".venv", "bin", "python");
  const py = process.env.TRANSCRIPT_PYTHON || (existsSync(venv) ? venv : null);
  return py && existsSync(SCRIPT) ? py : null;
}

/** Fetch captions for these videos (cached ones are skipped by the script). Never throws. */
export function fetchTranscripts(ids: string[]): Promise<string> {
  const py = transcriptPython();
  if (!py || !ids.length) return Promise.resolve(py ? "" : "transcripts skipped: no .venv (see README)");
  return new Promise((resolve) => {
    execFile(py, [SCRIPT, "fetch", ...ids], { cwd: ROOT, timeout: 5 * 60_000 }, (err, stdout, stderr) => {
      const out = `${stdout}${stderr}`.trim();
      resolve(err && !out ? `transcripts failed: ${err.message}` : out.split("\n").pop() ?? "");
    });
  });
}

/** Opening of a video's transcript (the hook is where the trope is set up), or "" if none. */
export async function transcriptOpening(videoId: string, maxChars = 600): Promise<string> {
  try {
    const t = JSON.parse(await fs.readFile(path.join(DIR, `${videoId}.json`), "utf8")) as Transcript;
    return (t.snippets ?? []).map((s) => s.text).join(" ").slice(0, maxChars);
  } catch {
    return "";
  }
}

export async function transcriptCount(): Promise<{ ok: number; none: number }> {
  try {
    const files = (await fs.readdir(DIR)).filter((f) => f.endsWith(".json"));
    let ok = 0;
    for (const f of files) if ((await fs.readFile(path.join(DIR, f), "utf8")).includes('"snippets"')) ok++;
    return { ok, none: files.length - ok };
  } catch {
    return { ok: 0, none: 0 };
  }
}
