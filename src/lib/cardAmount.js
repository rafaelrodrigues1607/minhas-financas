// Previsto da linha do cartão antes de importar a fatura: estimado (parcelas + assinaturas) ou manual (digitado pelo usuário).
// amount_manual = true impede que a estimativa sobrescreva o valor; a importação da fatura volta para false.
import { supabase } from './supabase.js'

let ready = null
export function hasManualColumn() {
  if (!ready) ready = supabase.from('transactions').select('amount_manual').limit(1).then(r => !r.error, () => false)
  return ready
}
