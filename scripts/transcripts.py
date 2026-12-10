#!/usr/bin/env python3
"""Micro-drama transcripts via youtube-transcript-api.

  fetch   Download captions for YouTube videos into data/runtime/transcripts/<videoId>.json
  corpus  Join transcripts with retention CSVs (data/retention/<videoId>.csv) into
          data/corpus/youtube.json, the format the script analyzer's RAG reads.

Examples
  .venv/bin/python scripts/transcripts.py fetch dQw4w9WgXcQ abc123XYZ00
  .venv/bin/python scripts/transcripts.py fetch --trending 20      # top videos from the last trend scan
  .venv/bin/python scripts/transcripts.py fetch --ids-file ids.txt  # one id/URL per line
  .venv/bin/python scripts/transcripts.py corpus

Retention CSV: two columns, seconds and retention (0-1 or 0-100), one row per point,
e.g. the audience-retention export from YouTube Studio reduced to those two columns.
"""

import argparse
import csv
import json
import random
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

from youtube_transcript_api import (
    AgeRestricted,
    InvalidVideoId,
    IpBlocked,
    NoTranscriptFound,
    RequestBlocked,
    TranscriptsDisabled,
    VideoUnavailable,
    VideoUnplayable,
    YouTubeTranscriptApi,
)

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "runtime" / "transcripts"
RETENTION = ROOT / "data" / "retention"
CORPUS = ROOT / "data" / "corpus" / "youtube.json"
TRENDS = ROOT / "data" / "runtime" / "trends.json"

# Errors that won't change if we retry later: remember them so scheduled scans skip the video.
PERMANENT = (TranscriptsDisabled, NoTranscriptFound, VideoUnavailable, VideoUnplayable, InvalidVideoId, AgeRestricted)
VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def write_json(path: Path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=1))
    tmp.replace(path)


def video_id(s: str) -> str:
    m = re.search(r"(?:v=|youtu\.be/|shorts/)([A-Za-z0-9_-]{11})", s)
    return m.group(1) if m else s


def pick(tlist, langs):
    """Preferred language first (manual before auto-generated), else whatever exists."""
    try:
        return tlist.find_manually_created_transcript(langs)
    except NoTranscriptFound:
        pass
    try:
        return tlist.find_generated_transcript(langs)
    except NoTranscriptFound:
        pass
    for t in tlist:
        return t
    raise NoTranscriptFound(tlist.video_id, langs, tlist)


def fetch_one(api, vid, langs, translate):
    t = pick(api.list(vid), langs)
    note = None
    if translate and t.language_code != translate:
        if t.is_translatable:
            note, t = f"translated from {t.language_code}", t.translate(translate)
        else:
            note = f"YouTube offers no translation for this {t.language_code} track"
    ft = t.fetch()
    return {
        "videoId": vid,
        "note": note,
        "language": ft.language,
        "languageCode": ft.language_code,
        "isGenerated": ft.is_generated,
        "fetchedAt": now(),
        "snippets": [
            {"start": round(s.start, 2), "end": round(s.start + s.duration, 2), "text": s.text.replace("\n", " ").strip()}
            for s in ft.snippets
            if s.text.strip()
        ],
    }


def cmd_fetch(args):
    ids = [video_id(x) for x in args.ids]
    if args.ids_file:  # one id/URL per line; safer than argv for ids starting with "-"
        ids += [video_id(l.strip()) for l in Path(args.ids_file).read_text().splitlines() if l.strip()]
    if args.trending:
        trends = json.loads(TRENDS.read_text()) if TRENDS.exists() else {}
        ids += [v["videoId"] for v in trends.get("videos", [])[: args.trending]]
    ids = [i for i in dict.fromkeys(ids) if VIDEO_ID.match(i)]
    if not ids:
        print("no valid video ids (run a trend scan with a YouTube key, or pass ids)")
        return 0

    api = YouTubeTranscriptApi()
    got = skipped = failed = 0
    for n, vid in enumerate(ids):
        path = OUT / f"{vid}.json"
        if path.exists() and not args.force:
            skipped += 1
            continue
        try:
            try:
                data = fetch_one(api, vid, args.lang, args.translate)
            except (RequestBlocked, IpBlocked):
                time.sleep(15)  # often a short burst limit: back off once before giving up
                data = fetch_one(api, vid, args.lang, args.translate)
            write_json(path, data)
            got += 1
            print(f"ok    {vid}  {data['languageCode']}{' (auto)' if data['isGenerated'] else ''}  {len(data['snippets'])} lines{'  - ' + data['note'] if data['note'] else ''}")
        except PERMANENT as e:
            write_json(path, {"videoId": vid, "error": type(e).__name__, "fetchedAt": now()})
            failed += 1
            print(f"none  {vid}  {type(e).__name__}")
        except (RequestBlocked, IpBlocked):
            if not args.patient:
                print("YouTube is blocking transcript requests from this IP; stopping. Try again later, or use --patient.", file=sys.stderr)
                return 2
            # Long unattended runs: wait the block out (10 min, doubling to 1 h), then carry on from here.
            wait = 600
            while True:
                print(f"{now()}  blocked after {got} new transcripts; waiting {wait // 60} min", flush=True)
                time.sleep(wait)
                try:
                    data = fetch_one(api, vid, args.lang, args.translate)
                    write_json(path, data)
                    got += 1
                    print(f"{now()}  unblocked; ok {vid}", flush=True)
                    break
                except (RequestBlocked, IpBlocked):
                    wait = min(wait * 2, 3600)
                except PERMANENT as e:
                    write_json(path, {"videoId": vid, "error": type(e).__name__, "fetchedAt": now()})
                    failed += 1
                    break
                except Exception:
                    break  # transient; this video is retried on the next run
        except Exception as e:  # network hiccups etc.: don't cache, retry next run
            failed += 1
            print(f"fail  {vid}  {type(e).__name__}: {e}".splitlines()[0])
        if (got + failed) % 100 == 0 and got + failed:
            print(f"{now()}  progress: {n + 1}/{len(ids)} checked, {got} fetched, {skipped} cached, {failed} without", flush=True)
        if n < len(ids) - 1:
            time.sleep(args.delay * random.uniform(0.7, 1.3))  # be gentle and irregular; bursts get the IP blocked
    print(f"done: {got} fetched, {skipped} cached, {failed} without transcript")
    return 0


