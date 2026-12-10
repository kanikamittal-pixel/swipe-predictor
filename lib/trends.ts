import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod/v4";
import { claudeClient } from "./analyze";
import { readData, readRuntime, writeRuntime } from "./store";
import type { Channel, TopicTrend, TrendSnapshot, VideoStat } from "./types";
import { fetchTranscripts, transcriptOpening } from "./transcripts";
import { feedVideos, getChannel, recentVideoIds, resolveChannelId, videoDetails } from "./youtube";

export const MAX_MONITORED = 10;
const WINDOW_DAYS = 14;
// Fastest-growing videos per scan whose captions are pulled for topic tagging (cached after the first fetch).
const TRANSCRIPTS_PER_SCAN = Number(process.env.TRANSCRIPTS_PER_SCAN ?? 15);

// ---------- channel list + monitored selection ----------

export async function allChannels(): Promise<{ sample: boolean; note?: string; channels: Channel[] }> {
  const d = await readData<{ sample?: boolean; note?: string; channels: Channel[] }>("channels.json", { channels: [] });
  return { sample: !!d.sample, note: d.note, channels: d.channels };
}

export async function getMonitored(): Promise<string[]> {
  const saved = await readRuntime<string[] | null>("monitored.json", null);
  if (saved) return saved;
  return (await allChannels()).channels.slice(0, MAX_MONITORED).map((c) => c.handle);
}

export async function setMonitored(handles: string[]) {
  const valid = new Set((await allChannels()).channels.map((c) => c.handle));
  const clean = [...new Set(handles)].filter((h) => valid.has(h)).slice(0, MAX_MONITORED);
  await writeRuntime("monitored.json", clean);
  return clean;
}

// ---------- topic tagging ----------

// Micro-drama trope lexicon, used when Claude is unavailable and as a hint when it is.
const TROPES: Record<string, string[]> = {
  "CEO / billionaire romance": ["ceo", "billionaire", "tycoon", "boss", "rich husband", "crorepati", "करोड़पति", "अरबपति"],
  "Hidden identity / secret heir": ["hidden identity", "secret", "heiress", "heir", "disguised", "undercover", "real identity"],
  Revenge: ["revenge", "badla", "payback", "regret", "comeback", "बदला"],
  "Contract / fake marriage": ["contract marriage", "contract wife", "fake marriage", "contract", "arranged"],
  "Divorce & second chance": ["divorce", "ex-wife", "ex-husband", "remarry", "second chance", "तलाक"],
  "Pregnancy / secret baby": ["pregnant", "baby", "twins", "secret child", "kids", "बच्चा", "प्रेग्नेंट"],
  "Saas-bahu / family drama": ["saas", "bahu", "mother-in-law", "in-laws", "sasural", "family", "सास", "बहू", "ससुराल"],
  "Cheating / betrayal": ["cheat", "affair", "betray", "mistress", "dhokha", "धोखा"],
  "Mafia / dangerous lover": ["mafia", "gangster", "don", "alpha", "dangerous"],
  "Werewolf / fantasy": ["werewolf", "alpha king", "luna", "vampire", "dragon", "goddess"],
  "Rebirth / time travel": ["reborn", "rebirth", "time travel", "second life", "transmigrat"],
  "Rags to riches": ["poor girl", "maid", "cleaner", "delivery boy", "rags", "garib"],
  "Office romance": ["office", "intern", "assistant", "secretary", "colleague"],
};

function lexiconTopics(text: string): string[] {
  const t = text.toLowerCase();
  const hits = Object.entries(TROPES)
    .filter(([, words]) => words.some((w) => t.includes(w)))
    .map(([topic]) => topic);
  return hits.length ? hits : ["Other"];
}

const TopicSchema = z.object({
  videos: z.array(z.object({ id: z.string(), topics: z.array(z.string()) })),
});

async function claudeTopics(videos: { id: string; title: string; tags: string[]; description: string; transcript: string }[]) {
  const client = claudeClient();
  if (!client || !videos.length) return null;
  try {
    const res = await client.beta.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: betaZodOutputFormat(TopicSchema) },
      system:
        "You tag micro-drama YouTube videos with 1-3 story tropes/topics each. Prefer these canonical labels when they fit: " +
        Object.keys(TROPES).join("; ") +
        ". Coin a short new label (2-4 words) only for a clearly new trend. `transcript` (when present) is the opening of the video's captions, possibly Hindi or auto-generated; trust it over a clickbait title. Return every id.",
      messages: [
        {
          role: "user",
          content: JSON.stringify(
            videos.map((v) => ({ id: v.id, title: v.title, tags: v.tags.slice(0, 10), description: v.description.slice(0, 200), transcript: v.transcript || undefined })),
          ),
        },
      ],
    });
    if (res.stop_reason === "refusal" || !res.parsed_output) return null;
    return new Map(res.parsed_output.videos.map((v) => [v.id, v.topics]));
  } catch (err) {
    console.error("[trends] topic tagging failed, using lexicon", err);
    return null;
  }
}

