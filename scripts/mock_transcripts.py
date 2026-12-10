#!/usr/bin/env python3
"""MOCK transcripts for dataset videos that have no real captions.

Not random: every line is chosen from data/mock_templates.json by what is known about the video,
  - story family from its primary_trope (or title/synopsis keywords when untagged),
  - opening from its hook_title_style, using the episode's own title line where it reads as dialogue,
  - a voiceover line from its own synopsis (first plot sentence, not the app boilerplate),
  - character names from the synopsis, else a fixed set per series so a series keeps its cast,
  - length from duration_sec at the speech rate measured on real transcripts (~9 chars/s, ~9% music cues),
  - structure from format (episode arc, compilation = one arc per episode, trailer, promo, BTS),
  - the brand's real sign-off line, taken verbatim from that brand's real transcripts when we have them.
Any remaining choice is a hash of the video id, so reruns give identical output.

Output: data/runtime/transcripts_mock/<videoId>.json, same shape as real transcripts plus
"synthetic": true and a "basis" block saying what each part came from.

usage: .venv/bin/python scripts/mock_transcripts.py [dataset.xlsx]
"""

import hashlib
import json
import math
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parent.parent
REAL = ROOT / "data/runtime/transcripts"
OUT = ROOT / "data/runtime/transcripts_mock"
T = json.loads((ROOT / "data/mock_templates.json").read_text())
SRC = sys.argv[1] if len(sys.argv) > 1 else str(ROOT / "data/dataset/Indian_Microdrama_Market_Dataset_15k.xlsx")

CTA_RE = re.compile(r"सब्सक्राइब|subscribe|डाउनलोड|ऐप|एप|इंस्टॉल|आगे की कहानी|आगे देखने", re.I)
BOILER = re.compile(r"http|#|download|watch|app\b|ott|episodes? |subscribe|streaming|follow|instagram|available|onelink|click|link|comment|tell us", re.I)
NAME_STOP = set("""The This That When Watch Download Episode Part Story Love Hindi Telugu Tamil Drama Micro Series Season
Full Only Bullet Kuku Chai Shots Pocket Flick Dash Reels Shorts Break Quick Story Alright Infinitum CEO App What Will Can
Who How Why Jab Kya Kaise Kyun Aur Lekin Par Ek Yeh Woh Sab Apni Apne Unki Uski Iss Uss Mere Meri Tere Teri Pati Patni Wife
Husband Maa Papa Beta Beti Bahu Saas Didi Bhai Ghar Shaadi Watch Now Stream Streaming Free Original Originals Minister Home
Police Inspector Doctor King Queen Boss Officer Raja Rani Thakur Sir Madam Mr Mrs Dr Comment Tell Like Share""".split())


def h(*parts) -> int:
    return int(hashlib.sha1("|".join(map(str, parts)).encode()).hexdigest()[:12], 16)


class Picker:
    """Deterministic walk through a pool: no repeats until the pool is used up."""

    def __init__(self, pool, *seed):
        self.pool, self.i = pool, 0
        n = len(pool)
        self.start = h(*seed) % n
        self.step = next(s for s in (7, 5, 3, 1) if math.gcd(s, n) == 1)  # coprime step visits every line once

    def __call__(self):
        v = self.pool[(self.start + self.i * self.step) % len(self.pool)]
        self.i += 1
        return v


def clean_title(t: str) -> str:
    t = (t or "").split("|")[0]
    t = re.sub(r"#\S+|@\S+|\bEp(isode)?\s*#?\d+\b|\bPart\s*\d+\s*-?|\bS\d+\s*E\d+\b", " ", t, flags=re.I)
    t = re.sub(r"[^\w\s?!.,'ऀ-ॿఀ-౿஀-௿…-]", " ", t)  # drop emojis/symbols, keep Indic scripts
    return re.sub(r"\s+", " ", t).strip(" -.,")


PROMO_WORDS = re.compile(r"your (home|language|phone|vibe)|new way|experience stories|stories made|platform|short series|ott\b|tv is|binge|exclusive", re.I)


def synopsis_line(s: str, brand: str = "") -> str | None:
    b = re.sub(r"[^a-z]", "", brand.lower())[:6]
    parts = re.split(r"(?<=[.?!।])\s+|\n", s or "")
    for i, sent in enumerate(parts):
        sent = sent.strip()
        if i == len(parts) - 1 and len(s or "") >= 290 and not re.search(r"[.?!।…]$", sent):
            continue  # cut off by the dataset's 300-character limit
        words = sent.split()
        own_brand = b and b in re.sub(r"[^a-z]", "", sent.lower())
        if 6 <= len(words) <= 30 and not BOILER.search(sent) and not PROMO_WORDS.search(sent) and not own_brand:
            return sent
    return None


