// Data do pagamento: guardada quando a transação é marcada como paga (coluna paid_at).
// Se a coluna ainda não existe no banco, o pagamento funciona igual, só sem a data.
import { supabase } from './supabase.js'

let ready = null
export const paidAtReady = () => (ready ||= supabase.from('transactions').select('paid_at').limit(1).then(r => !r.error, () => false))
export const todayLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

// Botão "Pagar": marca como pago e guarda a data de hoje
export async function markTxPaid(tx) {
  const base = { status: 'paid', amount_actual: tx.amount_actual }
  if (await paidAtReady()) {
    const { error } = await supabase.from('transactions').update({ ...base, paid_at: todayLocal() }).eq('id', tx.id)
    if (!error) return
  }
  await supabase.from('transactions').update(base).eq('id', tx.id)
}
// Formulário ao salvar:
// - pendente: apaga a data do pagamento
// - pago com data escolhida no formulário (visual novo): usa a escolhida (vazia = sem data)
// - pago sem campo de data (visual clássico): mantém a que já existia; só põe hoje quando passou de pendente para pago
//   (editar uma transação que já estava paga, sem data, não inventa a data de hoje)
export async function paidAtPatch(status, current, prevStatus, chosen) {
  if (!(await paidAtReady())) return {}
  if (status !== 'paid') return { paid_at: null }
  if (chosen !== undefined) return { paid_at: chosen || null }
  if (current) return {}
  return prevStatus === 'paid' ? {} : { paid_at: todayLocal() }
}
