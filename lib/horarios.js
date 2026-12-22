import { supabaseAdmin as supabase } from '@/lib/supabaseAdmin'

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
// Domingo y lunes sin excepción no se trabaja: [].
export async function getHorariosParaFecha(fecha) {
  const { data } = await supabase
    .from('excepciones_horarios')
    .select('horarios')
    .eq('fecha', fecha)
    .single()
  if (data) return data.horarios

  const horariosTarde = ['16:00', '17:00', '18:00', '19:00', '20:00']
  const horariosMañana = ['08:00', '09:00', '10:00', '11:00']
  const dia = new Date(fecha + 'T00:00:00').getDay()
  if (dia === 0 || dia === 1) return []
  if (dia === 6) return ['08:00', '09:00', '10:00', '11:00', '14:00', '15:00']
  if (dia === 2 || dia === 4) return [...horariosMañana, ...horariosTarde]
  return horariosTarde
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
