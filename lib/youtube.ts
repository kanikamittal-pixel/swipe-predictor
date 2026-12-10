// Thin YouTube Data API v3 client. Quota per scan ≈ 3 units per channel
// (channels.list + playlistItems.list + videos.list), so 10 channels every 4h ≈ 180 units/day.

const API = "https://www.googleapis.com/youtube/v3";

function key() {
  const k = process.env.YOUTUBE_API_KEY;
  if (!k) throw new Error("YOUTUBE_API_KEY is not set");
  return k;
}

async function get<T>(path: string, params: Record<string, string>): Promise<T> {
  const qs = new URLSearchParams({ ...params, key: key() });
  const res = await fetch(`${API}/${path}?${qs}`, { cache: "no-store" });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`YouTube ${path} ${res.status}: ${body.slice(0, 200)}`);
  }
  return res.json() as Promise<T>;
}

export type YTChannel = {
  id: string;
  title: string;
  handle?: string;
  thumbnail?: string;
  subscribers?: number;
  uploadsPlaylist: string;
};

type ChannelItem = {
  id: string;
  snippet: { title: string; customUrl?: string; thumbnails?: { default?: { url: string } } };
  statistics?: { subscriberCount?: string };
  contentDetails: { relatedPlaylists: { uploads: string } };
};

export async function getChannel(ref: { handle?: string; channelId?: string }): Promise<YTChannel | null> {
  const params: Record<string, string> = { part: "snippet,statistics,contentDetails" };
  if (ref.channelId) params.id = ref.channelId;
  else if (ref.handle) params.forHandle = ref.handle.startsWith("@") ? ref.handle : `@${ref.handle}`;
  else return null;
  const data = await get<{ items?: ChannelItem[] }>("channels", params);
  const c = data.items?.[0];
  if (!c) return null;
  return {
    id: c.id,
    title: c.snippet.title,
    handle: c.snippet.customUrl,
    thumbnail: c.snippet.thumbnails?.default?.url,
    subscribers: c.statistics?.subscriberCount ? Number(c.statistics.subscriberCount) : undefined,
    uploadsPlaylist: c.contentDetails.relatedPlaylists.uploads,
  };
}

export async function recentVideoIds(uploadsPlaylist: string, max = 30): Promise<string[]> {
  const data = await get<{ items?: { contentDetails: { videoId: string } }[] }>("playlistItems", {
    part: "contentDetails",
    playlistId: uploadsPlaylist,
    maxResults: String(Math.min(50, max)),
  });
  return (data.items ?? []).map((i) => i.contentDetails.videoId);
}

export type YTVideo = {
  id: string;
  title: string;
  description: string;
  tags: string[];
  publishedAt: string;
  thumbnail?: string;
  durationSec: number;
  views: number;
  likes: number;
  comments: number;
};

type VideoItem = {
  id: string;
  snippet: {
    title: string;
    description?: string;
    tags?: string[];
    publishedAt: string;
    thumbnails?: { medium?: { url: string }; default?: { url: string } };
  };
  statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
  contentDetails?: { duration?: string };
};

export function isoDurationToSec(iso = ""): number {
  const m = iso.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  const [, d, h, min, s] = m.map((x) => Number(x ?? 0));
  return d * 86400 + h * 3600 + min * 60 + s;
}

export async function videoDetails(ids: string[]): Promise<YTVideo[]> {
  const out: YTVideo[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const data = await get<{ items?: VideoItem[] }>("videos", {
      part: "snippet,statistics,contentDetails",
      id: ids.slice(i, i + 50).join(","),
    });
    for (const v of data.items ?? []) {
      out.push({
        id: v.id,
        title: v.snippet.title,
        description: v.snippet.description ?? "",
        tags: v.snippet.tags ?? [],
        publishedAt: v.snippet.publishedAt,
        thumbnail: v.snippet.thumbnails?.medium?.url ?? v.snippet.thumbnails?.default?.url,
        durationSec: isoDurationToSec(v.contentDetails?.duration),
        views: Number(v.statistics?.viewCount ?? 0),
        likes: Number(v.statistics?.likeCount ?? 0),
        comments: Number(v.statistics?.commentCount ?? 0),
      });
    }
  }
  return out;
}

// ---------- keyless fallback: public channel feeds ----------
// youtube.com/feeds/videos.xml returns a channel's latest 15 uploads with views and likes.
// No key or quota, but no duration/comments and only 15 videos per channel.

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36";

const unescape = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");

/** Look up a channel's UC... id from its @handle page. */
export async function resolveChannelId(handle: string): Promise<string | null> {
  const h = handle.startsWith("@") ? handle : `@${handle}`;
  const res = await fetch(`https://www.youtube.com/${encodeURIComponent(h)}`, { headers: { "User-Agent": UA, "Accept-Language": "en" }, cache: "no-store" });
  if (!res.ok) return null;
  return (await res.text()).match(/"externalId":"(UC[\w-]{22})"/)?.[1] ?? null;
}

export async function feedVideos(channelId: string): Promise<{ title: string; videos: YTVideo[] }> {
  const res = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`feed ${res.status}`);
  const xml = await res.text();
  const title = unescape(xml.match(/<title>([\s\S]*?)<\/title>/)?.[1].trim() ?? channelId);
  const videos = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => {
    const pick = (re: RegExp) => e.match(re)?.[1] ?? "";
    return {
      id: pick(/<yt:videoId>(.*?)<\/yt:videoId>/),
      title: unescape(pick(/<media:title>([\s\S]*?)<\/media:title>/)),
      description: unescape(pick(/<media:description>([\s\S]*?)<\/media:description>/)),
      tags: [],
      publishedAt: pick(/<published>(.*?)<\/published>/),
      thumbnail: pick(/<media:thumbnail url="(.*?)"/) || undefined,
      durationSec: 0,
      views: Number(pick(/<media:statistics views="(\d+)"/) || 0),
      likes: Number(pick(/<media:starRating count="(\d+)"/) || 0), // the feed's rating count = likes
      comments: 0,
    } satisfies YTVideo;
  });
  return { title, videos: videos.filter((v) => v.id) };
}
