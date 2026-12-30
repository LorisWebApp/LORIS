import { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, Library, Mail, MapPin, RefreshCw, Users } from 'lucide-react';
import { supabase } from '../../services/supabase';
import { SearchBar, Button } from '../../modules/group-b/shared';
import { PlatformHero, initials, typeTone } from './PlatformHero';

type Organisation = Record<string, unknown> & { id: number };
type Counts = { members: number; admins: number; materials: number };
type SortKey = 'newest' | 'name' | 'members';

const text = (value: unknown) => String(value ?? '').trim();
const nameOf = (o: Organisation) => text(o['organisation name']) || `Organisation ${o.id}`;
const locationOf = (o: Organisation) => [o['city/town'], o['province/state'], o.country].map(text).filter(Boolean).join(', ');

/** Platform Manager: approved organisations with their size at a glance. Approval itself happens in Requests. */
export default function PlatformOrganisations() {
  const [rows, setRows] = useState<Organisation[]>([]);
  const [counts, setCounts] = useState<Record<number, Counts>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [type, setType] = useState('all');
  const [sort, setSort] = useState<SortKey>('newest');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    const { data, error: e } = await supabase.from('Organisation').select('*').order('id', { ascending: false });
    if (e) { setError(`Could not load organisations: ${e.message}`); setLoading(false); return; }
    setRows((data ?? []) as Organisation[]);

    // Member and material totals are best-effort: the list still works if they cannot be read.
    const next: Record<number, Counts> = {};
    const bump = (id: number, key: keyof Counts) => { next[id] = next[id] ?? { members: 0, admins: 0, materials: 0 }; next[id][key] += 1; };
    const [members, materials] = await Promise.all([
      supabase.from('Memberships').select('organisation_id, role').eq('status', 'active').range(0, 9999),
      supabase.from('materials').select('organisation_id').not('organisation_id', 'is', null).range(0, 9999),
    ]);
    (members.data ?? []).forEach((m) => { const id = Number(m.organisation_id); bump(id, 'members'); if (m.role === 'admin') bump(id, 'admins'); });
    (materials.data ?? []).forEach((m) => bump(Number(m.organisation_id), 'materials'));
    setCounts(next);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const types = useMemo(() => [...new Set(rows.map((o) => text(o.type)).filter(Boolean))].sort(), [rows]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = rows.filter((o) => (type === 'all' || text(o.type) === type)
      && (!q || [nameOf(o), o.email, o.type, locationOf(o)].some((v) => text(v).toLowerCase().includes(q))));
    if (sort === 'name') list.sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    if (sort === 'members') list.sort((a, b) => (counts[b.id]?.members ?? 0) - (counts[a.id]?.members ?? 0));
    return list;
  }, [rows, query, type, sort, counts]);

  const totalMembers = Object.values(counts).reduce((sum, c) => sum + c.members, 0);
  const totalMaterials = Object.values(counts).reduce((sum, c) => sum + c.materials, 0);

  const selectClass = 'rounded-lg border border-line bg-mint-soft px-3 py-2.5 text-sm text-deep';

  return (
    <div className="min-h-screen bg-mint pb-16">
      <PlatformHero
        title="Organisations"
        description="Approved organisations on LORIS. New applications are reviewed under Requests."
        actions={<Button variant="outline" tone="inverse" leftIcon={<RefreshCw size={16} />} onClick={() => void load()} loading={loading}>Refresh</Button>}
        stats={[
          { icon: <Building2 size={22} />, label: 'Organisations', value: loading ? '—' : rows.length },
          { icon: <Users size={22} />, label: 'Active members', value: loading ? '—' : totalMembers },
          { icon: <Library size={22} />, label: 'Materials', value: loading ? '—' : totalMaterials },
        ]}
      />

      <main className="mx-auto max-w-[1500px] space-y-6 px-6 py-8 lg:px-10">
        <div className="flex flex-col gap-3 rounded-xl border border-line bg-white p-3 shadow-sm md:flex-row md:items-center">
          <div className="w-full md:max-w-md"><SearchBar placeholder="Search by name, email, type or location" value={query} onChange={setQuery} /></div>
          <select aria-label="Filter by type" value={type} onChange={(e) => setType(e.target.value)} className={selectClass}>
            <option value="all">All types</option>{types.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <select aria-label="Sort organisations" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className={selectClass}>
            <option value="newest">Newest first</option><option value="name">Name A–Z</option><option value="members">Most members</option>
          </select>
          <p className="text-sm text-muted md:ml-auto md:pr-2">{loading ? 'Loading…' : `Showing ${shown.length} of ${rows.length}`}</p>
        </div>

        {error && <div role="alert" className="rounded-lg border border-rose-text/30 bg-rose-bg p-4 text-rose-text">{error}</div>}

        {loading ? <p className="rounded-xl border border-line bg-white p-6 text-muted">Loading organisations…</p>
          : shown.length === 0 ? <p className="rounded-xl border border-line bg-white p-6 text-muted">{rows.length ? 'No organisations match your search.' : 'No organisations have been approved yet.'}</p>
          : <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {shown.map((o) => {
              const c = counts[o.id] ?? { members: 0, admins: 0, materials: 0 };
              const tone = typeTone(text(o.type));
              return (
                <article key={o.id} className="relative flex flex-col overflow-hidden rounded-xl border border-line bg-white shadow-sm">
                  <span aria-hidden="true" className="absolute inset-y-0 left-0 w-2" style={{ backgroundColor: tone.spine }} />
                  <div className="flex-1 p-5 pl-7">
                    <div className="flex items-start gap-4">
                      <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-lg text-lg font-semibold text-white" style={{ backgroundColor: tone.spine }}>{initials(nameOf(o))}</span>
                      <div className="min-w-0 flex-1">
                        <h2 className="break-words text-xl font-semibold leading-snug text-deep">{nameOf(o)}</h2>
                        {text(o.type) && <span className="mt-1.5 inline-block rounded-full px-3 py-0.5 text-xs font-semibold" style={{ backgroundColor: tone.chipBg, color: tone.chipText }}>{text(o.type)}</span>}
                      </div>
                    </div>
                    <div className="mt-4 space-y-1.5 text-sm text-ink/80">
                      {text(o.email) && <p className="flex items-center gap-2 break-all"><Mail size={15} className="shrink-0 text-muted" />{text(o.email)}</p>}
                      {locationOf(o) && <p className="flex items-center gap-2"><MapPin size={15} className="shrink-0 text-muted" />{locationOf(o)}</p>}
                    </div>
                  </div>
                  <dl className="grid grid-cols-3 divide-x divide-line border-t border-line bg-mint-soft pl-2 text-center">
                    {([['Members', c.members], ['Admins', c.admins], ['Materials', c.materials]] as const).map(([label, value]) => (
                      <div key={label} className="py-3">
                        <dd className="text-2xl font-semibold tabular-nums text-brand-text">{value}</dd>
                        <dt className="text-xs text-muted">{label}</dt>
                      </div>
                    ))}
                  </dl>
                </article>
              );
            })}
          </div>}
      </main>
    </div>
  );
}
