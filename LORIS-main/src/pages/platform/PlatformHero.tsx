import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

export type HeroStat = { label: string; value: ReactNode; icon: ReactNode };

/** Deep-green header band used by the platform-manager pages, with the key figures set into it. */
export function PlatformHero({ title, description, actions, stats, eyebrow }: {
  title: string;
  description: string;
  actions?: ReactNode;
  stats?: HeroStat[];
  /** When given, replaces the breadcrumb with a short line above the title. */
  eyebrow?: string;
}) {
  return (
    <div
      className="relative overflow-hidden bg-deep text-white"
      style={{
        backgroundImage:
          'radial-gradient(ellipse 60% 120% at 92% -30%, rgba(11,122,99,.65), transparent 70%), repeating-linear-gradient(90deg, rgba(176,239,229,.05) 0 1px, transparent 1px 34px)',
      }}
    >
      <div className="mx-auto max-w-[1500px] px-6 pb-9 pt-8 lg:px-10 lg:pb-11 lg:pt-10">
        {eyebrow ? (
          <p className="text-sm text-badge/80">{eyebrow}</p>
        ) : (
          <nav aria-label="Breadcrumb" className="text-sm text-badge/80">
            <Link to="/platform" className="underline-offset-4 hover:underline">Platform management</Link>
            <span aria-hidden="true" className="mx-2 text-badge/40">/</span>
            <span className="text-white/90">{title}</span>
          </nav>
        )}
        <div className="mt-4 flex flex-wrap items-end justify-between gap-5">
          <div className="min-w-0">
            <h1 className="text-4xl font-semibold leading-tight md:text-5xl">{title}</h1>
            <p className="mt-3 max-w-2xl text-lg leading-relaxed text-white/75">{description}</p>
          </div>
          {actions}
        </div>
        {stats && stats.length > 0 && <div className="mt-8 grid gap-4 sm:grid-cols-3">
          {stats.map((stat) => (
            <div key={stat.label} className="flex items-center gap-4 rounded-xl bg-white/[.07] p-5 ring-1 ring-white/15">
              <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-badge text-ink">{stat.icon}</span>
              <div>
                <p className="text-sm text-white/70">{stat.label}</p>
                <p className="text-4xl font-semibold tabular-nums text-badge">{stat.value}</p>
              </div>
            </div>
          ))}
        </div>}
      </div>
    </div>
  );
}

/** Two-letter monogram from a name. */
export function initials(name: string): string {
  const words = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  return (words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[1][0]).toUpperCase();
}

export type Tone = { spine: string; chipBg: string; chipText: string };

const TONES: Record<string, Tone> = {
  university: { spine: '#0b7a63', chipBg: '#d3f0e8', chipText: '#0f5a50' },
  library: { spine: '#2b6f9e', chipBg: '#dbeaf5', chipText: '#1d4f73' },
  company: { spine: '#b7791f', chipBg: '#f6e8cc', chipText: '#7a4f0f' },
  school: { spine: '#b4553a', chipBg: '#f8e0d8', chipText: '#7c3522' },
  other: { spine: '#7b6aa8', chipBg: '#e7e2f3', chipText: '#4e4274' },
};
const FALLBACKS = Object.values(TONES);

/** A stable colour for an organisation type, so each kind of organisation is recognisable at a glance. */
export function typeTone(type: string): Tone {
  const key = type.toLowerCase();
  for (const name of Object.keys(TONES)) if (key.includes(name)) return TONES[name];
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return FALLBACKS[hash % FALLBACKS.length];
}

/** Request status colours: the spine, plus badge classes. */
export const STATUS_TONE = {
  pending: { spine: '#d99a2b', badge: 'bg-amber-100 text-amber-800' },
  approved: { spine: '#0b7a63', badge: 'bg-emerald-100 text-emerald-800' },
  rejected: { spine: '#b4232a', badge: 'bg-rose-bg text-rose-text' },
} as const;
