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
