import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ComputerIcon, Copy01Icon, Download04Icon, Loading03Icon, Tick02Icon } from 'hugeicons-react';
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle } from '@smo/ui';
import { cn } from '@smo/ui/lib/utils';
import { links } from '../data/site';
import { getCode, getDownload, getMine, isSignedIn, signIn, signOut } from '../lib/windows-app';

const day = (value) => new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
const main = 'h-12 min-w-[180px] bg-yellow-400 px-7 text-base font-semibold text-zinc-950 hover:bg-yellow-300';
const Spin = () => <Loading03Icon className="animate-spin motion-reduce:animate-none" aria-hidden="true" />;
const Problem = ({ children }) => <p role="alert" className="max-w-md rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-800 dark:text-red-200">{children}</p>;

function Field({ label, ...props }) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <input {...props} className="mt-1.5 block h-11 w-full rounded-xl border border-input bg-background px-3.5 text-base font-normal outline-none focus-visible:ring-2 focus-visible:ring-yellow-500" />
    </label>
  );
}

function SignIn({ open, onClose, onDone }) {
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!form.get('email') || !form.get('password')) return setProblem('Enter your email and password.');
    setBusy(true);
    setProblem('');
    try { await signIn(form.get('email').trim(), form.get('password')); onDone(); } catch (error) { setProblem(error.message); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !busy) { setProblem(''); onClose(); } }}>
      <DialogContent className="max-w-[calc(100vw-2rem)] rounded-3xl p-7 sm:max-w-md sm:rounded-3xl">
        <DialogTitle className="text-2xl font-semibold tracking-tight">Sign in to install</DialogTitle>
        <DialogDescription>Use the owner’s email and password for Scan My Order.</DialogDescription>
        <form onSubmit={submit} noValidate className="mt-2 space-y-4">
          <Field label="Email" name="email" type="email" autoComplete="username" autoFocus />
          <Field label="Password" name="password" type="password" autoComplete="current-password" />
          {problem && <Problem>{problem}</Problem>}
          <Button type="submit" disabled={busy} className={cn(main, 'w-full')}>{busy ? <><Spin />Signing in</> : 'Sign in'}</Button>
        </form>
        <p className="text-sm text-muted-foreground">Use Google or a passkey? <a href={links.admin} className="underline underline-offset-4">Open your dashboard</a> and set a password first.</p>
      </DialogContent>
    </Dialog>
  );
}

function Code({ licence, onNew }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState('');
  const make = async (replace) => {
    setBusy(true);
    setProblem('');
    try { setCode((await getCode(replace)).code); setAsking(false); setCopied(false); if (replace) onNew(); } catch (error) { setProblem(error.message); if (error.code === 'SIGNED_OUT' || error.code === 'IN_USE') onNew(); } finally { setBusy(false); }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(code); setCopied(true); } catch { setProblem('Select the code and copy it by hand.'); } };

  if (code) return (
    <div>
      <p className="select-all break-words text-2xl font-semibold tracking-wide sm:text-[28px]">{code}</p>
      <p className="mt-2 text-sm text-muted-foreground">Type it in the app when it opens. It works on one PC, and we don’t show it again.</p>
      <Button variant="outline" className="mt-4 h-11" onClick={copy}>{copied ? <><Tick02Icon aria-hidden="true" />Copied</> : <><Copy01Icon aria-hidden="true" />Copy code</>}</Button>
      <span role="status" className="sr-only">{copied ? 'Copied' : ''}</span>
      {problem && <div className="mt-3"><Problem>{problem}</Problem></div>}
    </div>
  );
  if (licence?.stopped) return <p className="text-sm">This licence was stopped. <Link to="/contact" className="underline underline-offset-4">Contact us</Link> to start it again.</p>;
  if (licence?.active) return (
    <div>
      <p className="flex items-start gap-2.5"><ComputerIcon size={20} className="mt-0.5 shrink-0" aria-hidden="true" /><span>In use on <strong className="font-semibold">{licence.pc || 'your PC'}</strong></span></p>
      {asking ? (
        <div className="mt-4 rounded-2xl bg-muted p-4">
          <p className="text-sm">The old PC stops taking new orders at 4 in the morning. You can do this twice a year.</p>
          <div className="mt-4 flex flex-wrap gap-2"><Button variant="destructive" className="h-11" disabled={busy} onClick={() => make(true)}>{busy ? <><Spin />Making a new code</> : 'Stop the old PC'}</Button><Button variant="outline" className="h-11" disabled={busy} onClick={() => setAsking(false)}>Keep it</Button></div>
        </div>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">Changing PCs? On the old one, open This PC, Licence, then Move licence. If it is broken, <button type="button" onClick={() => setAsking(true)} className="underline underline-offset-4">get a new code</button>.</p>
      )}
      {problem && <div className="mt-3"><Problem>{problem}</Problem></div>}
    </div>
  );
  return (
    <div>
      <Button variant="outline" className="h-11" disabled={busy} onClick={() => make(false)}>{busy ? <><Spin />Making your code</> : 'Show my licence code'}</Button>
      {problem && <div className="mt-3"><Problem>{problem}</Problem></div>}
    </div>
  );
}

