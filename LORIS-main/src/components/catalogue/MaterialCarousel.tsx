import { Link } from 'react-router-dom';
import { BookOpenText } from 'lucide-react';

export interface CarouselMaterial {
  id: string;
  title: string;
  author?: string | null;
  image_url?: string | null;
  /** Category name to show on the card. */
  category?: string | null;
}

const GRADIENTS = [
  ['#0b7a63', '#092f2c'],
  ['#1f6f78', '#05201e'],
  ['#2f8f83', '#0f3d38'],
  ['#4aa595', '#0b3b36'],
];

function Cover({ item, index }: { item: CarouselMaterial; index: number }) {
  if (item.image_url) {
    return <img src={item.image_url} alt={`Cover of ${item.title}`} loading="lazy" draggable={false} className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />;
  }
  const [from, to] = GRADIENTS[index % GRADIENTS.length];
  return (
    <div className="flex h-full w-full flex-col justify-between p-4 text-white" style={{ background: `linear-gradient(155deg, ${from}, ${to})` }}>
      <p className="line-clamp-4 font-serif text-lg leading-tight">{item.title}</p>
      <BookOpenText size={28} strokeWidth={1.2} className="text-white/40" />
    </div>
  );
}

const CSS = `
@keyframes loris-marquee{from{transform:translateX(0)}to{transform:translateX(-50%)}}
@keyframes loris-float{0%,100%{transform:translateY(0) rotate(var(--r))}50%{transform:translateY(-14px) rotate(calc(var(--r)*-1))}}
.loris-mask{-webkit-mask-image:linear-gradient(90deg,transparent,#000 7%,#000 93%,transparent);mask-image:linear-gradient(90deg,transparent,#000 7%,#000 93%,transparent);perspective:1200px}
.loris-track{animation:loris-marquee var(--dur) linear infinite;width:max-content}
.loris-mask:hover .loris-track,.loris-mask:focus-within .loris-track{animation-play-state:paused}
.loris-float{animation:loris-float 5s ease-in-out infinite;animation-delay:var(--d)}
.loris-book{transform-style:preserve-3d;transition:transform .45s cubic-bezier(.2,.8,.2,1),box-shadow .45s}
.loris-book:hover{transform:translateY(-12px) rotateY(-10deg) scale(1.05)}
.loris-float:hover{animation-play-state:paused}
@media (prefers-reduced-motion:reduce){.loris-float{animation:none}}
`;

/**
 * Auto-moving marquee of materials. Drifts continuously, each book gently floats, and everything pauses on
 * hover/focus so cards stay clickable. `reverse` flips direction (handy when stacking two carousels).
 */
export function MaterialCarousel({
  eyebrow,
  title,
  items,
  loading = false,
  seeAllTo,
  reverse = false,
}: {
  eyebrow?: string;
  title: string;
  items: CarouselMaterial[] | null;
  loading?: boolean;
  seeAllTo?: string;
  reverse?: boolean;
}) {
  // Repeat the list until a "set" is wide enough, then render the set twice for a seamless loop.
  const base = items ?? [];
  const reps = base.length ? Math.max(1, Math.ceil(8 / base.length)) : 0;
  const set = Array.from({ length: reps }, () => base).flat();
  const duration = Math.max(24, set.length * 3.5);

  return (
    <section aria-label={title}>
      <style>{CSS}</style>
      <div className="flex items-end justify-between gap-4">
        <div>
          {eyebrow && <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-brand">{eyebrow}</p>}
          <h3 className="mt-2 font-serif text-3xl sm:text-4xl">{title}</h3>
        </div>
        {seeAllTo && <Link to={seeAllTo} className="font-semibold text-brand no-underline hover:underline">See all</Link>}
      </div>

      <div className="loris-mask -mx-5 mt-6 overflow-hidden px-5 py-6 lg:-mx-8 lg:px-8">
        {(loading || items === null) ? (
          <div className="flex gap-6">
            {[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-[330px] w-[200px] shrink-0 animate-pulse rounded-2xl border border-line bg-white sm:w-[220px]" />)}
          </div>
        ) : (
          <ul
            className="loris-track flex gap-6"
            style={{ ['--dur' as string]: `${duration}s`, animationDirection: reverse ? 'reverse' : 'normal' }}
            aria-label={title}
          >
            {[...set, ...set].map((item, i) => {
              const dup = i >= set.length;
              return (
                <li key={`${item.id}-${i}`} aria-hidden={dup || undefined} className="loris-float w-[220px] shrink-0 sm:w-[250px]" style={{ ['--r' as string]: `${i % 2 ? 1.2 : -1.2}deg`, ['--d' as string]: `${(i % 5) * -1}s` }}>
                  <Link
                    to={`/material/${item.id}`}
                    tabIndex={dup ? -1 : 0}
                    className="loris-book group block overflow-hidden rounded-2xl ring-1 ring-black/5 border border-line bg-white text-inherit no-underline shadow-[0_10px_30px_-12px_rgba(9,47,44,0.35)] transition-shadow hover:shadow-[0_24px_50px_-16px_rgba(9,47,44,0.45)]"
                   
                  >
                    <div className="relative aspect-[3/4] overflow-hidden">
                      <Cover item={item} index={i} />
                      <span className="pointer-events-none absolute inset-y-0 left-0 w-3 bg-gradient-to-r from-black/25 to-transparent" />
                    </div>
                    <div className="p-4">
                      <h4 className="line-clamp-2 font-serif text-lg leading-snug">{item.title}</h4>
                      <p className="mt-1 line-clamp-1 text-sm text-muted">{item.author || 'Unknown author'}</p>
                      <p className="mt-2 line-clamp-1 text-[11px] font-bold uppercase tracking-[0.14em] text-brand">{item.category || 'General'}</p>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
