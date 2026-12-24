import type { VoiceSettings, VoiceTone } from './types.ts'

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
export const DEFAULT_VOICES: VoiceSettings = { main: ANNOUNCER, narrator: ANNOUNCER, cast: {}, speed: 1, pitch: 0, intonation: 1, pause: 1 }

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
  return {
    main: style(raw?.main, DEFAULT_VOICES.main), narrator: style(raw?.narrator, DEFAULT_VOICES.narrator),
    cast: Object.fromEntries(cast.slice(0, 40)), ...cleanTone(raw ?? {}),
  }
}