# ---------- corpus builder ----------

def to_beats(snippets, target=8.0, max_len=12.0, gap=1.5):
    """Group caption lines into ~8s beats, breaking on pauses (likely cuts)."""
    beats, cur = [], []
    for s in snippets:
        if cur and (s["start"] - cur[-1]["end"] > gap or s["end"] - cur[0]["start"] > max_len or cur[-1]["end"] - cur[0]["start"] >= target):
            beats.append(cur)
            cur = []
        cur.append(s)
    if cur:
        beats.append(cur)
    # Beats are contiguous from 0s so silent stretches (music, action) count toward the drop.
    out, prev_end = [], 0.0
    for b in beats:
        end = max(prev_end + 0.5, b[-1]["end"])
        out.append({"start": round(prev_end, 1), "end": round(end, 1), "text": " ".join(x["text"] for x in b)})
        prev_end = end
    return out


def read_retention(path: Path):
    pts = []
    with path.open(newline="") as f:
        for row in csv.reader(f):
            try:
                pts.append((float(row[0]), float(row[1].rstrip("%"))))
            except (ValueError, IndexError):
                continue  # header or junk
    pts.sort()
    if pts and max(r for _, r in pts) > 1.5:
        pts = [(t, r / 100) for t, r in pts]
    return pts


def retention_at(pts, t):
    if t <= pts[0][0]:
        return pts[0][1]
    for (t0, r0), (t1, r1) in zip(pts, pts[1:]):
        if t0 <= t <= t1:
            return r0 + (r1 - r0) * (t - t0) / max(1e-9, t1 - t0)
    return pts[-1][1]


def cmd_corpus(args):
    meta = {}
    if TRENDS.exists():
        for v in json.loads(TRENDS.read_text()).get("videos", []):
            meta[v["videoId"]] = v
    dramas, missing = [], []
    for csv_path in sorted(RETENTION.glob("*.csv")):
        vid = csv_path.stem
        tpath = OUT / f"{vid}.json"
        t = json.loads(tpath.read_text()) if tpath.exists() else None
        if not t or "snippets" not in t:
            missing.append(vid)
            continue
        pts = read_retention(csv_path)
        if len(pts) < 2:
            print(f"skip {vid}: retention CSV has fewer than 2 points")
            continue
        beats = [{**b, "retention": round(retention_at(pts, b["end"]), 4), "tags": []} for b in to_beats(t["snippets"])]
        m = meta.get(vid, {})
        dramas.append({"id": f"yt-{vid}", "title": m.get("title", vid), "channel": m.get("channelName", ""), "videoId": vid, "beats": beats})
    if missing:
        print(f"no transcript yet for {len(missing)} retention file(s): fetch them first ->  fetch {' '.join(missing)}")
    if not dramas:
        print(f"nothing to build: put <videoId>.csv retention files in {RETENTION.relative_to(ROOT)}/")
        return 1
    write_json(CORPUS, {"source": "youtube-transcript-api + retention CSVs", "builtAt": now(), "dramas": dramas})
    print(f"wrote {CORPUS.relative_to(ROOT)}: {len(dramas)} dramas, {sum(len(d['beats']) for d in dramas)} beats")
    return 0


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    f = sub.add_parser("fetch", help="download transcripts")
    f.add_argument("ids", nargs="*", help="video ids or YouTube URLs")
    f.add_argument("--ids-file", metavar="FILE", help="file with one video id or URL per line")
    f.add_argument("--trending", type=int, default=0, metavar="N", help="also fetch the top N videos from the last trend scan")
    f.add_argument("--lang", nargs="+", default=["hi", "en"], help="preferred caption languages, in order (default: hi en)")
    f.add_argument("--translate", metavar="CODE", help="ask YouTube to translate captions into this language, e.g. en")
    f.add_argument("--patient", action="store_true", help="on a YouTube block, wait it out (10 min to 1 h) and continue instead of stopping")
    f.add_argument("--force", action="store_true", help="refetch even if cached")
    f.add_argument("--delay", type=float, default=1.5, help="seconds between requests (default 1.5)")
    sub.add_parser("corpus", help="build data/corpus/youtube.json from transcripts + retention CSVs")
    args = p.parse_args()
    return cmd_fetch(args) if args.cmd == "fetch" else cmd_corpus(args)


if __name__ == "__main__":
    sys.exit(main())
