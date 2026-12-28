import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Input, Label } from '@smo/ui';
import { checkIndianMobile } from '@smo/shared/phone';
import { cn } from '@smo/ui/lib/utils';
import { links } from '../data/site';
import { sendLead } from '../lib/api';
import { Button } from '../components/action';
import { SectionHeading } from '../components/section-heading';
import { usePageMeta } from '../lib/use-page-meta';

const STORE_COUNTS = ['1', '2–5', '6–15', '16+'];
// What people came for: a trial, or (from the Android page, ?about=android) the staff app
const TRIAL = {
  title: 'Start your free trial',
  body: 'Tell us where to reach you. We contact you within one working day, create your account and help you put the menu in.',
  points: ['14 days free, with every feature on', 'No card needed'],
  button: 'Ask for my trial',
  message: '',
};
const ANDROID = {
  title: 'Get the Android app',
  body: 'Tell us where to reach you. We contact you within one working day, send you the app and help you install it.',
  points: ['Free with your Scan My Order account', 'No account yet? We set one up, free for 14 days'],
  button: 'Ask for the app',
  message: 'I’d like the Android app for my staff.',
};

const EMPTY = { restaurant: '', name: '', phone: '', city: '', email: '', stores: '1', message: '', website: '' };

const FIELDS = [
  { key: 'restaurant', label: 'Restaurant name', autoComplete: 'organization', missing: 'Enter your restaurant’s name' },
  { key: 'name', label: 'Your name', autoComplete: 'name', missing: 'Enter your name' },
  { key: 'phone', label: 'Mobile number', type: 'tel', inputMode: 'tel', autoComplete: 'tel' },
  { key: 'city', label: 'City', autoComplete: 'address-level2', missing: 'Enter your city' },
  { key: 'email', label: 'Email (optional)', type: 'email', autoComplete: 'email' },
];

function validate(values) {
  const errors = {};
  for (const { key, missing } of FIELDS) if (missing && !values[key].trim()) errors[key] = missing;
  const phone = checkIndianMobile(values.phone, "We'll use it to contact you.");
  if (phone.error) errors.phone = phone.error;
  if (values.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) errors.email = 'Check the email address';
  return errors;
}

const boxClass = 'w-full rounded-[8px] border border-input bg-background px-3 text-base shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const linkClass = 'font-medium underline underline-offset-4';
const EmailLink = () => <a href={`mailto:${links.contactEmail}`} className={linkClass}>{links.contactEmail}</a>;

function Sent({ name }) {
  const heading = useRef(null);
  useEffect(() => { heading.current?.focus(); }, []);
  return (
    <div className="rounded-2xl border border-border bg-card p-6 sm:p-8">
      <h2 ref={heading} tabIndex={-1} className="font-elsie text-3xl outline-none">Thank you, {name}.</h2>
      <p className="mt-3 text-pretty text-muted-foreground">We have your details and will contact you within one working day.</p>
      <p className="mt-4 text-pretty text-muted-foreground">Want to add something? Write to <EmailLink />.</p>
    </div>
  );
}

export default function ContactPage() {
  usePageMeta();
  const [search] = useSearchParams();
  // The page's file is written for the trial, so the other version comes in right after it opens
  const [about, setAbout] = useState(TRIAL);
  useEffect(() => {
    if (search.get('about') !== 'android') return;
    setAbout(ANDROID);
    setValues((v) => ({ ...v, message: v.message || ANDROID.message }));
  }, [search]);
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState('idle'); // idle | sending | sent
  const [problem, setProblem] = useState('');

  const update = (key) => (e) => {
    setValues((v) => ({ ...v, [key]: e.target.value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    if (status === 'sending') return;
    const found = validate(values);
    setErrors(found);
    setProblem('');
    const first = FIELDS.find((f) => found[f.key]);
    if (first) {
      document.getElementById(`field-${first.key}`)?.focus();
      return;
    }
    setStatus('sending');
    try {
      await sendLead(values);
      setStatus('sent');
    } catch (error) {
      setStatus('idle');
      // The server's own words help for a wrong field or too many tries; anything else is on our side
      setProblem([400, 429].includes(error.status) && error.message ? error.message : 'Your request was not sent. Try again, or reach us directly:');
    }
  };

  return (
    <section className="container mx-auto px-4 pb-20 pt-12 md:px-8 md:pb-28 md:pt-20">
      <div className="grid gap-10 lg:grid-cols-[1fr_1.25fr] lg:gap-20">
        <div>
          <SectionHeading as="h1" title={about.title} body={about.body} />
          <ul className="mt-6 space-y-2">
            {about.points.map((point) => <li key={point}>{point}</li>)}
          </ul>
          <p className="mt-8 text-muted-foreground">
            Rather write? <EmailLink />
            {links.whatsapp && <> or <a href={`https://wa.me/${links.whatsapp}`} target="_blank" rel="noreferrer" className={linkClass}>WhatsApp</a></>}
          </p>
        </div>

        {status === 'sent' ? <Sent name={values.name.trim()} /> : (
          <form onSubmit={onSubmit} noValidate className="rounded-2xl border border-border bg-card p-5 sm:p-8">
            <div className="grid gap-5 sm:grid-cols-2">
              {FIELDS.map(({ key, label, missing, ...input }) => (
                <div key={key} className={cn('grid content-start gap-2', key === 'restaurant' && 'sm:col-span-2')}>
                  <Label htmlFor={`field-${key}`}>{label}</Label>
                  <Input
                    id={`field-${key}`}
                    value={values[key]}
                    onChange={update(key)}
                    required={key !== 'email'}
                    aria-invalid={Boolean(errors[key])}
                    aria-describedby={errors[key] ? `error-${key}` : undefined}
                    className={cn(boxClass, 'h-12', errors[key] && 'border-destructive')}
                    {...input}
                  />
                  {errors[key] && <p id={`error-${key}`} className="text-sm text-red-700 dark:text-red-400">{errors[key]}</p>}
                </div>
              ))}

              <div className="grid content-start gap-2">
                <Label htmlFor="field-stores">Number of outlets</Label>
                <select id="field-stores" value={values.stores} onChange={update('stores')} className={cn(boxClass, 'h-12')}>
                  {STORE_COUNTS.map((c) => <option key={c} value={c} className="bg-background">{c}</option>)}
                </select>
              </div>

              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="field-message">Anything we should know? (optional)</Label>
                <textarea id="field-message" value={values.message} onChange={update('message')} maxLength={2000} rows={4} className={cn(boxClass, 'py-2.5')} />
              </div>
            </div>

            {/* For bots only: people never see or reach this field */}
            <div aria-hidden="true" className="absolute -left-[9999px]">
              <label>Website<input type="text" tabIndex={-1} autoComplete="off" value={values.website} onChange={update('website')} /></label>
            </div>

            <div role="alert">
              {problem && <p className="mt-5 rounded-[8px] border border-red-500/50 bg-red-500/10 p-3 text-sm">{problem} <EmailLink /></p>}
            </div>

            <Button type="submit" disabled={status === 'sending'} className="mt-6 w-full">
              {status === 'sending' ? 'Sending' : about.button}
            </Button>
            <p className="mt-3 text-center text-sm text-muted-foreground">
              We use these details only to contact you. <a href="/privacy" target="_blank" className="underline underline-offset-4">Privacy Policy</a>
            </p>
          </form>
        )}
      </div>
    </section>
  );
}
