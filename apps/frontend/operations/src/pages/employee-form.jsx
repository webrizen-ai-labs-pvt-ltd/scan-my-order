import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button, Input, Skeleton } from '@smo/ui';
import {
  ArrowLeft01Icon,
  Store01Icon,
  CashierIcon,
  Dish01Icon,
  Pot02Icon,
  Shield01Icon,
  Tick02Icon,
  ViewIcon,
  ViewOffIcon,
  SparklesIcon,
  Copy01Icon,
  AlertCircleIcon,
} from 'hugeicons-react';
import api from '../lib/api';
import { useAuthStore } from '../store/authStore';

/* Add employee and Edit employee: one plain page, top to bottom, with a save bar at the bottom. */

const ROLES = [
  { value: 'WAITER', label: 'Waiter / Captain', hint: 'Takes orders at tables', icon: Dish01Icon },
  { value: 'CASHIER', label: 'Cashier', hint: 'Billing and payments', icon: CashierIcon },
  { value: 'KITCHEN_STAFF', label: 'Kitchen', hint: 'Sees kitchen tickets', icon: Pot02Icon },
  { value: 'STORE_MANAGER', label: 'Store Manager', hint: 'Runs one store: menu, stock, staff', icon: Store01Icon },
  { value: 'TENANT_ADMIN', label: 'Owner / Admin', hint: 'Full access to all stores', icon: Shield01Icon },
];
const roleLabel = (value) => ROLES.find((r) => r.value === value)?.label || value;

const STATUSES = {
  ACTIVE: { label: 'Active', hint: 'Can sign in', dot: 'bg-emerald-500' },
  INVITED: { label: 'Invited', hint: 'Not signed in yet', dot: 'bg-amber-500' },
  SUSPENDED: { label: 'Suspended', hint: 'Blocked for now', dot: 'bg-orange-500' },
  DISABLED: { label: 'Disabled', hint: 'Account closed', dot: 'bg-zinc-400' },
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const FIELD = 'h-11 rounded-lg border border-zinc-300 bg-white text-sm hover:bg-white focus:border-amber-400 focus-visible:ring-2 focus-visible:ring-amber-400/40 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-900';

const makePassword = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = new Uint32Array(10);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
};

const errorText = (err, fallback) =>
  err?.response?.data?.message || err?.response?.data?.error?.message || err?.message || fallback;

/* ---------- small building blocks ---------- */

const Section = ({ step, title, hint, children }) => (
  <section className="rounded-xl border border-zinc-200 bg-white p-5 sm:p-6 dark:border-zinc-800 dark:bg-zinc-900">
    <div className="mb-4 flex items-start gap-3">
      {step && (
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-[11px] font-semibold text-white dark:bg-zinc-100 dark:text-zinc-900">
          {step}
        </span>
      )}
      <div>
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{title}</h2>
        {hint && <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{hint}</p>}
      </div>
    </div>
    {children}
  </section>
);

const Label = ({ children, optional, htmlFor }) => (
  <label htmlFor={htmlFor} className="mb-1.5 flex items-center justify-between text-xs font-medium text-zinc-700 dark:text-zinc-300">
    <span>{children}</span>
    {optional && <span className="text-[11px] font-normal text-zinc-400">Optional</span>}
  </label>
);

