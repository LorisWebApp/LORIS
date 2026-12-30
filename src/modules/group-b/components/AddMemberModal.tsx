import { useState } from 'react';
import { Copy, Eye, EyeOff, RefreshCw } from 'lucide-react';
import { Button, Modal } from '../shared';
import { copyText, orgApi, type OrgRole } from './invitationApi';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A random temporary password that avoids look-alike characters. */
function generatePassword(length = 12): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const values = new Uint32Array(length);
  crypto.getRandomValues(values);
  return Array.from(values, (v) => chars[v % chars.length]).join('');
}

interface AddMemberModalProps {
  open: boolean;
  organisationId: number;
  organisationName: string;
  onClose: () => void;
  onCreated: (message: string) => void;
}

/** Lets an organisation admin create a new account and add it straight to the organisation. */
export function AddMemberModal({ open, organisationId, organisationName, onClose, onCreated }: AddMemberModalProps) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<OrgRole>('end_user');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const valid = fullName.trim().length >= 2 && EMAIL_PATTERN.test(email.trim()) && password.length >= 8;

  function reset() {
    setFullName(''); setEmail(''); setPassword(''); setRole('end_user');
    setShowPassword(false); setError(''); setCopied(false);
  }

  function close() {
    if (busy) return;
    reset();
    onClose();
  }

  async function submit() {
    setBusy(true); setError('');
    try {
      await orgApi(organisationId, '/organisation/members/create', {
        method: 'POST',
        body: JSON.stringify({ fullName: fullName.trim(), email: email.trim(), password, role }),
      });
      const label = fullName.trim() || email.trim();
      reset();
      onCreated(`${label} was added to ${organisationName}. Share their temporary password with them directly.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create this member.');
    } finally { setBusy(false); }
  }

  async function copyPassword() {
    if (await copyText(password)) { setCopied(true); window.setTimeout(() => setCopied(false), 2000); }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      dismissible={!busy}
      title="Add a member"
      description={`Create an account for someone and add them to ${organisationName} straight away.`}
      actions={<><Button variant="text" onClick={close} disabled={busy}>Cancel</Button><Button loading={busy} disabled={!valid} onClick={() => void submit()}>Add member</Button></>}
    >
      <div className="space-y-4">
        {error && <p role="alert" className="rounded border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}

        <label className="block text-sm font-medium text-deep">Full name
          <input className="mt-2 block w-full rounded border border-line p-3" type="text" autoComplete="off" maxLength={120} value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </label>

        <label className="block text-sm font-medium text-deep">Email address
          <input className="mt-2 block w-full rounded border border-line p-3" type="email" autoComplete="off" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>

        <div>
          <label htmlFor="add-member-password" className="block text-sm font-medium text-deep">Temporary password</label>
          <div className="mt-2 flex gap-2">
            <input id="add-member-password" className="min-w-0 flex-1 rounded border border-line p-3" type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} maxLength={72} value={password} onChange={(e) => setPassword(e.target.value)} />
            <Button variant="outline" size="sm" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((v) => !v)}>{showPassword ? <EyeOff size={15} aria-hidden /> : <Eye size={15} aria-hidden />}</Button>
            <Button variant="outline" size="sm" leftIcon={<RefreshCw size={14} aria-hidden />} onClick={() => { setPassword(generatePassword()); setShowPassword(true); setCopied(false); }}>Generate</Button>
            <Button variant="outline" size="sm" leftIcon={<Copy size={14} aria-hidden />} disabled={!password} onClick={() => void copyPassword()}>{copied ? 'Copied' : 'Copy'}</Button>
          </div>
          <p className="mt-2 text-xs text-muted">At least 8 characters. Give it to the person yourself; it is not emailed, and they should change it after signing in.</p>
        </div>

        <label className="block text-sm font-medium text-deep">Role
          <select className="mt-2 block w-full rounded border border-line bg-white p-3" value={role} onChange={(e) => setRole(e.target.value as OrgRole)}>
            <option value="end_user">Member</option><option value="admin">Organisation admin</option>
          </select>
        </label>
      </div>
    </Modal>
  );
}
