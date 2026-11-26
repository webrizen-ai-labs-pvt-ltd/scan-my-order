import React, { useRef, useState } from 'react';
import api from '../lib/api';
import { readMenuFile, downloadTemplate } from '../lib/menu-import';
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@smo/ui';
import { FileImportIcon, Download04Icon, Loading03Icon, Alert02Icon, Tick02Icon } from 'hugeicons-react';

/*
 * Upload a menu from Excel (or CSV): download the template, fill it in, upload, check the
 * preview, import. Adds missing categories, adds new dishes and updates dishes already on the
 * menu (same name in the same category). Nothing is ever deleted.
 */

const errorMessage = (err, fallback) => err.response?.data?.error?.message || err.message || fallback;

const ACTION_LABEL = { create: 'New', update: 'Update', skip: 'Skip', error: 'Problem' };
const ACTION_TONE = {
  create: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300',
  update: 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300',
  skip: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400',
  error: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300',
};

export const MenuImportDialog = ({ storeId, open, onOpenChange, onImported }) => {
  const fileRef = useRef(null);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState(null);
  const [preview, setPreview] = useState(null);
  const [updateExisting, setUpdateExisting] = useState(true);
  const [busy, setBusy] = useState(null); // 'read' | 'check' | 'import' | 'template'
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);

  const reset = () => {
    setFileName(''); setRows(null); setPreview(null); setError(''); setDone(null); setBusy(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  const close = (next) => {
    if (busy === 'import') return; // don't hide an import that's still running
    if (!next) reset();
    onOpenChange(next);
  };

  const check = async (sheetRows, update) => {
    setBusy('check');
    setError('');
    try {
      const res = await api.post(`/stores/${storeId}/menu/import`, { rows: sheetRows, updateExisting: update, dryRun: true });
      setPreview(res.data.data);
    } catch (err) {
      setPreview(null);
      setError(errorMessage(err, 'Could not check this file'));
    } finally {
      setBusy(null);
    }
  };

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    reset();
    setFileName(file.name);
    setBusy('read');
    try {
      const sheetRows = await readMenuFile(file);
      setRows(sheetRows);
      await check(sheetRows, updateExisting);
    } catch (err) {
      setError(errorMessage(err, 'Could not read this file. Save it as .xlsx or .csv and try again.'));
      setBusy(null);
    }
  };

  const toggleUpdate = (next) => {
    setUpdateExisting(next);
    if (rows) check(rows, next);
  };

  const runImport = async () => {
    setBusy('import');
    setError('');
    try {
      const res = await api.post(`/stores/${storeId}/menu/import`, { rows, updateExisting });
      setDone(res.data.data);
      onImported?.();
    } catch (err) {
      setError(errorMessage(err, 'The import failed. Nothing was changed.'));
    } finally {
      setBusy(null);
    }
  };

  const template = async () => {
    setBusy('template');
    try { await downloadTemplate(); } finally { setBusy(null); }
  };

  const problems = preview?.errors || [];
  const changes = (preview?.create || 0) + (preview?.update || 0);
  const canImport = preview && problems.length === 0 && changes > 0 && !busy;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-[640px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Import menu from Excel</DialogTitle>
          <DialogDescription>
            Fill in the template, upload it, check the preview, then import. Existing dishes are updated, never deleted.
          </DialogDescription>
        </DialogHeader>

        {done ? (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200">
            <p className="flex items-center gap-2 font-semibold"><Tick02Icon size={18} /> Menu imported</p>
            <p className="mt-1">
              {done.create} dish{done.create === 1 ? '' : 'es'} added
              {done.update > 0 && `, ${done.update} updated`}
              {done.newCategories?.length > 0 && `, ${done.newCategories.length} new categor${done.newCategories.length === 1 ? 'y' : 'ies'}`}
              {done.skip > 0 && `, ${done.skip} skipped`}.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-2">
              <Button type="button" variant="outline" onClick={template} disabled={busy === 'template'} className="sm:flex-1">
                {busy === 'template' ? <Loading03Icon size={16} className="animate-spin" /> : <Download04Icon size={16} className="mr-2" />}
                Download template
              </Button>
              <Button type="button" onClick={() => fileRef.current?.click()} disabled={busy === 'read' || busy === 'check' || busy === 'import'} className="sm:flex-1">
                {busy === 'read' ? <Loading03Icon size={16} className="animate-spin" /> : <FileImportIcon size={16} className="mr-2" />}
                {fileName ? 'Choose another file' : 'Upload Excel / CSV'}
              </Button>
              <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={onFile} />
            </div>

            {fileName && <p className="text-xs text-zinc-500 truncate">File: <span className="font-medium text-zinc-700 dark:text-zinc-300">{fileName}</span>{rows && ` · ${rows.length} dish${rows.length === 1 ? '' : 'es'}`}</p>}

            {rows && (
              <label className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200 dark:border-zinc-800 px-3 py-2.5 cursor-pointer">
                <span>
                  <span className="block text-sm font-medium text-zinc-900 dark:text-zinc-100">Update dishes already on the menu</span>
                  <span className="block text-xs text-zinc-500">Same name in the same category. Off: those rows are skipped.</span>
                </span>
                <input type="checkbox" checked={updateExisting} onChange={e => toggleUpdate(e.target.checked)} disabled={Boolean(busy)} className="size-5 accent-emerald-600" />
              </label>
            )}

            {busy === 'check' && (
              <p className="flex items-center gap-2 text-sm text-zinc-500"><Loading03Icon size={16} className="animate-spin" /> Checking the file…</p>
            )}

            {preview && busy !== 'check' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  {[['New dishes', preview.create], ['Updates', preview.update], ['Skipped', preview.skip], ['Problems', problems.length]].map(([label, value]) => (
                    <div key={label} className={`rounded-lg border px-2 py-2 ${label === 'Problems' && value > 0 ? 'border-red-200 bg-red-50 dark:border-red-500/30 dark:bg-red-500/10' : 'border-zinc-200 dark:border-zinc-800'}`}>
                      <p className="text-lg font-bold tabular-nums text-zinc-900 dark:text-zinc-100">{value}</p>
                      <p className="text-xs text-zinc-500">{label}</p>
                    </div>
                  ))}
                </div>
                {preview.newCategories?.length > 0 && (
                  <p className="text-xs text-zinc-500">New categories: <span className="text-zinc-700 dark:text-zinc-300">{preview.newCategories.join(', ')}</span></p>
                )}

                {problems.length > 0 && (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-3 dark:border-red-500/30 dark:bg-red-500/10">
                    <p className="flex items-center gap-2 text-sm font-semibold text-red-700 dark:text-red-300"><Alert02Icon size={16} /> Fix these rows in your file, then upload it again</p>
                    <ul className="mt-2 max-h-40 overflow-y-auto space-y-1 text-xs text-red-700 dark:text-red-300">
                      {problems.map(p => <li key={p.rowNumber}><span className="font-semibold">Row {p.rowNumber}:</span> {p.errors.join('; ')}</li>)}
                    </ul>
                  </div>
                )}

                <div className="max-h-56 overflow-y-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-zinc-50 dark:bg-zinc-900 text-zinc-500">
                      <tr><th className="px-2 py-1.5 text-left font-medium">Row</th><th className="px-2 py-1.5 text-left font-medium">Dish</th><th className="px-2 py-1.5 text-left font-medium">Category</th><th className="px-2 py-1.5 text-right font-medium">Result</th></tr>
                    </thead>
                    <tbody>
                      {preview.rows.map(r => (
                        <tr key={r.rowNumber} className="border-t border-zinc-100 dark:border-zinc-800">
                          <td className="px-2 py-1.5 tabular-nums text-zinc-500">{r.rowNumber}</td>
                          <td className="px-2 py-1.5 text-zinc-900 dark:text-zinc-100">{r.name || '—'}</td>
                          <td className="px-2 py-1.5 text-zinc-600 dark:text-zinc-400">{r.category || '—'}</td>
                          <td className="px-2 py-1.5 text-right">
                            <span className={`inline-block rounded-full px-2 py-0.5 font-semibold ${ACTION_TONE[r.action]}`} title={r.reason}>{ACTION_LABEL[r.action]}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
          </div>
        )}

        <DialogFooter className="mt-4">
          <Button variant="outline" onClick={() => close(false)} disabled={busy === 'import'}>{done ? 'Close' : 'Cancel'}</Button>
          {!done && (
            <Button onClick={runImport} disabled={!canImport}>
              {busy === 'import' ? <Loading03Icon size={16} className="animate-spin" /> : changes > 0 ? `Import ${changes} dish${changes === 1 ? '' : 'es'}` : 'Import'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
