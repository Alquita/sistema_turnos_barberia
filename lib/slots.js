// Reglas de slots compartidas entre el front (/turno) y las API routes.
// Funciones puras: sin Supabase, se pueden importar desde 'use client'.

// Cantidad de horas corridas que ocupa cada servicio
export const DURACIONES = {
  corte: 1, corte_barba: 1, barba: 1,
  globales: 3, mechas: 3, permanente: 3,
}

// Suma n horas a "HH:MM" (ej: sumarHoras('16:30', 2) -> '18:30')
export function sumarHoras(hora, n) {
  const [h, m] = hora.slice(0, 5).split(':').map(Number)
  const total = h * 60 + m + n * 60
  const hh = String(Math.floor(total / 60)).padStart(2, '0')
  const mm = String(total % 60).padStart(2, '0')
  return `${hh}:${mm}`
}

// Horas reales que ocupa un servicio que arranca a horaInicio:
// hora, hora+1, hora+2... (corridas, no por índice).
// Un turno de 3h a las 11:00 ocupa 11:00, 12:00 y 13:00.
export function horasQueOcupa(horaInicio, duracion = 1) {
  const base = horaInicio.slice(0, 5)
  return Array.from({ length: duracion }, (_, i) => sumarHoras(base, i))
}

// El servicio entra si todas las horas que ocupa existen en los horarios del día
export function entraEnHorarios(horaInicio, duracion, horariosDia) {
  return horasQueOcupa(horaInicio, duracion).every(h => horariosDia.includes(h))
}

// Día de la semana (0 = domingo) de un "YYYY-MM-DD".
// Se calcula en UTC al mediodía para que no dependa de la zona del navegador.
export function diaSemana(fecha) {
  return new Date(fecha + 'T12:00:00Z').getUTCDay()
}

// Horarios de los lunes.
// PENDIENTE: completar con lo que diga Uriel (ej: ['16:00', '17:00', ...]).
// Mientras esté vacío, los lunes no se pueden reservar ni aparecen en /turno.
export const HORARIOS_LUNES = []

// Días que se trabajan: lunes (1) a sábado (6). El domingo no.
export function esDiaLaboral(fecha) {
  const dia = diaSemana(fecha)
  return dia >= 1 && dia <= 6
}

// Horarios por defecto de un día (sin excepción).
// Domingo no se trabaja: [].
export function getHorariosDefault(fecha) {
  const horariosTarde = ['16:00', '17:00', '18:00', '19:00', '20:00']
  const horariosMañana = ['08:00', '09:00', '10:00', '11:00']
  const dia = diaSemana(fecha)
  if (dia === 0) return []
  if (dia === 1) return [...HORARIOS_LUNES]
  if (dia === 6) return ['08:00', '09:00', '10:00', '11:00', '14:00', '15:00']
  if (dia === 2 || dia === 4) return [...horariosMañana, ...horariosTarde]
  return horariosTarde
}

// Fecha de hoy en Argentina (UTC-3) como YYYY-MM-DD, sin importar la zona del navegador
export function hoyArgentinaISO() {
  return new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().split('T')[0]
}

// Próximas n fechas (YYYY-MM-DD) arrancando hoy en Argentina.
// Todo en UTC: el string y el día de la semana siempre salen del mismo día.
export function proximasFechas(n) {
  const base = new Date(hoyArgentinaISO() + 'T12:00:00Z')
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(base)
    d.setUTCDate(base.getUTCDate() + i)
    return d.toISOString().split('T')[0]
  })
}