/** The store's install button and everything that follows it. `app` is null while there is nothing to download. */
export function WindowsInstall({ app }) {
  const [mine, setMine] = useState(null);
  const [state, setState] = useState(isSignedIn() ? 'checking' : 'visitor'); // visitor, checking, known, failed
  const [asking, setAsking] = useState(false);
  const [download, setDownload] = useState('idle'); // idle, busy, started
  const [problem, setProblem] = useState('');
  const onWindows = typeof navigator !== 'undefined' && /Windows/.test(navigator.userAgent);

  const look = useCallback(async () => {
    setProblem('');
    try { setMine(await getMine()); setState('known'); } catch (error) { setProblem(error.message); setState(isSignedIn() ? 'failed' : 'visitor'); }
  }, []);
  useEffect(() => { if (isSignedIn()) look(); }, [look]);

  const install = async () => {
    setDownload('busy');
    setProblem('');
    try {
      const { url } = await getDownload();
      if (!/^https?:\/\//.test(url)) throw new Error('The download is not ready right now. Try again in a few minutes.');
      window.location.assign(url);
      setDownload('started');
    } catch (error) {
      setDownload('idle');
      setProblem(error.message);
      if (error.code === 'SIGNED_OUT') { setMine(null); setState('visitor'); }
      if (error.code === 'NOT_PAID') look();
    }
  };
  const leave = () => { signOut(); setMine(null); setState('visitor'); setDownload('idle'); setProblem(''); };

  if (state !== 'known') return (
    <div className="space-y-4">
      {state === 'checking' ? <Button disabled className={main}><Spin />Checking your plan</Button>
        : state === 'failed' ? <div className="flex flex-wrap gap-2"><Button className={main} onClick={() => { setState('checking'); look(); }}>Try again</Button><Button variant="outline" className="h-12" onClick={leave}>Sign out</Button></div>
          : <Button className={main} onClick={() => setAsking(true)}>Install</Button>}
      {problem && <Problem>{problem}</Problem>}
      {state === 'visitor' && <p className="text-sm text-muted-foreground">Included with every paid plan. <Link to="/pricing" className="text-foreground underline underline-offset-4">See plans</Link></p>}
      <SignIn open={asking} onClose={() => setAsking(false)} onDone={() => { setAsking(false); setState('checking'); look(); }} />
    </div>
  );

  const who = <p className="text-sm text-muted-foreground">{mine.name}{mine.paid && mine.paidUntil && `, paid until ${day(mine.paidUntil)}`}. <button type="button" onClick={leave} className="underline underline-offset-4">Sign out</button></p>;
  if (!mine.paid) return (
    <div className="space-y-4">
      <Button asChild className={main}><a href={`${links.admin}/dashboard/subscriptions`}>Choose a plan</a></Button>
      <p className="max-w-md">The Windows app needs a paid plan. A free trial doesn’t include it.</p>
      {who}
    </div>
  );
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Button className={main} disabled={download === 'busy' || !app} onClick={install}>{download === 'busy' ? <><Spin />Getting your file</> : download === 'started' ? 'Download again' : <><Download04Icon aria-hidden="true" />Install</>}</Button>
        {!app && <span className="text-sm text-muted-foreground">The download is not ready yet. Come back soon.</span>}
        {app && !onWindows && <span className="max-w-[34ch] text-sm text-muted-foreground">Open this page on your Windows PC to install it there.</span>}
      </div>
      {problem && <Problem>{problem}</Problem>}
      <p role="status" className={cn('max-w-md text-sm', download !== 'started' && 'sr-only')}>{download === 'started' ? 'Your download has started. Open the file when it is ready.' : ''}</p>
      <section aria-labelledby="licence" className="max-w-lg border-t border-border pt-5">
        <h2 id="licence" className="mb-3 font-semibold">Your licence</h2>
        <Code key={mine.licence?.id || 'new'} licence={mine.licence} onNew={look} />
      </section>
      {who}
    </div>
  );
}