def synopsis_names(s: str) -> list[str]:
    found = re.findall(r"\b([A-Z][a-z]{2,})(?=\s+(?:ko|ki|ka|ke|ne|aur|apni|apne)\b|'s\b)", s or "")
    return [n for n in dict.fromkeys(found) if n not in NAME_STOP][:3]


def family_for(trope: str, text: str) -> str:
    fam = T["trope_family"].get(trope or "untagged", "general")
    if fam != "general":
        return fam
    low = (text or "").lower()
    hits = Counter({f: sum(low.count(k) for k in kws) for f, kws in T["untagged_keywords"].items()})
    best, n = (hits.most_common(1) or [("general", 0)])[0]
    return best if n else "general"


def brand_ctas(videos, vi):
    """Each brand's most common real sign-off (verbatim caption lines), from real transcripts."""
    per = defaultdict(Counter)
    for f in REAL.glob("*.json"):
        vid = f.stem
        if vid not in videos:
            continue
        t = json.loads(f.read_text())
        sn = t.get("snippets") or []
        tail = sn[-6:]
        k = next((i for i, s in enumerate(tail) if CTA_RE.search(s["text"])), None)
        if k is not None:
            lang = T["language_map"].get(videos[vid][vi["language"]], "hi")
            per[(videos[vid][vi["platform_brand"]], lang)][tuple(s["text"] for s in tail[k:][:4])] += 1
    return {b: list(c.most_common(1)[0][0]) for b, c in per.items()}


