/**
 * Tiny WebAudio synth — no audio assets. All sounds are built from oscillators.
 * The AudioContext is created lazily on a user gesture so autoplay policies are
 * respected; event-driven sounds are silent until the first interaction.
 */

export type SoundName = 'click' | 'play' | 'draw' | 'uno' | 'win';

let soundEnabled = true;
let hapticsEnabled = true;
let context: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (context) {
    if (context.state === 'suspended') void context.resume();
    return context;
  }
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    context = new Ctor();
    return context;
  } catch {
    return null;
  }
}

function tone(
  ctx: AudioContext,
  frequency: number,
  duration: number,
  type: OscillatorType,
  gainValue: number,
  delay = 0,
): void {
  const start = ctx.currentTime + delay;
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainValue), start + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(gain);
  gain.connect(ctx.destination);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.02);
}

export function setSoundEnabled(enabled: boolean): void {
  soundEnabled = enabled;
}

export function setHapticsEnabled(enabled: boolean): void {
  hapticsEnabled = enabled;
}

export function playSound(name: SoundName): void {
  if (!soundEnabled) return;
  const ctx = getContext();
  if (!ctx) return;
  switch (name) {
    case 'click':
      tone(ctx, 520, 0.045, 'triangle', 0.035);
      break;
    case 'play':
      tone(ctx, 330, 0.08, 'triangle', 0.05);
      tone(ctx, 495, 0.1, 'triangle', 0.04, 0.055);
      break;
    case 'draw':
      tone(ctx, 240, 0.06, 'sine', 0.04);
      tone(ctx, 310, 0.06, 'sine', 0.035, 0.05);
      break;
    case 'uno':
      tone(ctx, 523, 0.1, 'square', 0.035);
      tone(ctx, 659, 0.1, 'square', 0.035, 0.09);
      tone(ctx, 784, 0.16, 'square', 0.035, 0.18);
      break;
    case 'win':
      tone(ctx, 392, 0.12, 'triangle', 0.05);
      tone(ctx, 523, 0.12, 'triangle', 0.05, 0.11);
      tone(ctx, 659, 0.12, 'triangle', 0.05, 0.22);
      tone(ctx, 784, 0.28, 'triangle', 0.055, 0.33);
      break;
    default:
      break;
  }
}

/** Very short haptic pulse (browser max 15ms per spec/requirement). */
export function vibrate(duration = 10): void {
  if (!hapticsEnabled) return;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(Math.min(15, Math.max(1, Math.round(duration))));
    }
  } catch {
    // unsupported / denied
  }
}
