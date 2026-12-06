import { useState } from 'react';
import { Search, UserPlus } from 'lucide-react';
import { Button } from '../shared';
import { orgApi, type ExistingUser, type OrgRole } from './invitationApi';

/** Add people who already have a LORIS account. No invitation code and no password is involved. */
export function ExistingUserAdd({ organisationId, organisationName, onAdded }: { organisationId: number; organisationName: string; onAdded: (message: string) => void }) {
  const [query, setQuery] = useState('');
  const [people, setPeople] = useState<ExistingUser[] | null>(null);
  const [roles, setRoles] = useState<Record<string, OrgRole>>({});
  const [searching, setSearching] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  async function search() {
    setSearching(true); setError('');
    try {
      const data = await orgApi<{ items: ExistingUser[] }>(organisationId, `/organisation/users/search?q=${encodeURIComponent(query.trim())}`);
      setPeople(data.items);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not search users.'); setPeople(null); }
    finally { setSearching(false); }
  }

  async function add(person: ExistingUser) {
    setBusyId(person.id); setError('');
    try {
      await orgApi(organisationId, '/organisation/members', { method: 'POST', body: JSON.stringify({ userId: person.id, role: roles[person.id] ?? 'end_user' }) });
      setPeople((current) => (current ?? []).filter((p) => p.id !== person.id));
      onAdded(`${person.fullName || person.email} was added to ${organisationName}.`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not add this user.'); }
    finally { setBusyId(null); }
  }

  return (
    <section className="space-y-5" aria-label="Add an existing user">
      <div>
        <h2 className="font-serif text-2xl text-deep">Add an existing user</h2>
        <p className="mt-1 max-w-xl text-sm text-muted">Search for someone who already has a LORIS account by email and add them to {organisationName} with a role. They are added straight away, with no invitation.</p>
      </div>

      <form className="flex max-w-xl gap-2" onSubmit={(e) => { e.preventDefault(); if (query.trim().length >= 3) void search(); }}>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by email address" aria-label="Search by email address" className="min-w-0 flex-1 rounded border border-line bg-white px-3 py-2.5" />
        <Button type="submit" leftIcon={<Search size={15} />} loading={searching} disabled={query.trim().length < 3}>Search</Button>
      </form>

      {error && <p role="alert" className="rounded border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}

      {people && (
        <div className="max-w-3xl divide-y divide-line overflow-hidden rounded-lg border border-line bg-white shadow-sm">
          {people.length === 0 && <p className="p-5 text-sm text-muted">No matching users who are not already members. Check the email address and try again.</p>}
          {people.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0"><p className="truncate font-semibold text-deep">{p.fullName || p.email}</p><p className="truncate text-sm text-muted">{p.email}</p></div>
              <div className="flex items-center gap-2">
                <select aria-label={`Role for ${p.email}`} className="rounded border border-line bg-white p-2 text-sm" value={roles[p.id] ?? 'end_user'} onChange={(e) => setRoles((r) => ({ ...r, [p.id]: e.target.value as OrgRole }))}>
                  <option value="end_user">Member</option><option value="admin">Organisation admin</option>
                </select>
                <Button size="sm" leftIcon={<UserPlus size={14} />} loading={busyId === p.id} disabled={busyId !== null} onClick={() => void add(p)}>Add</Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
