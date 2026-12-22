import { supabaseAdmin as supabase } from '@/lib/supabaseAdmin'

// Devuelve los turnos ocupados para que la página pública pueda marcar los
// horarios que ya no están disponibles.
// Solo expone `fecha`, `hora` y `servicio`: nunca datos personales de otros clientes.
//
// Dos modos:
//   ?fecha=YYYY-MM-DD                  -> ocupados de ese día
//   ?desde=YYYY-MM-DD&hasta=YYYY-MM-DD -> ocupados del rango, en una sola consulta

const FORMATO_FECHA = /^\d{4}-\d{2}-\d{2}$/
// Tope del rango para que no se pueda pedir la tabla entera
const MAX_DIAS_RANGO = 31

function esFechaValida(fecha) {
  if (!fecha || !FORMATO_FECHA.test(fecha)) return false
  const d = new Date(fecha + 'T12:00:00Z')
  return !isNaN(d) && d.toISOString().startsWith(fecha)
}

function diasEntre(desde, hasta) {
  const a = new Date(desde + 'T12:00:00Z')
  const b = new Date(hasta + 'T12:00:00Z')
  return Math.round((b - a) / (24 * 60 * 60 * 1000))
}

export async function GET(req) {
  const { searchParams } = new URL(req.url)
  const fecha = searchParams.get('fecha')
  const desde = searchParams.get('desde')
  const hasta = searchParams.get('hasta')

  let consulta = supabase
    .from('turnos')
    .select('fecha, hora, servicio')
    .eq('cancelado', false)

  if (desde || hasta) {
    if (!esFechaValida(desde) || !esFechaValida(hasta)) {
      return Response.json({ error: 'Rango de fechas inválido' }, { status: 400 })
    }
    const dias = diasEntre(desde, hasta)
    if (dias < 0 || dias > MAX_DIAS_RANGO) {
      return Response.json({ error: `El rango tiene que ser de 0 a ${MAX_DIAS_RANGO} días` }, { status: 400 })
    }
    consulta = consulta.gte('fecha', desde).lte('fecha', hasta)
  } else if (fecha) {
    if (!esFechaValida(fecha)) {
      return Response.json({ error: 'Fecha inválida' }, { status: 400 })
    }
    consulta = consulta.eq('fecha', fecha)
  } else {
    return Response.json({ error: 'Falta la fecha' }, { status: 400 })
  }

  const { data, error } = await consulta

  if (error) {
    console.error('[disponibilidad GET]', error)
    return Response.json({ error: 'Error al consultar disponibilidad' }, { status: 500 })
  }

  return Response.json({ ocupados: data || [] })
}
