import type { StoryEpisode, VoicePart, VoiceRequest, VoiceSettings, VoiceTone } from './types.ts'

/** Who speaks with which voice. Used by the server and the web app. */

/** Lowest, highest and normal value of each setting; the engine distorts beyond these. */
export const TONES: Record<keyof VoiceTone, { min: number; max: number; normal: number }> = {
  speed: { min: 0.5, max: 1.6, normal: 1 },
  pitch: { min: -0.15, max: 0.15, normal: 0 },
  intonation: { min: 0, max: 2, normal: 1 },
  pause: { min: 0, max: 2.5, normal: 1 },
}

/** No.7 アナウンス: a calm, clear announcer. */
const ANNOUNCER = 30
export const DEFAULT_VOICES: VoiceSettings = {
  main: ANNOUNCER, random: false,
  // With 春日部つむぎ, 玄野武宏, 四国めたん, 青山龍星 and 九州そら.
  pool: [ANNOUNCER, 8, 11, 2, 13, 16],
  narrator: ANNOUNCER, cast: {}, speed: 1, pitch: 0, intonation: 1, pause: 1,
}

/** The people the story starts with: 春日部つむぎ, 玄野武宏, 四国めたん, and ずんだもん for the cat. */
const FIRST: Record<string, number> = { アン: 8, ケン: 11, ミカ: 2, モモ: 3 }
/** For whoever joins later: 九州そら, 青山龍星, 冥鳴ひまり, 雀松朱司, 雨晴はう, 白上虎太郎. */
const LATER = [16, 13, 14, 52, 10, 12]

/** Someone's voice. Goes by the name alone, so it stays the same in every episode. */
export function voiceOf(name: string, settings: VoiceSettings): number {
  if (!name) return settings.narrator
  const sum = [...name].reduce((n, c) => n * 31 + c.codePointAt(0)!, 7)
  return settings.cast[name] ?? FIRST[name] ?? LATER[Math.abs(sum) % LATER.length]
}

/** One of the voices in the pool. The same text keeps its voice for a day, so what was fetched ahead fits, and hearing it again or slower is the same person. */
export function randomVoice(parts: VoicePart[], pool: number[], day = new Date().toDateString()): number {
  let h = 2166136261
  for (const c of `${day}|${parts.map((p) => p.text).join('')}`) h = Math.imul(h ^ c.codePointAt(0)!, 16777619)
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b)
  return pool[((h ^ (h >>> 16)) >>> 0) % pool.length]
}

const inRange = (key: keyof VoiceTone, v: unknown): number => {
  const { min, max, normal } = TONES[key]
  // Rounded, so that a hair's difference doesn't make for another recording.
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(max, Math.max(min, v)) * 100) / 100 : normal
}
export const cleanTone = (t: Partial<VoiceTone>): VoiceTone => ({
  speed: inRange('speed', t.speed), pitch: inRange('pitch', t.pitch), intonation: inRange('intonation', t.intonation), pause: inRange('pause', t.pause),
})

/** Settings with anything unusable replaced by the default; `exists` tells which styles the engine has, `any` is one of them. */
export function cleanVoices(raw: Partial<VoiceSettings> | null, exists: (style: number) => boolean, any = DEFAULT_VOICES.main): VoiceSettings {
  const style = (v: unknown, other: number) => (typeof v === 'number' && exists(v) ? v : exists(other) ? other : any)
  const cast = Object.entries(raw?.cast && typeof raw.cast === 'object' ? raw.cast : {}).filter(([name, v]) => name.length <= 20 && typeof v === 'number' && exists(v))
  const main = style(raw?.main, DEFAULT_VOICES.main)
  const pool = [...new Set(Array.isArray(raw?.pool) ? raw.pool : DEFAULT_VOICES.pool)].filter((v) => typeof v === 'number' && exists(v))
  return {
    main, random: raw?.random === true, pool: pool.length ? pool : [main], narrator: style(raw?.narrator, DEFAULT_VOICES.narrator),
    cast: Object.fromEntries(cast.slice(0, 40)), ...cleanTone(raw ?? {}),
  }
}

/** What the "slower" buttons do to the chosen speed. */
const SLOWER = 0.7

export interface Manner {
  /** Someone in the story, '' for its narrator; left out: the main voice, or a random one. */
  speaker?: string
  slow?: boolean
  /** Try out this style instead. */
  style?: number
}

/** How to ask for a text to be said. The server and the web app both use this, so what is made ahead is what is asked for later. */
export function voiceRequest(parts: VoicePart[], { speaker, slow, style }: Manner, s: VoiceSettings): VoiceRequest {
  return {
    parts: parts.map(({ text, ruby }) => (ruby ? { text, ruby } : { text })),
    style: style ?? (speaker !== undefined ? voiceOf(speaker, s) : s.random ? randomVoice(parts, s.pool) : s.main),
    speed: slow ? Math.max(TONES.speed.min, s.speed * SLOWER) : s.speed, pitch: s.pitch, intonation: s.intonation, pause: s.pause,
  }
}

/** Every line of an episode, as it's read aloud. */
export const episodeRequests = ({ lines }: StoryEpisode, s: VoiceSettings): VoiceRequest[] =>
  lines.map((l) => voiceRequest(l.pieces.flatMap((p) => p.segments), { speaker: l.speaker }, s))
