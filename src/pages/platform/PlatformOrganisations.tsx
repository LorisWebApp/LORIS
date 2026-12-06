import { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, Library, Mail, MapPin, RefreshCw, Users } from 'lucide-react';
import { supabase } from '../../services/supabase';
import { SearchBar, Button } from '../../modules/group-b/shared';

type Organisation = Record<string, unknown> & { id: number };
type Counts = { members: number; admins: number; materials: number };
type SortKey = 'newest' | 'name' | 'members';

const text = (value: unknown) => String(value ?? '').trim();
const nameOf = (o: Organisation) => text(o['organisation name']) || `Organisation ${o.id}`;
const locationOf = (o: Organisation) => [o['city/town'], o['province/state'], o.country].map(text).filter(Boolean).join(', ');

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: number | string }) {
  return (
    <div className="flex items-center gap-4 rounded-xl border border-line bg-white p-5 shadow-sm">
      <span className="grid size-11 place-items-center rounded-lg bg-mint text-brand-text">{icon}</span>
      <div><p className="text-sm text-muted">{label}</p><p className="text-3xl font-semibold tabular-nums text-deep">{value}</p></div>
    </div>
  );
}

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

  return (
    <div className="mx-auto max-w-[1500px] space-y-6 p-6 lg:p-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[.16em] text-brand">Platform management</p>
          <h1 className="mt-2 text-4xl font-semibold text-deep">Organisations</h1>
          <p className="mt-2 text-muted">Approved organisations on LORIS. New applications are reviewed under Requests.</p>
        </div>
        <Button variant="outline" leftIcon={<RefreshCw size={16} />} onClick={() => void load()} loading={loading}>Refresh</Button>
      </header>

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat icon={<Building2 size={20} />} label="Organisations" value={loading ? '—' : rows.length} />
        <Stat icon={<Users size={20} />} label="Active members" value={loading ? '—' : totalMembers} />
        <Stat icon={<Library size={20} />} label="Materials" value={loading ? '—' : totalMaterials} />
      </div>

      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="w-full md:max-w-md"><SearchBar placeholder="Search by name, email, type or location" value={query} onChange={setQuery} /></div>
        <select aria-label="Filter by type" value={type} onChange={(e) => setType(e.target.value)} className="rounded-lg border border-line bg-white px-3 py-2 text-sm">
          <option value="all">All types</option>{types.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select aria-label="Sort organisations" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className="rounded-lg border border-line bg-white px-3 py-2 text-sm">
          <option value="newest">Newest first</option><option value="name">Name A–Z</option><option value="members">Most members</option>
        </select>
        <p className="text-sm text-muted md:ml-auto">{loading ? 'Loading…' : `Showing ${shown.length} of ${rows.length}`}</p>
      </div>

      {error && <div role="alert" className="rounded-lg border border-rose-text/30 bg-rose-bg p-4 text-rose-text">{error}</div>}

      {loading ? <p className="rounded-xl border border-line bg-white p-6 text-muted">Loading organisations…</p>
        : shown.length === 0 ? <p className="rounded-xl border border-line bg-white p-6 text-muted">{rows.length ? 'No organisations match your search.' : 'No organisations have been approved yet.'}</p>
        : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((o) => {
            const c = counts[o.id] ?? { members: 0, admins: 0, materials: 0 };
            return (
              <article key={o.id} className="flex flex-col rounded-xl border border-line bg-white p-5 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="min-w-0 break-words text-xl font-semibold text-deep">{nameOf(o)}</h2>
                  {text(o.type) && <span className="shrink-0 rounded-full bg-mint px-3 py-1 text-xs font-semibold text-brand-text">{text(o.type)}</span>}
                </div>
                <div className="mt-3 space-y-1.5 text-sm text-muted">
                  {text(o.email) && <p className="flex items-center gap-2 break-all"><Mail size={15} className="shrink-0" />{text(o.email)}</p>}
                  {locationOf(o) && <p className="flex items-center gap-2"><MapPin size={15} className="shrink-0" />{locationOf(o)}</p>}
                </div>
                <dl className="mt-5 grid grid-cols-3 gap-2 border-t border-line pt-4 text-center">
                  <div><dd className="text-2xl font-semibold tabular-nums text-deep">{c.members}</dd><dt className="text-xs text-muted">Members</dt></div>
                  <div><dd className="text-2xl font-semibold tabular-nums text-deep">{c.admins}</dd><dt className="text-xs text-muted">Admins</dt></div>
                  <div><dd className="text-2xl font-semibold tabular-nums text-deep">{c.materials}</dd><dt className="text-xs text-muted">Materials</dt></div>
                </dl>
              </article>
            );
          })}
        </div>}
    </div>
  );
}
