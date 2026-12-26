// "Appearance" button + pop-over: Light / Dark / Auto, accent colour, density,
// and "Original RDL colours" for reports drawn from RDL files.
import React, { useEffect, useRef, useState } from 'react';
import { ACCENTS, useTheme } from '../lib/theme.js';
import { tr } from '../lib/i18n.js';

export default function ThemePicker() {
  const [t, set] = useTheme();
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return;
    const off = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', off); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', off); document.removeEventListener('keydown', esc); };
  }, [open]);
  const seg = (key, opts) => (
    <div className="seg" role="group">
      {opts.map(([v, label]) => <button key={v} type="button" aria-pressed={t[key] === v} onClick={() => set({ [key]: v })}>{label}</button>)}
    </div>
  );
  return (
    <div className="theme" ref={box}>
      <button type="button" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((o) => !o)}><i aria-hidden="true" />{tr('appearance', 'Appearance')}</button>
      {open && (
        <div className="theme-pop" role="dialog" aria-label="Appearance">
          <div><h5>Theme</h5>{seg('mode', [['system', 'Auto'], ['light', 'Light'], ['dark', 'Dark']])}</div>
          <div><h5>Accent colour</h5>
            <div className="swatches">{ACCENTS.map(([v, label, hex]) => (
              <button key={v} type="button" title={label} aria-label={label} aria-pressed={t.accent === v} style={{ background: hex }} onClick={() => set({ accent: v })} />
            ))}</div>
          </div>
          <div><h5>Density</h5>{seg('density', [['comfortable', 'Comfortable'], ['compact', 'Compact']])}</div>
          <div><h5>Reports drawn from RDL</h5>
            <label><input type="checkbox" checked={t.rdlOriginal} onChange={(e) => set({ rdlOriginal: e.target.checked })} /> Keep original RDL colours</label>
          </div>
        </div>
      )}
    </div>
  );
}
