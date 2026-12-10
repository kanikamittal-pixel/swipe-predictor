// Shared types for the analyzer, corpus and trend monitor.

export type CorpusBeat = {
  start: number; // seconds
  end: number;
  text: string;
  retention: number; // 0..1 share of starting viewers still watching at the end of this beat
  tags: string[];
};

export type CorpusDrama = {
  id: string;
  title: string;
  channel: string;
  videoId: string;
  beats: CorpusBeat[];
  sample?: boolean;
};

/** A single retrieved beat from the historical corpus, with its drop computed. */
export type Evidence = {
  key: string; // `${dramaId}:${beatIndex}`
  dramaId: string;
  title: string;
  channel: string;
  url: string; // YouTube link with &t=<start>s
  start: number;
  end: number;
  text: string;
  tags: string[];
  drop: number; // retention lost during this beat, 0..1
  retained: boolean; // true when this beat held viewers well
  score: number; // retrieval similarity
  sample: boolean;
};

export type ScriptBeat = {
  index: number;
  heading?: string;
  text: string;
  start: number;
  end: number;
};

export type BeatAnalysis = ScriptBeat & {
  risk: number; // 0..100 chance this beat triggers a swipe-away
  severity: "low" | "medium" | "high";
  reasons: string[];
  fixes: string[];
  criteria: string[]; // rubric criterion ids implicated
  examples: Evidence[]; // well-retained similar beats to learn from
  warnings: Evidence[]; // similar beats that lost viewers
};

export type AnalysisResult = {
  mode: "claude" | "heuristic";
  modelNote?: string;
  title: string;
  durationSec: number;
  predictedCompletion: number; // 0..1
  curve: { t: number; retention: number }[];
  beats: BeatAnalysis[];
  summary: string;
  topFixes: string[];
  rubricVersion: string;
  corpusIsSample: boolean;
  createdAt: string;
};

export type Channel = {
  handle: string;
  name: string;
  language?: string;
  channelId?: string;
  thumbnail?: string;
  subscribers?: number;
};

export type VideoStat = {
  videoId: string;
  channelHandle: string;
  channelName: string;
  title: string;
  publishedAt: string;
  thumbnail?: string;
  durationSec?: number;
  views: number;
  likes: number;
  comments: number;
  viewsPerHour: number;
  likeRate: number; // likes / views
  topics: string[];
  hasTranscript?: boolean; // captions fetched via youtube-transcript-api and used for tagging
};

export type TopicTrend = {
  topic: string;
  videos: number;
  totalViews: number;
  avgViewsPerHour: number;
  avgLikeRate: number;
  score: number;
  examples: { videoId: string; title: string; channelName: string; views: number }[];
};

export type TrendSnapshot = {
  scannedAt: string;
  source: "youtube" | "feed" | "sample"; // feed = public channel feeds, used when there is no API key
  windowDays: number;
  channelsScanned: string[];
  errors: string[];
  topics: TopicTrend[];
  videos: VideoStat[];
};