def build(v, vi, cta_by_brand):
    vid = v[vi["video_id"]]
    lang_name = v[vi["language"]] or "Hindi"
    lang = T["language_map"].get(lang_name, "hi")
    L = T["languages"][lang]
    fmt = v[vi["format"]] or "episode"
    dur = float(v[vi["duration_sec"]] or 60)
    brand = v[vi["platform_brand"]] or ""
    title = v[vi["title"]] or ""
    syn = v[vi["synopsis_text_300"]] or ""
    series = v[vi["series_id"]] or v[vi["series_key"]] or f"{v[vi['channel_id']]}:{clean_title(title)[:20]}"
    sk = v[vi["series_key"]] or ""
    bkey = re.sub(r"[^a-z]", "", brand.lower())
    series_name = (sk if sk and re.sub(r"[^a-z]", "", sk.lower()) != bkey else clean_title(title)).title()
    fam = family_for(v[vi["primary_trope"]], f"{title} {syn}")
    F = L["families"][fam]
    hook_style = v[vi["hook_title_style"]] or "plain"

    # cast: names from the synopsis first, else a fixed per-series pick
    found = synopsis_names(syn)
    cast = {k: L["names"][k][h(series, k) % len(L["names"][k])] for k in "ABC"}
    for k, n in zip("AB", found):
        cast[k] = n

    def fill(s):
        return s.format(A=cast["A"], B=cast["B"], C=cast["C"], brand=brand, series=series_name)

    tline = clean_title(title)
    LABEL = re.compile(r"season|episode|trailer|promo|highlight|official|event|teaser|launch|interview|media|full|bts|behind|making|scenes|discussion", re.I)
    title_usable = (hook_style != "plain" and len(tline.split()) >= 3 and len(tline) <= 90
                    and tline.lower() != (v[vi["series_key"]] or "").lower() and not LABEL.search(tline))
    sline = synopsis_line(syn, brand)
    cta = cta_by_brand.get((brand, lang))
    basis = {
        "language": lang_name if lang_name in ("Hindi", "Hindi/Hinglish (latin script)", "Telugu", "Tamil") else f"{lang_name} (no {lang_name} lines yet; {L['name']} used)",
        "story_family": fam,
        "from_trope": v[vi["primary_trope"]],
        "opening_from": "episode's own title line" if title_usable else f"{fam} hook ({hook_style} title)",
        "title_line_used": tline if title_usable else None,
        "synopsis_line_used": sline,
        "cast": cast,
        "cast_from": "synopsis" if found else "fixed per series",
        "sign_off": "brand's real caption line" if cta else "template",
        "format": fmt,
    }

    cps = L["chars_per_sec"]
    out, t = [], 0.65  # median first-caption start in real transcripts
    cta_lines = [fill(x) for x in (cta or L["cta"])] if fmt != "bts" else []
    cta_time = sum(max(1.2, len(x) / cps) + 0.2 for x in cta_lines)

    def say(text, music=False):
        nonlocal t
        d = 2.5 if music else min(6.0, max(1.2, len(text) / cps))
        out.append({"start": round(t, 2), "end": round(t + d, 2), "text": text})
        t += d + 0.1 + (h(vid, len(out)) % 30) / 100  # 0.1-0.4 s gaps

    def arc(seg, seg_end):
        """One episode: hook, setup, conflict, reveal, escalation, cliffhanger."""
        p = lambda pool, name: Picker(pool, vid, seg, name)
        setup, conflict, react = p(L["setup"], "s"), p(L["conflict"], "c"), p(L["react"], "r")
        span = seg_end - t
        n = max(4, int(span / (29 / cps + 0.35)))  # real lines average ~29 chars
        first = tline if (title_usable and seg == 0) else fill(F["hook"][h(vid, seg, "h") % len(F["hook"])])
        plan = ["hook"] + (["vo"] if sline and seg == 0 and fmt != "compilation" else [])
        body = max(0, n - len(plan) - 2)
        plan += ["setup"] * round(body * 0.3) + ["mix"] * round(body * 0.4) + ["reveal"] + ["mix"] * round(body * 0.3) + ["cliff"]
        mix_i = 0
        for i, kind in enumerate(plan):
            if t >= seg_end - (3 if kind != "cliff" else 0):
                if kind != "cliff":
                    continue
            if kind == "hook":
                say(first)
            elif kind == "vo":
                say(f"{L['voiceover']} {sline}")
            elif kind == "setup":
                say(fill(setup()))
            elif kind == "mix":
                say(fill(react() if mix_i % 3 == 2 else conflict()))
                mix_i += 1
            elif kind == "reveal":
                say(fill(F["reveal"][h(vid, seg, "v") % len(F["reveal"])]))
            elif kind == "cliff":
                if len(plan) > 8 and out and out[-1]["text"] != L["music"]:
                    say(L["music"], music=True)
                say(fill(F["cliff"][h(vid, seg, "f") % len(F["cliff"])]))
            if kind in ("setup", "mix") and h(vid, seg, i, "m") % 11 == 0 and out[-1]["text"] != L["music"]:  # ~9% music cues, as in real captions
                say(L["music"], music=True)

    end = max(dur - cta_time, 3)
    if fmt in ("promo_or_app_ad", "bts") and dur > 120:
        basis["note"] = "long non-drama video (event/interview/BTS); mock covers only the first 2 minutes"
        end = 120 - cta_time
    if fmt in ("compilation", "highlight"):
        a, b = v[vi["compilation_ep_from"]], v[vi["compilation_ep_to"]]
        k = int(b) - int(a) + 1 if a and b else max(1, round(dur / 90))
        k = max(1, min(k, int(dur // 30) or 1))
        basis["episodes_in_compilation"] = k
        for seg in range(k):
            arc(seg, end * (seg + 1) / k)
    elif fmt == "trailer":
        arc(0, end - 4)
        say(L["music"], music=True)
        say(fill(L["trailer_tag"][h(vid, "tt") % len(L["trailer_tag"])]))
    elif fmt == "promo_or_app_ad":
        pr = Picker(L["promo"], vid, "p")
        if sline:
            say(f"{L['voiceover']} {sline}")
        say(fill(F["hook"][h(vid, "ph") % len(F["hook"])]))
        while t < end - 2:
            say(fill(pr()))
    elif fmt == "bts":
        bt = Picker(L["bts"], vid, "b")
        while t < end - 2:
            say(fill(bt()))
    else:  # episode
        arc(0, end)
    for line in cta_lines:
        say(line)
    limit = dur if fmt not in ("promo_or_app_ad", "bts") or dur <= 120 else 120
    if out and out[-1]["end"] > limit:
        k = (limit - 0.2) / out[-1]["end"]
        for sn in out:
            sn["start"], sn["end"] = round(sn["start"] * k, 2), round(sn["end"] * k, 2)

    return {
        "videoId": vid,
        "synthetic": True,
        "method": "mock-v1 (data/mock_templates.json)",
        "language": L["name"],
        "languageCode": lang,
        "isGenerated": True,
        "basis": basis,
        "snippets": out,
    }


def main():
    wb = openpyxl.load_workbook(SRC, read_only=True)
    rows = wb["videos"].iter_rows(values_only=True)
    hdr = next(rows)
    vi = {k: i for i, k in enumerate(hdr)}
    videos = {r[0]: r for r in rows if r[0]}
    cta_by_brand = brand_ctas(videos, vi)
    OUT.mkdir(parents=True, exist_ok=True)
    made, fams, langs = 0, Counter(), Counter()
    for vid, v in videos.items():
        real = REAL / f"{vid}.json"
        if real.exists() and "snippets" in real.read_text():
            continue  # has a real transcript; mocks are only for the gaps
        m = build(v, vi, cta_by_brand)
        p = OUT / f"{vid}.json"
        p.write_text(json.dumps(m, ensure_ascii=False))
        made += 1
        fams[m["basis"]["story_family"]] += 1
        langs[m["languageCode"]] += 1
    print(json.dumps({"mock_written": made, "brands_with_real_sign_off": sorted(f"{b} ({l})" for b, l in cta_by_brand), "families": fams, "languages": langs}, ensure_ascii=False))


if __name__ == "__main__":
    main()
