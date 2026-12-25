const unavailable = () => new Error(
  'FFmpeg is not available in the browser. Convert MP4/AAC audio to WAV, MP3, or Ogg before compiling.',
);

// audio.ts probes the result rather than catching a synchronous throw. Keep
// that contract so its existing diagnostic remains intact.
export function spawnSync() {
  return {error: unavailable(), status: null, stderr: ''};
}
export function spawn() {
  throw unavailable();
}
export function execFileSync() {
  throw unavailable();
}
export function execSync() {
  throw unavailable();
}
