import React, { useState, useEffect } from 'react';
import { Card, CardContent, Button, Input, Label, Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@smo/ui';
import { Loading03Icon, PlusSignIcon, Delete01Icon } from 'hugeicons-react';
import { describePromo, isPromoLive } from '@smo/shared/promos';
import api from '../lib/api';

const EMPTY_FORM = {
  code: '',
  discountType: 'PERCENTAGE',
  discountValue: '',
  minOrderValue: 0,
  maxDiscount: '',
  validUntil: '',
  showToGuests: true,
  isActive: true,
};

/** Today in India as YYYY-MM-DD, the earliest end date a new code can have */
const todayIso = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

/** Small on/off switch */
const Toggle = ({ checked, onChange, disabled, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${checked ? 'bg-emerald-500' : 'bg-zinc-300 dark:bg-zinc-700'}`}
  >
    <span className={`inline-block size-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : 'translate-x-0.5'}`} />
  </button>
);

export const StorePromoManager = ({ storeId }) => {
  const [promos, setPromos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [formData, setFormData] = useState(EMPTY_FORM);

  const fetchPromos = async () => {
    try {
      const res = await api.get(`/stores/${storeId}/promos`);
      setPromos(res.data.data || []);
      setError('');
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to fetch promo codes.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    fetchPromos();
  }, [storeId]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      const payload = {
        ...formData,
        code: formData.code.trim().toUpperCase(),
        discountValue: parseFloat(formData.discountValue),
        minOrderValue: parseInt(formData.minOrderValue) || 0,
        maxDiscount: formData.discountType === 'PERCENTAGE' && formData.maxDiscount ? parseInt(formData.maxDiscount) : null,
        validUntil: formData.validUntil || null,
      };
      await api.post(`/stores/${storeId}/promos`, payload);
      setFormData(EMPTY_FORM);
      setIsCreating(false);
      fetchPromos();
    } catch (err) {
      setFormError(err.response?.data?.message || err.message);
    } finally {
      setSaving(false);
    }
  };

  /** Quick change from the list (Show to guests / On) */
  const patchPromo = async (promo, change) => {
    setBusyId(promo.id);
    setPromos(list => list.map(p => (p.id === promo.id ? { ...p, ...change } : p)));
    try {
      await api.patch(`/stores/${storeId}/promos/${promo.id}`, change);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not save the change.');
    } finally {
      setBusyId(null);
      fetchPromos();
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm("Delete this promo code?")) return;
    try {
      await api.delete(`/stores/${storeId}/promos/${id}`);
      fetchPromos();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to delete promo code');
    }
  };

  if (loading) {
    return <div className="p-6 flex justify-center"><Loading03Icon className="animate-spin" size={24} /></div>;
  }

  const set = (change) => setFormData(f => ({ ...f, ...change }));

  return (
    <div className="p-6 space-y-6">
      <div className="flex justify-between items-center gap-3">
        <div>
          <h3 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">Promo Codes</h3>
          <p className="text-sm text-zinc-500">Codes switched to "Show to guests" appear as offers in the customer's cart. Other codes stay secret and work only when typed.</p>
        </div>
        {!isCreating && (
          <Button onClick={() => setIsCreating(true)} size="sm" className="shrink-0">
            <PlusSignIcon size={16} className="mr-1" /> Create Promo
          </Button>
        )}
      </div>

      {isCreating && (
        <Card className="bg-zinc-50 dark:bg-zinc-900">
          <CardContent className="p-6">
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Promo Code</Label>
                  <Input
                    required
                    minLength={2}
                    maxLength={30}
                    placeholder="e.g. FLAT50"
                    value={formData.code}
                    onChange={e => set({ code: e.target.value.toUpperCase() })}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Discount Type</Label>
                  <Select value={formData.discountType} onValueChange={v => set({ discountType: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="PERCENTAGE">Percentage (%)</SelectItem>
                      <SelectItem value="FLAT">Flat Amount (₹)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Discount Value {formData.discountType === 'PERCENTAGE' ? '(%)' : '(₹)'}</Label>
                  <Input
                    type="number"
                    required
                    min="1"
                    max={formData.discountType === 'PERCENTAGE' ? '100' : undefined}
                    value={formData.discountValue}
                    onChange={e => set({ discountValue: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Minimum Order Value (₹)</Label>
                  <Input
                    type="number"
                    min="0"
                    value={formData.minOrderValue}
                    onChange={e => set({ minOrderValue: e.target.value })}
                  />
                </div>
                {formData.discountType === 'PERCENTAGE' && (
                  <div className="space-y-2">
                    <Label>Max Discount Cap (₹) - Optional</Label>
                    <Input
                      type="number"
                      min="1"
                      placeholder="e.g. 150"
                      value={formData.maxDiscount}
                      onChange={e => set({ maxDiscount: e.target.value })}
                    />
                  </div>
                )}
                <div className="space-y-2">
                  <Label>Valid Until - Optional</Label>
                  <Input
                    type="date"
                    min={todayIso()}
                    value={formData.validUntil}
                    onChange={e => set({ validUntil: e.target.value })}
                  />
                  <p className="text-[11px] text-zinc-500">Works till the end of this day. Leave empty for no end date.</p>
                </div>
              </div>

              <label className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3">
                <span>
                  <span className="block text-sm font-semibold text-zinc-900 dark:text-zinc-100">Show to guests</span>
                  <span className="block text-xs text-zinc-500">List this code as an offer in the customer's cart. Turn off to keep it secret.</span>
                </span>
                <Toggle checked={formData.showToGuests} onChange={v => set({ showToGuests: v })} label="Show to guests" />
              </label>

              {formData.discountValue && (
                <p className="text-xs text-zinc-500">Guests will read: <span className="font-semibold text-zinc-800 dark:text-zinc-200">{describePromo({
                  ...formData,
                  discountValue: Number(formData.discountValue),
                  minOrderValue: Number(formData.minOrderValue) || 0,
                  maxDiscount: formData.discountType === 'PERCENTAGE' && formData.maxDiscount ? Number(formData.maxDiscount) : null,
                  validUntil: formData.validUntil ? `${formData.validUntil}T23:59:59+05:30` : null,
                })}</span></p>
              )}

              {formError && <p role="alert" className="text-sm font-semibold text-red-600">{formError}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="ghost" onClick={() => { setIsCreating(false); setFormError(''); }}>Cancel</Button>
                <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Create Promo'}</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {error && <p role="alert" className="text-red-500">{error}</p>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {promos.map(promo => {
          const expired = promo.isActive && !isPromoLive(promo);
          return (
            <div key={promo.id} className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex flex-col gap-3">
              <div className="flex justify-between items-start gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <span className="font-bold text-lg text-emerald-600 tracking-wide break-all">{promo.code}</span>
                    {!promo.isActive && <span className="text-xs bg-red-100 text-red-600 px-2 py-0.5 rounded-full">Off</span>}
                    {expired && <span className="text-xs bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300 px-2 py-0.5 rounded-full">Expired</span>}
                  </div>
                  <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">{describePromo(promo)}</p>
                </div>
                <Button variant="ghost" size="icon" aria-label={`Delete ${promo.code}`} onClick={() => handleDelete(promo.id)} className="text-zinc-400 hover:text-red-500 shrink-0">
                  <Delete01Icon size={18} />
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-zinc-100 dark:border-zinc-800 pt-3 text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                <span className="inline-flex items-center gap-2">
                  <Toggle checked={Boolean(promo.showToGuests)} disabled={busyId === promo.id} onChange={v => patchPromo(promo, { showToGuests: v })} label={`Show ${promo.code} to guests`} />
                  Show to guests
                </span>
                <span className="inline-flex items-center gap-2">
                  <Toggle checked={promo.isActive} disabled={busyId === promo.id} onChange={v => patchPromo(promo, { isActive: v })} label={`${promo.code} on`} />
                  {promo.isActive ? 'On' : 'Off'}
                </span>
              </div>
            </div>
          );
        })}
        {promos.length === 0 && !isCreating && (
          <div className="col-span-full py-8 text-center text-zinc-500 border border-dashed rounded-xl border-zinc-300 dark:border-zinc-800">
            No promo codes found.
          </div>
        )}
      </div>
    </div>
  );
};