// ---------- aggregation ----------

export function aggregateTopics(videos: VideoStat[]): TopicTrend[] {
  const map = new Map<string, VideoStat[]>();
  for (const v of videos) for (const t of v.topics) map.set(t, [...(map.get(t) ?? []), v]);
  const maxVph = Math.max(1, ...videos.map((v) => v.viewsPerHour));
  return [...map.entries()]
    .map(([topic, vs]) => {
      const totalViews = vs.reduce((s, v) => s + v.views, 0);
      const avgViewsPerHour = vs.reduce((s, v) => s + v.viewsPerHour, 0) / vs.length;
      const avgLikeRate = vs.reduce((s, v) => s + v.likeRate, 0) / vs.length;
      // Momentum (views/hour, log-scaled) × audience approval (like rate) × breadth (how many videos).
      const momentum = Math.log10(1 + avgViewsPerHour) / Math.log10(1 + maxVph);
      const approval = Math.min(1, avgLikeRate / 0.05);
      const breadth = Math.min(1, Math.log2(1 + vs.length) / 4);
      const score = Math.round((0.5 * momentum + 0.3 * approval + 0.2 * breadth) * 100);
      return {
        topic,
        videos: vs.length,
        totalViews,
        avgViewsPerHour: Math.round(avgViewsPerHour),
        avgLikeRate: Math.round(avgLikeRate * 10000) / 10000,
        score,
        examples: [...vs]
          .sort((a, b) => b.viewsPerHour - a.viewsPerHour)
          .slice(0, 3)
          .map((v) => ({ videoId: v.videoId, title: v.title, channelName: v.channelName, views: v.views })),
      };
    })
    .filter((t) => t.topic !== "Other" || map.size === 1)
    .sort((a, b) => b.score - a.score);
}

// ---------- scan ----------

let running: Promise<TrendSnapshot> | null = null;

export function runScan(reason = "manual"): Promise<TrendSnapshot> {
  // Coalesce overlapping triggers (scheduler + button) into one scan.
  if (!running) running = doScan(reason).finally(() => (running = null));
  return running;
}

