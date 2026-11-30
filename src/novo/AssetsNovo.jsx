import React, { useState } from 'react'
import { T } from '../lib/theme.js'
import { fmt } from '../lib/format.js'
import Modal from '../components/Modal.jsx'
import { ui } from './estilosNovo.jsx'
import { ASSET_KINDS, MES, costAnnual, costNextDue, loanInfo, saveAsset, deleteAsset } from '../lib/assets.js'

// Patrimônio → aba Bens (visual novo): cada bem com valor, financiamento e custos que se repetem
const dm = iso => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : ''
const dmy = iso => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : ''
const newCost = (name = '', mode = 'annual') => ({ key: Math.random().toString(36).slice(2), name, mode, amount: '', due_month: '', due_day: '', installments: '1', recurring_rule_id: '' })

export default function AssetsNovo({ user, data, reload }) {
  const { s, box, primary, ghost, input } = ui()
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const { ready, assets, rules } = data

  if (!ready) return (
    <div style={{ ...box(), padding: 18, fontSize: 13, color: T.muted, lineHeight: 1.5 }}>
      Os bens ainda não foram criados no banco. Rode o script <b style={{ color: T.text }}>supabase/2026-11-patrimonio.sql</b> no Supabase (SQL Editor).
    </div>
  )
  const expRules = rules.filter(r => (r.type || 'expense') === 'expense')
  const ruleName = id => rules.find(r => String(r.id) === String(id))?.description || 'lançamento'
  const openNew = () => setForm({ name: '', kind: 'imovel', value: '', value_date: new Date().toISOString().slice(0, 10), loan_rule_id: '', loan_balance: '', costs: ASSET_KINDS.imovel.costs.map(n => newCost(n, n === 'Condomínio' ? 'rule' : 'annual')), touched: false })
  const openEdit = a => setForm({ id: a.id, name: a.name, kind: a.kind, value: String(a.value ?? ''), value_date: a.value_date || '', loan_rule_id: a.loan_rule_id || '', loan_balance: a.loan_balance != null ? String(a.loan_balance) : '',
    costs: a.costs.map(c => ({ key: c.id, id: c.id, name: c.name, mode: c.mode, amount: c.mode === 'rule' ? '' : String(c.amount), due_month: c.due_month ? String(c.due_month) : '', due_day: c.due_day ? String(c.due_day) : '', installments: String(c.installments || 1), recurring_rule_id: c.recurring_rule_id || '' })), touched: true })
  const submit = async () => {
    if (!form.name.trim()) { alert('Dê um nome ao bem (ex.: Apartamento, Carro).'); return }
    setBusy(true)
    try { await saveAsset(user.id, { ...form, value: parseFloat(String(form.value).replace(',', '.')) || 0, loan_balance: form.loan_balance === '' ? null : parseFloat(String(form.loan_balance).replace(',', '.')) }, form.costs); setForm(null); reload() }
    catch (e) { alert(/assets|asset_costs/.test(e.message || '') ? 'Falta rodar o script supabase/2026-11-patrimonio.sql no Supabase.' : 'Não consegui salvar: ' + e.message) }
    setBusy(false)
  }
  const remove = async a => { if (!confirm(`Excluir o bem "${a.name}" e os custos dele? Os lançamentos ligados continuam em Transações.`)) return; await deleteAsset(user.id, a.id); reload() }
  const link = { background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 600 }

  const freq = c => {
    if (c.mode === 'rule') { const r = rules.find(x => String(x.id) === String(c.recurring_rule_id)); return r ? `${fmt(r.amount)}/mês · recorrente` : 'lançamento recorrente removido' }
    if (c.mode === 'monthly') return `${fmt(c.amount)}/mês`
    return `${fmt(c.amount)}/ano${c.due_month ? ` · ${MES[c.due_month - 1]}` : ''}${c.installments > 1 ? ` · em ${c.installments}x` : ''}`
  }

  return (
    <>
      <div><button onClick={openNew} style={primary}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>Novo bem</button></div>

      {!assets.length ? (
        <div style={{ ...box(), padding: '28px 16px', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
          <div style={{ fontSize: 30 }} aria-hidden="true">🏠🚗</div>
          <div style={{ fontSize: 14.5, fontWeight: 600, color: T.text }}>Nenhum bem cadastrado</div>
          <div style={{ fontSize: 13, color: T.muted, maxWidth: 320, lineHeight: 1.45 }}>Cadastre o imóvel e o carro com o valor estimado, o financiamento e os custos (condomínio, IPTU, IPVA, seguro…) para ver quanto cada um custa por ano.</div>
        </div>
      ) : assets.map(a => {
        const k = ASSET_KINDS[a.kind] || ASSET_KINDS.outro, loan = loanInfo(a, rules)
        const annual = a.costs.reduce((t, c) => t + costAnnual(c, rules), 0)
        const dues = a.costs.map(c => ({ c, d: costNextDue(c, rules) })).filter(x => x.d).sort((x, y) => x.d.date.localeCompare(y.d.date))
        return (
          <div key={a.id} style={{ ...box(), padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <span style={{ width: 42, height: 42, borderRadius: 12, background: T.brand + '1a', display: 'grid', placeItems: 'center', fontSize: 20, flexShrink: 0 }} aria-hidden="true">{k.icon}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 600, color: T.text, overflowWrap: 'anywhere' }}>{a.name}</div>
                <div style={{ fontSize: 12.5, color: T.muted }}>{k.label}{a.value_date ? ` · valor de ${dmy(a.value_date)}` : ''}</div>
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                <div style={{ ...s.mono, fontSize: 15.5, fontWeight: 700, color: T.text }}>{fmt(a.value)}</div>
                <div style={{ fontSize: 11.5, color: T.muted }}>valor estimado</div>
              </div>
            </div>

            {loan && (
              <div style={{ background: T.bg, borderRadius: 12, padding: '10px 12px', fontSize: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ color: T.muted }}>Financiamento{loan.rule ? ` · ${loan.rule.description}` : ''}</span>
                  <span style={{ ...s.mono, color: T.red }}>−{fmt(loan.balance)}</span>
                </div>
                {loan.total && <>
                  <div style={{ background: T.surface, borderRadius: 999, height: 6, margin: '7px 0' }}><div style={{ width: `${loan.current / loan.total * 100}%`, height: '100%', borderRadius: 999, background: T.brand }} /></div>
                  <div style={{ fontSize: 12, color: T.muted }}>Parcela {loan.current} de {loan.total} · {fmt(loan.amount)}/mês · faltam {loan.left}</div>
                </>}
                <div style={{ fontSize: 11.5, color: T.muted, marginTop: 3 }}>{loan.manual ? 'Saldo devedor informado por você.' : 'Saldo estimado pelas parcelas que faltam (sem juros).'}</div>
              </div>
            )}

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: T.text }}>Custos por ano</span>
                <span style={{ ...s.mono, fontSize: 13.5, color: T.text }}><b>{fmt(annual)}</b> <span style={{ color: T.muted }}>≈ {fmt(annual / 12)}/mês</span></span>
              </div>
              {a.costs.length ? a.costs.map(c => {
                const nd = costNextDue(c, rules)
                return (
                  <div key={c.id} style={{ display: 'flex', gap: 8, alignItems: 'baseline', padding: '6px 0', borderBottom: `1px solid ${T.border}`, fontSize: 13 }}>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ color: T.text }}>{c.name}</span>
                      <span style={{ display: 'block', fontSize: 11.5, color: T.muted }}>{freq(c)}{nd ? ` · próximo ${dm(nd.date)}${nd.part ? ` (${nd.part})` : ''}` : ''}</span>
                    </span>
                    <span style={{ ...s.mono, color: T.text, whiteSpace: 'nowrap' }}>{fmt(costAnnual(c, rules))}<span style={{ color: T.muted, fontSize: 11 }}>/ano</span></span>
                  </div>
                )
              }) : <div style={{ fontSize: 12.5, color: T.muted, padding: '6px 0' }}>Nenhum custo cadastrado.</div>}
            </div>

            {dues.length > 0 && (
              <div style={{ fontSize: 12.5, color: T.muted }}>Próximos: {dues.slice(0, 3).map(({ c, d }) => <span key={c.id} style={{ whiteSpace: 'nowrap' }}><b style={{ color: T.text, fontWeight: 600 }}>{c.name}</b> {dm(d.date)} ({fmt(d.amount)})</span>).reduce((acc, el, i) => i ? [...acc, ' · ', el] : [el], [])}</div>
            )}

            <div style={{ display: 'flex', gap: 14 }}>
              <button onClick={() => openEdit(a)} style={{ ...link, color: T.brand }}>Editar</button>
              <button onClick={() => remove(a)} style={{ ...link, color: T.red }}>Excluir</button>
            </div>
          </div>
        )
      })}

      {form && (() => {
        const setCost = (key, patch) => setForm(f => ({ ...f, touched: true, costs: f.costs.map(c => c.key === key ? { ...c, ...patch } : c) }))
        const usedRules = new Set(form.costs.filter(c => c.mode === 'rule').map(c => String(c.recurring_rule_id)))
        const sm = { ...input, padding: '8px 10px', fontSize: 13 }
        return (
          <Modal title={form.id ? 'Editar bem' : 'Novo bem'} onClose={() => setForm(null)}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div><label style={s.label}>Nome</label><input style={input} value={form.name} placeholder="Ex: Apartamento Corumbá, Carro" onChange={e => setForm({ ...form, name: e.target.value })} /></div>
              <div><label style={s.label}>Tipo</label>
                <select style={input} value={form.kind} onChange={e => { const kind = e.target.value; setForm(f => ({ ...f, kind, costs: !f.id && !f.touched ? ASSET_KINDS[kind].costs.map(n => newCost(n, n === 'Condomínio' ? 'rule' : 'annual')) : f.costs })) }}>
                  {Object.entries(ASSET_KINDS).map(([id, k]) => <option key={id} value={id}>{k.icon} {k.label}</option>)}
                </select>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div><label style={s.label}>Valor estimado (R$)</label><input style={input} inputMode="decimal" value={form.value} placeholder={form.kind === 'veiculo' ? 'Ex: tabela FIPE' : '0,00'} onChange={e => setForm({ ...form, value: e.target.value })} /></div>
                <div><label style={s.label}>Valor de</label><input type="date" style={input} value={form.value_date} onChange={e => setForm({ ...form, value_date: e.target.value })} /></div>
              </div>

              <div style={{ borderTop: `1px solid ${T.border}`, paddingTop: 10 }}>
                <label style={s.label}>Financiamento (opcional)</label>
                <select style={input} value={form.loan_rule_id} onChange={e => setForm({ ...form, loan_rule_id: e.target.value })} aria-label="Lançamento das parcelas do financiamento">
                  <option value="">Sem financiamento ligado</option>
                  {expRules.map(r => <option key={r.id} value={r.id}>{r.description} · {fmt(r.amount)}{r.mode === 'count' ? ` · ${r.total_count}x` : ''}</option>)}
                </select>
                <div style={{ fontSize: 11.5, color: T.muted, marginTop: 4 }}>Escolha o lançamento parcelado das prestações. O app mostra em que parcela está e quanto falta.</div>
                <label style={{ ...s.label, marginTop: 8, display: 'block' }}>Saldo devedor (opcional)</label>
                <input style={input} inputMode="decimal" value={form.loan_balance} placeholder="Do extrato do banco (senão: parcelas que faltam)" onChange={e => setForm({ ...form, loan_balance: e.target.value })} />
              </div>

              <div style={{ borderTop: `1px solid ${T.border}`, paddingTop: 10 }}>
                <label style={s.label}>Custos</label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {form.costs.map(c => (
                    <div key={c.key} style={{ background: T.bg, borderRadius: 12, padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <input aria-label="Nome do custo" placeholder="Ex: IPVA" value={c.name} onChange={e => setCost(c.key, { name: e.target.value })} style={{ ...sm, flex: 1, minWidth: 0, background: T.surface }} />
                        <select aria-label={`Como é o custo ${c.name}`} value={c.mode} onChange={e => setCost(c.key, { mode: e.target.value })} style={{ ...sm, width: 'auto', background: T.surface }}>
                          <option value="annual">Por ano</option><option value="monthly">Por mês</option><option value="rule">Recorrente</option>
                        </select>
                        <button onClick={() => setForm(f => ({ ...f, touched: true, costs: f.costs.filter(x => x.key !== c.key) }))} aria-label={`Remover ${c.name || 'custo'}`} style={{ background: 'none', border: 'none', color: T.muted, fontSize: 20, cursor: 'pointer', padding: '0 4px' }}>×</button>
                      </div>
                      {c.mode === 'rule' ? (
                        <select aria-label={`Lançamento de ${c.name}`} value={c.recurring_rule_id} onChange={e => setCost(c.key, { recurring_rule_id: e.target.value })} style={{ ...sm, background: T.surface }}>
                          <option value="">Escolha o lançamento recorrente…</option>
                          {expRules.filter(r => !usedRules.has(String(r.id)) || String(r.id) === String(c.recurring_rule_id)).map(r => <option key={r.id} value={r.id}>{r.description} · {fmt(r.amount)}</option>)}
                        </select>
                      ) : (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <input aria-label={`Valor de ${c.name}`} inputMode="decimal" placeholder={c.mode === 'annual' ? 'Valor no ano' : 'Valor por mês'} value={c.amount} onChange={e => setCost(c.key, { amount: e.target.value })} style={{ ...sm, flex: '1 1 110px', background: T.surface, ...s.mono }} />
                          {c.mode === 'annual' && <>
                            <select aria-label={`Mês de ${c.name}`} value={c.due_month} onChange={e => setCost(c.key, { due_month: e.target.value })} style={{ ...sm, width: 'auto', background: T.surface }}>
                              <option value="">Mês</option>{MES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                            </select>
                            <select aria-label={`Vezes de ${c.name}`} value={c.installments} onChange={e => setCost(c.key, { installments: e.target.value })} style={{ ...sm, width: 'auto', background: T.surface }}>
                              {[1, 2, 3, 4, 5, 6, 10, 12].map(n => <option key={n} value={n}>{n === 1 ? 'à vista' : `${n}x`}</option>)}
                            </select>
                          </>}
                          <input aria-label={`Dia de ${c.name}`} inputMode="numeric" placeholder="Dia" value={c.due_day} onChange={e => setCost(c.key, { due_day: e.target.value.replace(/\D/g, '').slice(0, 2) })} style={{ ...sm, width: 58, background: T.surface }} />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <button onClick={() => setForm(f => ({ ...f, touched: true, costs: [...f.costs, newCost()] }))} style={{ ...link, color: T.brand, marginTop: 8 }}>+ Adicionar custo</button>
                <div style={{ fontSize: 11.5, color: T.muted, marginTop: 6, lineHeight: 1.45 }}>"Recorrente" usa um lançamento que já se repete em Transações (ex.: condomínio). "Por ano" é para IPVA, IPTU e seguro: informe o valor do ano, o mês e em quantas vezes.</div>
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => setForm(null)} style={{ ...ghost, flex: 1 }}>Cancelar</button>
                <button onClick={submit} disabled={busy} style={{ ...primary, flex: 1, opacity: busy ? 0.6 : 1 }}>{busy ? 'Salvando…' : 'Salvar'}</button>
              </div>
            </div>
          </Modal>
        )
      })()}
    </>
  )
}