/** Big tappable choice; used for roles, stores and status */
const Choice = ({ selected, onClick, icon: Icon, title, hint, dot }) => (
  <button
    type="button"
    onClick={onClick}
    aria-pressed={selected}
    className={`flex w-full items-center gap-3 rounded-lg border p-3 text-left transition-colors ${
      selected
        ? 'border-amber-400 bg-amber-50 ring-1 ring-amber-400 dark:border-amber-500 dark:bg-amber-950/30 dark:ring-amber-500'
        : 'border-zinc-200 hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:border-zinc-700 dark:hover:bg-zinc-800/50'
    }`}
  >
    {Icon && (
      <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${
        selected ? 'bg-amber-400 text-zinc-950' : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'
      }`}>
        <Icon size={17} />
      </span>
    )}
    {dot && <span className={`ml-1 size-2 shrink-0 rounded-full ${dot}`} />}
    <span className="min-w-0 flex-1">
      <span className="block truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">{title}</span>
      {hint && <span className="block truncate text-xs text-zinc-500 dark:text-zinc-400">{hint}</span>}
    </span>
    <span className={`flex size-5 shrink-0 items-center justify-center rounded-full border ${
      selected ? 'border-amber-500 bg-amber-500 text-white' : 'border-zinc-300 dark:border-zinc-600'
    }`}>
      {selected && <Tick02Icon size={12} />}
    </span>
  </button>
);

const PasswordField = ({ value, onChange, placeholder }) => {
  const [show, setShow] = useState(false);
  const [copied, setCopied] = useState(false);
  const generate = () => { onChange(makePassword()); setShow(true); setCopied(false); };
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked */ }
  };
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <div className="relative flex-1">
        <Input
          id="emp-password"
          type={show ? 'text' : 'password'}
          value={value}
          onChange={(e) => { onChange(e.target.value); setCopied(false); }}
          placeholder={placeholder}
          autoComplete="new-password"
          className={`${FIELD} pr-20 font-mono`}
        />
        <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
          {value && (
            <button type="button" onClick={copy} title="Copy password" className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200">
              {copied ? <Tick02Icon size={16} className="text-emerald-600" /> : <Copy01Icon size={16} />}
            </button>
          )}
          <button type="button" onClick={() => setShow((s) => !s)} title={show ? 'Hide' : 'Show'} className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200">
            {show ? <ViewOffIcon size={16} /> : <ViewIcon size={16} />}
          </button>
        </div>
      </div>
      <Button type="button" variant="outline" onClick={generate} className="h-11 shrink-0 rounded-lg border-zinc-300 px-4 text-sm dark:border-zinc-700">
        <SparklesIcon size={15} />
        <span className="ml-1.5">Make one for me</span>
      </Button>
    </div>
  );
};

/* ---------- the page ---------- */

export const EmployeeForm = () => {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const currentUser = useAuthStore((s) => s.user);

  // From the list we get the employee straight away; we still load the latest copy
  const passed = id && location.state?.employee?.id === id ? location.state.employee : null;

  const [employee, setEmployee] = useState(passed);
  const [stores, setStores] = useState([]);
  const [storesLoaded, setStoresLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState('WAITER');
  const [storeId, setStoreId] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const [password, setPassword] = useState('');
  const [filled, setFilled] = useState(!isEdit);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [tried, setTried] = useState(false);

  // Fill the form once from an employee (edit) — a ?role= from the list's quick role change wins
  const fillFrom = (emp) => {
    setName(emp.name || '');
    setEmail(emp.email || '');
    setPhone(emp.phone || '');
    setRole(searchParams.get('role') || emp.role || 'WAITER');
    setStoreId(emp.storeId || emp.store?.id || '');
    setStatus(emp.status || 'ACTIVE');
    setFilled(true);
  };

  useEffect(() => {
    let alive = true;
    api.get('/stores')
      .then((res) => { if (alive && res.data.success) setStores(res.data.data || []); })
      .catch(() => {})
      .finally(() => alive && setStoresLoaded(true));
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!isEdit) return undefined;
    let alive = true;
    if (passed) fillFrom(passed);
    api.get(`/users/${id}`)
      .then((res) => {
        if (!alive || !res.data.success) return;
        setEmployee(res.data.data);
        if (!passed) fillFrom(res.data.data);
      })
      .catch((err) => { if (alive && !passed) setLoadError(errorText(err, 'Could not load this employee')); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Only one store? Pick it. New employee? Pick the first one.
  useEffect(() => {
    if (!storeId && stores.length && (!isEdit || stores.length === 1 || filled)) {
      if (!isEdit || stores.length === 1) setStoreId(stores[0].id);
    }
  }, [stores, storeId, isEdit, filled]);

  const needsStore = role !== 'TENANT_ADMIN';
  const isSelf = isEdit && employee?.id === currentUser?.id;
  const canResetPassword = isEdit && employee && !isSelf
    && !(employee.role === 'TENANT_ADMIN' && currentUser?.role !== 'SUPER_ADMIN');

  // What changed (edit only)
  const changes = useMemo(() => {
    if (!isEdit || !employee) return [];
    const list = [];
    if (name.trim() !== (employee.name || '').trim()) list.push('name');
    if (phone.trim() !== (employee.phone || '').trim()) list.push('phone');
    if (role !== employee.role) list.push(`role → ${roleLabel(role)}`);
    const oldStore = employee.storeId || employee.store?.id || '';
    if (needsStore && storeId !== oldStore) list.push(`store → ${stores.find((s) => s.id === storeId)?.name || '—'}`);
    if (status !== employee.status) list.push(`status → ${STATUSES[status]?.label || status}`);
    if (password) list.push('new password');
    return list;
  }, [isEdit, employee, name, phone, role, storeId, status, password, needsStore, stores]);

  const problems = {
    name: !name.trim() ? 'Enter their name' : '',
    email: !isEdit && !EMAIL_RE.test(email.trim()) ? 'Enter a valid email; they sign in with it' : '',
    store: needsStore && !storeId ? 'Choose the store they work at' : '',
    password: !isEdit && password.length < 8 ? 'Password needs at least 8 characters'
      : isEdit && password && password.length < 8 ? 'Password needs at least 8 characters' : '',
  };
  const firstProblem = Object.values(problems).find(Boolean);
  const show = (key) => (tried ? problems[key] : '');

  const backToList = (message) => navigate('/dashboard/employees', message ? { state: { toast: message } } : undefined);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setTried(true);
    setError('');
    if (firstProblem) return;
    if (isEdit && changes.length === 0) { backToList(); return; }

    setSaving(true);
    try {
      if (isEdit) {
        const payload = {
          name: name.trim(),
          phone: phone.trim() || undefined,
          role,
          status,
          storeId: needsStore ? storeId : null,
        };
        if (password) payload.password = password;
        const res = await api.patch(`/users/${id}`, payload);
        if (!res.data.success) throw new Error(res.data.error?.message || 'Could not save changes');
        backToList(`Saved changes for ${payload.name}`);
      } else {
        const payload = {
          name: name.trim(),
          email: email.trim().toLowerCase(),
          phone: phone.trim() || undefined,
          role,
          password,
          status,
          storeId: needsStore ? storeId : undefined,
        };
        const res = await api.post('/users', payload);
        if (!res.data.success) throw new Error(res.data.error?.message || 'Could not add employee');
        backToList(`Added ${payload.name}. A welcome email with their login has been sent.`);
      }
    } catch (err) {
      setError(errorText(err, isEdit ? 'Could not save changes' : 'Could not add employee'));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  };

  /* ----- loading / not found ----- */
  if (isEdit && !filled) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4 md:p-0">
        <Link to="/dashboard/employees" className="inline-flex w-fit items-center gap-1.5 text-sm text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100">
          <ArrowLeft01Icon size={16} /> Employees
        </Link>
        {loadError ? (
          <div className="flex flex-col items-center rounded-xl border border-zinc-200 bg-white p-10 text-center dark:border-zinc-800 dark:bg-zinc-900">
            <AlertCircleIcon size={26} className="mb-2 text-red-500" />
            <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">{loadError}</p>
            <Button onClick={() => backToList()} variant="outline" className="mt-4 h-9 rounded-lg text-sm">Back to employees</Button>
          </div>
        ) : (
          <>
            <Skeleton className="h-8 w-56 rounded-md" />
            <Skeleton className="h-44 w-full rounded-xl" />
            <Skeleton className="h-64 w-full rounded-xl" />
          </>
        )}
      </div>
    );
  }

  const statusOptions = isEdit
    ? ['ACTIVE', 'SUSPENDED', 'DISABLED', ...(employee?.status === 'INVITED' ? ['INVITED'] : [])]
    : ['ACTIVE', 'INVITED'];

  return (
    <form onSubmit={handleSubmit} noValidate className="mx-auto flex w-full max-w-3xl flex-col gap-5 p-4 md:p-0">
      {/* Header */}
      <div>
        <Link to="/dashboard/employees" className="inline-flex items-center gap-1.5 text-sm text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100">
          <ArrowLeft01Icon size={16} /> Employees
        </Link>
        <h1 className="mt-3 text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
          {isEdit ? `Edit ${employee?.name || 'employee'}` : 'Add employee'}
        </h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          {isEdit
            ? employee?.email
            : 'Fill these 4 parts. They get an email with their login once you save.'}
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          <AlertCircleIcon size={16} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* 1. Details */}
      <Section step={isEdit ? null : 1} title="Their details">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label htmlFor="emp-name">Full name</Label>
            <Input id="emp-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Rahul Sharma" autoFocus={!isEdit} className={FIELD} />
            {show('name') && <p className="mt-1 text-xs text-red-600">{show('name')}</p>}
          </div>
          <div>
            <Label htmlFor="emp-email">Email (used to sign in)</Label>
            <Input
              id="emp-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="rahul@restaurant.com"
              readOnly={isEdit}
              title={isEdit ? 'Email cannot be changed' : undefined}
              className={`${FIELD} ${isEdit ? 'cursor-not-allowed bg-zinc-50 text-zinc-500 dark:bg-zinc-800/60' : ''}`}
            />
            {show('email') && <p className="mt-1 text-xs text-red-600">{show('email')}</p>}
          </div>
          <div>
            <Label htmlFor="emp-phone" optional>Phone</Label>
            <Input id="emp-phone" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210" className={FIELD} />
          </div>
        </div>
      </Section>

      {/* 2. Role */}
      <Section step={isEdit ? null : 2} title="What is their job?" hint="This decides which screens they can open.">
        {isSelf ? (
          <p className="rounded-lg bg-zinc-50 p-3 text-sm text-zinc-600 dark:bg-zinc-800/60 dark:text-zinc-300">
            You are <b>{roleLabel(role)}</b>. You can't change your own job.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {ROLES.map((r) => (
              <Choice key={r.value} selected={role === r.value} onClick={() => setRole(r.value)} icon={r.icon} title={r.label} hint={r.hint} />
            ))}
          </div>
        )}
      </Section>

      {/* 3. Store */}
      <Section step={isEdit ? null : 3} title="Which store?" hint={needsStore ? 'They only see this store’s orders and data.' : undefined}>
        {!needsStore ? (
          <p className="rounded-lg bg-zinc-50 p-3 text-sm text-zinc-600 dark:bg-zinc-800/60 dark:text-zinc-300">
            Owners and admins see <b>all stores</b>. Nothing to choose.
          </p>
        ) : !storesLoaded ? (
          <Skeleton className="h-14 w-full rounded-lg" />
        ) : stores.length === 0 ? (
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
            You don't have a store yet. <Link to="/dashboard/stores/create" className="font-medium underline">Create a store</Link> first.
          </p>
        ) : stores.length > 8 ? (
          <select
            value={storeId}
            onChange={(e) => setStoreId(e.target.value)}
            className="h-11 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:[color-scheme:dark]"
          >
            <option value="" disabled>Choose a store</option>
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {stores.map((s) => (
              <Choice key={s.id} selected={storeId === s.id} onClick={() => setStoreId(s.id)} icon={Store01Icon} title={s.name} hint={s.city || s.address || undefined} />
            ))}
          </div>
        )}
        {show('store') && <p className="mt-2 text-xs text-red-600">{show('store')}</p>}
      </Section>

      {/* 4. Login */}
      <Section
        step={isEdit ? null : 4}
        title={isEdit ? 'Login and access' : 'Their login'}
        hint={isEdit ? undefined : 'Give them this password. They can change it after signing in.'}
      >
        <div className="flex flex-col gap-5">
          {!isEdit ? (
            <div>
              <Label htmlFor="emp-password">Password</Label>
              <PasswordField value={password} onChange={setPassword} placeholder="At least 8 characters" />
              {show('password') && <p className="mt-1 text-xs text-red-600">{show('password')}</p>}
            </div>
          ) : canResetPassword ? (
            <div>
              <Label htmlFor="emp-password" optional>New password</Label>
              <PasswordField value={password} onChange={setPassword} placeholder="Leave empty to keep their password" />
              {show('password') && <p className="mt-1 text-xs text-red-600">{show('password')}</p>}
            </div>
          ) : null}

          {!isSelf && (
            <div>
              <Label>Account</Label>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {statusOptions.map((key) => (
                  <Choice key={key} selected={status === key} onClick={() => setStatus(key)} dot={STATUSES[key].dot} title={STATUSES[key].label} hint={STATUSES[key].hint} />
                ))}
              </div>
            </div>
          )}
        </div>
      </Section>

      {/* Save bar */}
      <div className="sticky bottom-0 z-30 -mt-1 border-t border-zinc-200 bg-white px-4 py-3 shadow-[0_-4px_12px_rgba(0,0,0,0.04)] md:bottom-4 md:rounded-xl md:border dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex w-full items-center gap-3">
          <p className="hidden min-w-0 flex-1 truncate text-xs text-zinc-500 sm:block dark:text-zinc-400">
            {tried && firstProblem ? (
              <span className="text-red-600">{firstProblem}</span>
            ) : isEdit ? (
              changes.length ? `Will change: ${changes.join(', ')}` : 'No changes yet'
            ) : (
              `${name.trim() || 'New employee'} · ${roleLabel(role)}${needsStore && storeId ? ` · ${stores.find((s) => s.id === storeId)?.name || ''}` : ''}`
            )}
          </p>
          <div className="flex flex-1 items-center justify-end gap-2 sm:flex-none">
            <Button type="button" variant="outline" onClick={() => backToList()} disabled={saving} className="h-10 flex-1 rounded-lg border-zinc-300 px-4 text-sm sm:flex-none dark:border-zinc-700">
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={saving || (isEdit && changes.length === 0)}
              className="h-10 flex-1 rounded-lg bg-amber-400 px-5 text-sm font-semibold text-zinc-950 hover:bg-amber-500 sm:flex-none"
            >
              {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Add employee'}
            </Button>
          </div>
        </div>
      </div>
    </form>
  );
};

export default EmployeeForm;
