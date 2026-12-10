"""Write fetched transcripts into the Indian Micro-Drama Market Dataset workbook.

- cliffhanger_pairs: fills the yellow last-15s / first-3s transcript columns for every pair
  whose videos have been fetched.
- transcripts (new sheet): one row per fetched video with its full timestamped transcript.
Run it any time while `transcripts.py fetch --patient` is still going; it uses whatever is done.

usage: .venv/bin/python scripts/export_dataset.py [in.xlsx] [out.xlsx]
"""
import json
import sys
from pathlib import Path

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill

ROOT = Path(__file__).resolve().parent.parent
src = sys.argv[1] if len(sys.argv) > 1 else str(ROOT / "data/dataset/Indian_Microdrama_Market_Dataset_15k.xlsx")
out = sys.argv[2] if len(sys.argv) > 2 else src.replace(".xlsx", "_transcripts.xlsx")
tdir = ROOT / "data/runtime/transcripts"
wb = openpyxl.load_workbook(src)

# video facts from the master table
vws = wb["videos"]
hdr = [c.value for c in vws[1]]
vi = {h: i for i, h in enumerate(hdr)}
videos = {}
for r in vws.iter_rows(min_row=3, values_only=True):
    if r[0]:
        videos[r[0]] = r


def load(vid):
    p = tdir / f"{vid}.json"
    if not p.exists():
        return None, "not fetched"
    t = json.loads(p.read_text())
    if "snippets" not in t:
        return None, {"TranscriptsDisabled": "captions disabled", "NoTranscriptFound": "no captions", "VideoUnavailable": "video unavailable"}.get(t.get("error"), t.get("error", "error"))
    return t, "ok"


def mmss(s):
    s = int(s)
    return f"{s // 60}:{s % 60:02d}"


ws = wb["cliffhanger_pairs"]
h = {c.value: c.column for c in ws[1]}
used = {}  # video_id -> set of roles
filled_q = filled_r = pairs = 0
for row in range(3, ws.max_row + 1):
    if not ws.cell(row, h["from_video_id"]).value:
        continue
    pairs += 1
    fv, tv = ws.cell(row, h["from_video_id"]).value, ws.cell(row, h["to_video_id"]).value
    used.setdefault(fv, set()).add("from (last 15s)")
    used.setdefault(tv, set()).add("to (first 3s)")

    t, _ = load(fv)
    if t and t["snippets"]:
        dur = videos.get(fv, [None] * len(hdr))[vi["duration_sec"]] or t["snippets"][-1]["end"]
        # caption lines overlapping the last 15 seconds of the video
        txt = " ".join(s["text"] for s in t["snippets"] if s["end"] > float(dur) - 15)
        # captions exist but none in the window = no dialogue there (music/action), which matters for hooks
        ws.cell(row, h["from_ep_last15s_transcript"]).value = txt or "[no dialogue in last 15s]"
        filled_q += 1
    t, _ = load(tv)
    if t and t["snippets"]:
        # caption lines that start in the first 3 seconds
        txt = " ".join(s["text"] for s in t["snippets"] if s["start"] < 3)
        ws.cell(row, h["to_ep_first3s_transcript"]).value = txt or "[no dialogue in first 3s]"
        filled_r += 1

# new sheet: one row per video with the full timestamped transcript
if "transcripts" in wb.sheetnames:
    del wb["transcripts"]
ts = wb.create_sheet("transcripts")
cols = ["video_id", "url", "used_in_pairs_as", "platform_brand", "title", "duration_sec", "status",
        "caption_language", "auto_generated", "caption_lines", "transcript_timestamped"]
ts.append(cols)
head_font, head_fill = Font(name="Arial", bold=True, color="FFFFFF"), PatternFill("solid", fgColor="1F3864")
for c in ts[1]:
    c.font, c.fill = head_font, head_fill
stats = {}
LIMIT = 32000  # Excel cell max is 32,767 characters
# every dataset video that has been fetched (with or without captions), pairs roles noted
fetched = [v for v in videos if (tdir / f"{v}.json").exists()]
for vid in sorted(fetched, key=lambda v: (videos.get(v, ("",) * len(hdr))[vi["platform_brand"]] or "", v)):
    r = videos.get(vid)
    t, status = load(vid)
    stats[status] = stats.get(status, 0) + 1
    text = ""
    if t:
        text = "\n".join(f"[{mmss(s['start'])}] {s['text']}" for s in t["snippets"])
        if len(text) > LIMIT:
            text = text[:LIMIT] + "\n…[truncated: full transcript in data/runtime/transcripts/" + vid + ".json]"
    ts.append([
        vid, f"https://www.youtube.com/watch?v={vid}", ", ".join(sorted(used.get(vid, []))),
        r[vi["platform_brand"]] if r else None, r[vi["title"]] if r else None, r[vi["duration_sec"]] if r else None,
        status, t.get("language") if t else None, t.get("isGenerated") if t else None,
        len(t["snippets"]) if t else 0, text,
    ])
for row in ts.iter_rows(min_row=2):
    for c in row:
        c.font = Font(name="Arial", size=10)
    row[10].alignment = Alignment(wrap_text=True, vertical="top")
    row[4].alignment = Alignment(wrap_text=True, vertical="top")
for col, w in zip("ABCDEFGHIJK", [14, 22, 20, 16, 40, 11, 16, 18, 13, 12, 90]):
    ts.column_dimensions[col].width = w
ts.freeze_panes = "A2"
ts.auto_filter.ref = f"A1:K{ts.max_row}"

# openpyxl drops cached formula results; make Excel/Numbers recompute every formula on open
from openpyxl.workbook.properties import CalcProperties
wb.calculation = CalcProperties(fullCalcOnLoad=True)
wb.save(out)
print(json.dumps({"out": out, "dataset_videos": len(videos), "fetched": len(fetched), "pairs": pairs, "last15s_filled": filled_q, "first3s_filled": filled_r, "status": stats}))
