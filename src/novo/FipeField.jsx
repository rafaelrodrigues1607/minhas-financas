import React, { useEffect, useState } from 'react'
import { T, makeS } from '../lib/theme.js'
import { fmt } from '../lib/format.js'
import { FIPE_KINDS, fipeApi, fipeRefShort } from '../lib/fipe.js'

// Veículo do bem na tabela FIPE: escolhe Tipo → Marca → Modelo → Ano uma vez; o valor estimado vem da FIPE
export default function FipeField({ form, setForm, input }) {
  const s = makeS()
  const [open, setOpen] = useState(false)
  const [pick, setPick] = useState({ type: form.fipe_type || 'cars', brand: '', model: '', q: '' })
  const [lists, setLists] = useState({ brands: null, models: null, years: null })
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const sm = { ...input, padding: '9px 10px', fontSize: 13.5 }

  const run = async (what, fn) => { setBusy(what); setErr(''); try { return await fn() } catch (e) { setErr(e.message) } finally { setBusy('') } }
  useEffect(() => { if (open) run('brands', async () => setLists({ brands: await fipeApi('brands', { type: pick.type }), models: null, years: null })) }, [open, pick.type]) // eslint-disable-line react-hooks/exhaustive-deps

  const chooseBrand = brand => { setPick(p => ({ ...p, brand, model: '', q: '' })); setLists(l => ({ ...l, models: null, years: null })); if (brand) run('models', async () => { const models = await fipeApi('models', { type: pick.type, brand }); setLists(l => ({ ...l, models })) }) }
  const chooseModel = model => { setPick(p => ({ ...p, model })); setLists(l => ({ ...l, years: null })); if (model) run('years', async () => { const years = await fipeApi('years', { type: pick.type, brand: pick.brand, model }); setLists(l => ({ ...l, years })) }) }
  const chooseYear = year => year && run('price', async () => {
    const p = await fipeApi('price', { type: pick.type, brand: pick.brand, model: pick.model, year })
    setForm(f => ({ ...f, fipe_type: pick.type, fipe_brand: pick.brand, fipe_model: pick.model, fipe_year: year, fipe_code: p.code || null, fipe_label: p.label, fipe_ref: p.ref,
      value: p.value ? String(p.value) : f.value, value_date: p.value ? new Date().toISOString().slice(0, 10) : f.value_date, value_note: p.value ? `FIPE ${fipeRefShort(p.ref)}` : f.value_note }))
    setOpen(false)
  })
  const clear = () => setForm(f => ({ ...f, fipe_type: null, fipe_brand: null, fipe_model: null, fipe_year: null, fipe_code: null, fipe_label: null, fipe_ref: null }))

  const norm = x => String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  const words = norm(pick.q).split(/\s+/).filter(Boolean)   // cada palavra em qualquer ordem ("civic exl")
  const models = (lists.models || []).filter(m => words.every(w => norm(m.name).includes(w)))
  const hint = t => <div style={{ fontSize: 11.5, color: T.muted, marginTop: 4 }}>{t}</div>

  return (
    <div style={{ borderTop: `1px solid ${T.border}`, paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <label style={s.label}>Tabela FIPE (opcional)</label>
      {!open && form.fipe_label && (
        <div style={{ background: T.bg, borderRadius: 12, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ fontSize: 13.5, color: T.text, fontWeight: 600 }}>{form.fipe_label}</div>
          <div style={{ fontSize: 12, color: T.muted }}>{form.fipe_code ? `Código ${form.fipe_code}` : ''}{form.fipe_ref ? `${form.fipe_code ? ' · ' : ''}tabela de ${form.fipe_ref}` : ''}</div>
          <div style={{ display: 'flex', gap: 14, marginTop: 2 }}>
            <button type="button" onClick={() => setOpen(true)} style={{ background: 'none', border: 'none', padding: 0, color: T.brand, fontWeight: 600, fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit' }}>Trocar</button>
            <button type="button" onClick={clear} style={{ background: 'none', border: 'none', padding: 0, color: T.red, fontWeight: 600, fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit' }}>Desligar da FIPE</button>
          </div>
        </div>
      )}
      {!open && !form.fipe_label && (
        <>
          <button type="button" onClick={() => setOpen(true)} style={{ ...sm, cursor: 'pointer', color: T.brand, fontWeight: 600, textAlign: 'left' }}>🔎 Buscar o veículo na tabela FIPE</button>
          {hint('Escolha marca, modelo e ano uma vez: o valor estimado vem da FIPE e é atualizado todo mês.')}
        </>
      )}
      {open && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, background: T.bg, borderRadius: 12, padding: 10 }}>
          <select style={sm} value={pick.type} onChange={e => { setPick({ type: e.target.value, brand: '', model: '', q: '' }) }} aria-label="Tipo de veículo FIPE">
            {FIPE_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select style={sm} value={pick.brand} disabled={!lists.brands} onChange={e => chooseBrand(e.target.value)} aria-label="Marca FIPE">
            <option value="">{busy === 'brands' ? 'Carregando marcas…' : 'Marca…'}</option>
            {(lists.brands || []).map(b => <option key={b.code} value={b.code}>{b.name}</option>)}
          </select>
          {pick.brand && (
            <>
              <input style={sm} placeholder="Filtrar modelo (ex.: Civic EXL)" value={pick.q} onChange={e => setPick(p => ({ ...p, q: e.target.value }))} aria-label="Filtrar modelo FIPE" />
              <select style={sm} value={pick.model} disabled={!lists.models} onChange={e => chooseModel(e.target.value)} aria-label="Modelo FIPE">
                <option value="">{busy === 'models' ? 'Carregando modelos…' : `Modelo… (${models.length})`}</option>
                {models.map(m => <option key={m.code} value={m.code}>{m.name}</option>)}
              </select>
            </>
          )}
          {pick.model && (
            <select style={sm} value="" disabled={!lists.years || busy === 'price'} onChange={e => chooseYear(e.target.value)} aria-label="Ano FIPE">
              <option value="">{busy === 'years' ? 'Carregando anos…' : busy === 'price' ? 'Buscando o valor…' : 'Ano…'}</option>
              {(lists.years || []).map(y => <option key={y.code} value={y.code}>{y.name.replace(/^32000/, '0 km')}</option>)}
            </select>
          )}
          {err && <div style={{ fontSize: 12, color: T.red }}>{err}</div>}
          <button type="button" onClick={() => { setOpen(false); setErr('') }} style={{ background: 'none', border: 'none', padding: 0, color: T.muted, fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit', alignSelf: 'flex-start' }}>Cancelar</button>
        </div>
      )}
      {!open && form.value_note && /^FIPE/.test(form.value_note) && form.value && hint(`Valor estimado preenchido pela ${form.value_note}: ${fmt(+form.value)}.`)}
    </div>
  )
}
