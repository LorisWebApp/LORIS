import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpenText, ChevronLeft, ChevronRight } from 'lucide-react';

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

/**
 * Horizontally scrollable row of materials (cover, title, author, category). Touch/trackpad scrolling works
 * everywhere; the arrow buttons appear on wider screens. Each card opens the material's details page.
 */
export function MaterialCarousel({
  eyebrow,
  title,
  items,
  loading = false,
  seeAllTo,
}: {
  eyebrow?: string;
  title: string;
  items: CarouselMaterial[] | null;
  loading?: boolean;
  seeAllTo?: string;
}) {
  const trackRef = useRef<HTMLUListElement>(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);

  const update = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setCanPrev(el.scrollLeft > 4);
    setCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    update();
    const el = trackRef.current;
    window.addEventListener('resize', update);
    el?.addEventListener('scroll', update, { passive: true });
    return () => { window.removeEventListener('resize', update); el?.removeEventListener('scroll', update); };
  }, [update, items]);

  const scrollByPage = (direction: 1 | -1) => {
    const el = trackRef.current;
    if (el) el.scrollBy({ left: direction * el.clientWidth * 0.85, behavior: 'smooth' });
  };

  const arrow = 'hidden size-10 items-center justify-center rounded-full border border-line bg-white text-deep shadow-sm transition hover:bg-mint disabled:cursor-default disabled:opacity-30 md:inline-flex';

  return (
    <section aria-label={title}>
      <div className="flex items-end justify-between gap-4">
        <div>
          {eyebrow && <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-brand">{eyebrow}</p>}
          <h3 className="mt-2 font-serif text-3xl sm:text-4xl">{title}</h3>
        </div>
        <div className="flex items-center gap-2">
          {seeAllTo && <Link to={seeAllTo} className="mr-2 hidden font-semibold text-brand no-underline hover:underline sm:inline">See all</Link>}
          <button type="button" className={arrow} onClick={() => scrollByPage(-1)} disabled={!canPrev} aria-label={`Scroll ${title} left`}><ChevronLeft size={18} /></button>
          <button type="button" className={arrow} onClick={() => scrollByPage(1)} disabled={!canNext} aria-label={`Scroll ${title} right`}><ChevronRight size={18} /></button>
        </div>
      </div>

      <ul
        ref={trackRef}
        className="mt-6 flex snap-x snap-mandatory gap-5 overflow-x-auto scroll-smooth pb-4 [scrollbar-width:thin]"
        tabIndex={0}
        aria-label={`${title}, scroll horizontally`}
      >
        {(loading || items === null) && [0, 1, 2, 3, 4].map((i) => (
          <li key={i} className="h-[330px] w-[200px] shrink-0 animate-pulse rounded-2xl border border-line bg-white sm:w-[220px]" />
        ))}
        {items?.map((item, index) => (
          <li key={item.id} className="w-[200px] shrink-0 snap-start sm:w-[220px]">
            <Link
              to={`/material/${item.id}`}
              className="group block h-full overflow-hidden rounded-2xl border border-line bg-white text-inherit no-underline shadow-[0_2px_12px_rgba(9,47,44,0.05)] transition hover:-translate-y-1 hover:shadow-[0_18px_40px_-18px_rgba(9,47,44,0.25)]"
            >
              <div className="aspect-[3/4] overflow-hidden"><Cover item={item} index={index} /></div>
              <div className="p-4">
                <h4 className="line-clamp-2 font-serif text-lg leading-snug">{item.title}</h4>
                <p className="mt-1 line-clamp-1 text-sm text-muted">{item.author || 'Unknown author'}</p>
                <p className="mt-2 line-clamp-1 text-[11px] font-bold uppercase tracking-[0.14em] text-brand">{item.category || 'General'}</p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
