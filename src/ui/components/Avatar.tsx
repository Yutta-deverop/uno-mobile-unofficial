const AVATAR_TONES = ['red', 'blue', 'yellow', 'green'] as const;

function toneFor(name: string): (typeof AVATAR_TONES)[number] {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) % 9973;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

export interface AvatarProps {
  name: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  muted?: boolean;
}

/** Initial + deterministic colour, e.g. "ゆ" on a red clay disc. */
export function Avatar({ name, size = 'md', className = '', muted = false }: AvatarProps) {
  const initial = (name.trim()[0] ?? '?').toUpperCase();
  const tone = toneFor(name || '?');
  return (
    <span
      className={`avatar avatar--${size} avatar--${tone} ${muted ? 'avatar--muted' : ''} ${className}`.trim()}
      aria-hidden="true"
    >
      {initial}
    </span>
  );
}
