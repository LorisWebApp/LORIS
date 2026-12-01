import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getOrganisationRequestFollowup, submitOrganisationRequestResponse } from '../../services/platform.service';

export default function OrganisationRequestResponse() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const [question, setQuestion] = useState('');
  const [response, setResponse] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    let active = true;
    if (!token) {
      setError('This reply link is missing or invalid. Please open the link from the LORIS email.');
      setLoading(false);
      return () => { active = false; };
    }
    getOrganisationRequestFollowup(token)
      .then((data) => { if (active) setQuestion(data.question); })
      .catch((loadError: unknown) => { if (active) setError(loadError instanceof Error ? loadError.message : 'Unable to open the reply form.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !response.trim() || sending) return;
    setSending(true);
    setError('');
    try {
      await submitOrganisationRequestResponse(token, response.trim());
      setSubmitted(true);
      window.history.replaceState({}, '', window.location.pathname);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Unable to send your response.');
    } finally {
      setSending(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#082F2A] px-4 py-12 text-white sm:px-6">
      <section className="mx-auto max-w-2xl rounded-xl border border-[#315C53] bg-[#123F38] p-6 shadow-xl sm:p-8">
        <p className="text-sm font-semibold uppercase tracking-[.16em] text-[#A8E6D4]">LORIS organisation registration</p>
        <h1 className="mt-3 text-3xl font-medium">Additional information</h1>
        {loading ? <p className="mt-6 text-[#B5CFC8]" role="status">Loading the question…</p> : submitted ? (
          <div className="mt-6 rounded-lg border border-[#315C53] bg-[#0B342E] p-5" role="status">
            <h2 className="text-xl font-medium text-[#B0EFE5]">Response sent</h2>
            <p className="mt-2 text-[#B5CFC8]">Thank you. Your response has been added to your registration request for the Platform Manager to review.</p>
          </div>
        ) : question ? (
          <>
            <div className="mt-6 rounded-lg border border-[#315C53] bg-[#0B342E] p-5">
              <h2 className="text-sm font-semibold text-[#A8E6D4]">Platform Manager’s question</h2>
              <p className="mt-2 whitespace-pre-wrap break-words">{question}</p>
            </div>
            <form className="mt-6 space-y-4" onSubmit={(event) => void handleSubmit(event)}>
              <label htmlFor="applicant-response" className="block text-sm font-medium">Your response
                <textarea id="applicant-response" value={response} onChange={(event) => setResponse(event.target.value)} maxLength={3000} rows={6} required className="mt-2 w-full rounded-lg border border-[#315C53] bg-[#0B342E] p-3 text-white placeholder:text-[#B5CFC8] focus:outline-none focus:ring-2 focus:ring-[#A8E6D4]" placeholder="Enter the requested information…" />
              </label>
              <p className="text-right text-xs text-[#B5CFC8]">{response.length}/3000</p>
              {error && <p role="alert" className="rounded-lg border border-[#F6C98B]/50 bg-[#50432D] p-3 text-[#F6C98B]">{error}</p>}
              <button type="submit" disabled={sending || !response.trim()} className="min-h-11 rounded-lg border border-[#B0EFE5] bg-[#B0EFE5] px-6 py-3 font-semibold text-[#082F2A] transition hover:bg-[#A8E6D4] disabled:cursor-wait disabled:opacity-60">{sending ? 'Sending…' : 'Send response'}</button>
            </form>
          </>
        ) : (
          <div className="mt-6 rounded-lg border border-[#F6C98B]/50 bg-[#50432D] p-5 text-[#F6C98B]" role="alert">
            {error || 'This reply link is no longer available.'}
          </div>
        )}
        <p className="mt-8 text-sm text-[#B5CFC8]">Questions? <Link to="/" className="font-semibold text-[#A8E6D4] underline underline-offset-4">Return to LORIS</Link></p>
      </section>
    </main>
  );
}
