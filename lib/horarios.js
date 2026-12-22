import { supabaseAdmin as supabase } from '@/lib/supabaseAdmin'
import { getHorariosDefault } from '@/lib/slots'

// Helpers de horarios SOLO para el servidor (route handlers en app/api).
// Usan supabaseAdmin: nunca importar desde un componente 'use client'.
// Las reglas puras de slots (duraciones, horas corridas) están en lib/slots.js.

// "Ahora" corrido a hora argentina (UTC-3)
export function getNowArgentina() {
  return new Date(Date.now() - 3 * 60 * 60 * 1000)
}

// Fecha de hoy en Argentina como YYYY-MM-DD
export function getHoyArgentina() {
  return getNowArgentina().toISOString().split('T')[0]
}

// Horarios del día: si hay excepción manda la excepción, si no los default.
// La regla de los default (domingo [], lunes HORARIOS_LUNES) está en lib/slots.js.
export async function getHorariosParaFecha(fecha) {
  const { data } = await supabase
    .from('excepciones_horarios')
    .select('horarios')
    .eq('fecha', fecha)
    .single()
  if (data) return data.horarios
  return getHorariosDefault(fecha)
}

// Bloqueos cargados por el barbero para una fecha.
// Devuelve { diaEntero, horas } con las horas normalizadas a HH:MM.
export async function getBloqueos(fecha) {
  const { data, error } = await supabase
    .from('bloqueos')
    .select('hora')
    .eq('fecha', fecha)

  if (error) throw error

  const filas = data || []
  return {
    diaEntero: filas.some(b => b.hora === null),
    horas: filas.filter(b => b.hora !== null).map(b => b.hora.slice(0, 5)),
  }
}