async function doScan(reason: string): Promise<TrendSnapshot> {
  // With a Data API key: 30 latest uploads per channel with duration + comments.
  // Without: the public channel feeds (latest 15, views + likes), so real trends work keyless.
  const useApi = !!process.env.YOUTUBE_API_KEY;
  console.log(`[scan] starting (${reason}, ${useApi ? "Data API" : "public feeds"})`);
  const { channels } = await allChannels();
  const monitored = await getMonitored();
  const chosen = channels.filter((c) => monitored.includes(c.handle));
  const cutoff = Date.now() - WINDOW_DAYS * 86400_000;
  const errors: string[] = [];
  const raw: { ch: Channel; v: Awaited<ReturnType<typeof videoDetails>>[number] }[] = [];
  const meta = await readRuntime<Record<string, Partial<Channel>>>("channel-meta.json", {});

  await Promise.all(
    chosen.map(async (ch) => {
      try {
        if (!useApi) {
          const id = ch.channelId ?? meta[ch.handle]?.channelId ?? (await resolveChannelId(ch.handle));
          if (!id) {
            errors.push(`${ch.name}: channel not found for ${ch.handle}`);
            return;
          }
          meta[ch.handle] = { ...meta[ch.handle], channelId: id };
          const feed = await feedVideos(id);
          for (const v of feed.videos) if (new Date(v.publishedAt).getTime() >= cutoff) raw.push({ ch, v });
          return;
        }
        const yt = await getChannel({ handle: ch.handle, channelId: ch.channelId ?? meta[ch.handle]?.channelId });
        if (!yt) {
          errors.push(`${ch.name}: channel not found for ${ch.handle}`);
          return;
        }
        meta[ch.handle] = { channelId: yt.id, thumbnail: yt.thumbnail, subscribers: yt.subscribers };
        const ids = await recentVideoIds(yt.uploadsPlaylist, 30);
        const vids = await videoDetails(ids);
        for (const v of vids) if (new Date(v.publishedAt).getTime() >= cutoff) raw.push({ ch: { ...ch, name: yt.title }, v });
      } catch (err) {
        errors.push(`${ch.name}: ${(err as Error).message}`);
      }
    }),
  );
  await writeRuntime("channel-meta.json", meta);
  if (!useApi && !raw.length && errors.length === chosen.length) {
    // Offline or YouTube unreachable: keep the dashboard usable with labelled sample data.
    const snap = { ...sampleSnapshot(), errors };
    await writeRuntime("trends.json", snap);
    return snap;
  }

  const now = Date.now();
  // Titles are clickbait; the first lines of dialogue say what the story actually is.
  const fastest = [...raw]
    .sort((a, b) => b.v.views / Math.max(1, now - +new Date(b.v.publishedAt)) - a.v.views / Math.max(1, now - +new Date(a.v.publishedAt)))
    .slice(0, TRANSCRIPTS_PER_SCAN)
    .map((r) => r.v.id);
  const tx = await fetchTranscripts(fastest);
  if (tx) console.log(`[scan] ${tx}`);
  const openings = new Map(await Promise.all(raw.map(async (r) => [r.v.id, await transcriptOpening(r.v.id)] as const)));

  const tagged = await claudeTopics(
    raw.map((r) => ({ id: r.v.id, title: r.v.title, tags: r.v.tags, description: r.v.description, transcript: openings.get(r.v.id) ?? "" })),
  );
  const videos: VideoStat[] = raw.map(({ ch, v }) => {
    const hours = Math.max(1, (now - new Date(v.publishedAt).getTime()) / 3600_000);
    return {
      videoId: v.id,
      channelHandle: ch.handle,
      channelName: ch.name,
      title: v.title,
      publishedAt: v.publishedAt,
      thumbnail: v.thumbnail,
      durationSec: v.durationSec,
      views: v.views,
      likes: v.likes,
      comments: v.comments,
      viewsPerHour: Math.round(v.views / hours),
      likeRate: v.views ? v.likes / v.views : 0,
      topics: tagged?.get(v.id)?.length ? tagged.get(v.id)! : lexiconTopics(`${v.title} ${v.tags.join(" ")} ${v.description.slice(0, 300)} ${openings.get(v.id) ?? ""}`),
      hasTranscript: !!openings.get(v.id),
    };
  });
  videos.sort((a, b) => b.viewsPerHour - a.viewsPerHour);

  const snap: TrendSnapshot = {
    scannedAt: new Date().toISOString(),
    source: useApi ? "youtube" : "feed",
    windowDays: WINDOW_DAYS,
    channelsScanned: chosen.map((c) => c.name),
    errors,
    topics: aggregateTopics(videos),
    videos: videos.slice(0, 60),
  };
  await writeRuntime("trends.json", snap);
  const history = await readRuntime<{ scannedAt: string; topics: { topic: string; score: number }[] }[]>("trend-history.json", []);
  history.push({ scannedAt: snap.scannedAt, topics: snap.topics.map((t) => ({ topic: t.topic, score: t.score })) });
  await writeRuntime("trend-history.json", history.slice(-60));
  console.log(`[scan] done: ${videos.length} videos, ${errors.length} errors`);
  return snap;
}

export async function latestSnapshot(): Promise<TrendSnapshot | null> {
  return readRuntime<TrendSnapshot | null>("trends.json", null);
}

// ---------- sample data (shown only when no YouTube key is configured) ----------

function sampleSnapshot(): TrendSnapshot {
  const rows: [string, string, number, number, number][] = [
    ["Pushed into the pool, she was the billionaire's daughter", "Sample Channel A", 2_400_000, 96_000, 40],
    ["CEO husband signed the divorce papers — then saw the baby", "Sample Channel B", 1_900_000, 61_000, 30],
    ["Contract wife for 30 days: the tycoon fell first", "Sample Channel A", 1_250_000, 52_000, 52],
    ["Saas ne bahu ko ghar se nikala, agle din wo boss bani", "Sample Channel C", 980_000, 44_000, 26],
    ["Reborn on my wedding day, I chose revenge", "Sample Channel D", 870_000, 41_000, 60],
    ["The delivery boy was the secret heir", "Sample Channel B", 760_000, 23_000, 34],
    ["Alpha king rejected me, now he begs", "Sample Channel D", 690_000, 31_000, 70],
    ["Office intern slapped the CEO's fiancée", "Sample Channel C", 540_000, 17_000, 22],
    ["Mafia boss's secret twins", "Sample Channel A", 510_000, 21_000, 80],
    ["Husband's affair exposed at the family function", "Sample Channel C", 430_000, 12_000, 48],
  ];
  const now = Date.now();
  const videos: VideoStat[] = rows.map(([title, channel, views, likes, ageH], i) => ({
    videoId: `SAMPLE_V${i}`,
    channelHandle: channel,
    channelName: channel,
    title,
    publishedAt: new Date(now - ageH * 3600_000).toISOString(),
    views,
    likes,
    comments: Math.round(likes / 12),
    viewsPerHour: Math.round(views / ageH),
    likeRate: likes / views,
    durationSec: 90,
    topics: lexiconTopics(title),
  }));
  return {
    scannedAt: new Date().toISOString(),
    source: "sample",
    windowDays: WINDOW_DAYS,
    channelsScanned: ["Sample data — YouTube could not be reached"],
    errors: [],
    topics: aggregateTopics(videos),
    videos,
  };
}
