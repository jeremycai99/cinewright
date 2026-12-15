/** The largest s16 magnitude. */
const FULL_SCALE = 32767;
const FLOOR_DB = -120;

/** The level of each `windowMs` window of interleaved s16 PCM, in dBFS (RMS over all channels), floored at -120. */
export function rmsEnvelope(
  pcm: Int16Array,
  channels: number,
  rate: number,
  windowMs: number,
): Float64Array {
  const step = Math.max(1, Math.round((rate * windowMs) / 1000)) * channels;
  const out = new Float64Array(Math.ceil(pcm.length / step));
  for (let w = 0; w < out.length; w++) {
    const end = Math.min(pcm.length, (w + 1) * step);
    let sum = 0;
    for (let i = w * step; i < end; i++) {
      const v = pcm[i] as number;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / (end - w * step));
    out[w] = rms === 0 ? FLOOR_DB : Math.max(FLOOR_DB, 20 * Math.log10(rms / FULL_SCALE));
  }
  return out;
}

/**
 * The centre of the quietest window touching [fromUs, toUs], clamped to that span. On a tie the
 * window farthest from the word wins: the earliest for a region's start (`early`), the latest for
 * its end (`late`), so flat room tone keeps the whole pad.
 */
export function quietestPoint(
  env: Float64Array,
  windowUs: number,
  fromUs: number,
  toUs: number,
  prefer: "early" | "late",
): number {
  const from = Math.max(0, fromUs);
  const first = Math.floor(from / windowUs);
  const last = Math.min(env.length - 1, Math.floor(toUs / windowUs));
  if (last < first) return prefer === "early" ? from : toUs;
  let best = first;
  for (let i = first + 1; i <= last; i++) {
    const v = env[i] as number;
    const b = env[best] as number;
    if (v < b || (prefer === "late" && v === b)) best = i;
  }
  return Math.min(toUs, Math.max(from, best * windowUs + windowUs / 2));
}
