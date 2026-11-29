// Saldo futuro no app: o cálculo fica em projectionCore.js (também usado pelo servidor)
import { supabase } from './supabase.js'
import { loadProjectionData as load } from './projectionCore.js'
export { computeProjection, fromIdx } from './projectionCore.js'
export const loadProjectionData = (userId, startIdx, n) => load(supabase, userId, startIdx, n)
