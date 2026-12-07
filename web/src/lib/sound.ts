// Optional interface sound: a short synthesized tick. Off by default, never autoplays, toggled by the user.
const KEY = "skyline-sound";
let ctx: AudioContext | null = null;

export function soundOn(): boolean {
  return window.localStorage.getItem(KEY) === "1";
}

export function setSound(on: boolean): void {
  window.localStorage.setItem(KEY, on ? "1" : "0");
}

export function tick(): void {
  if (!soundOn()) return;
  const AC = window.AudioContext;
  if (!AC) return;
  ctx ??= new AC();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "square";
  osc.frequency.value = 1800;
  gain.gain.value = 0.03;
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.05);
  osc.connect(gain).connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.06);
}