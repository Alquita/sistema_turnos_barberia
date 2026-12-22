import { supabaseAdmin as supabase } from '@/lib/supabaseAdmin'
import { verificarToken } from '@/lib/barberoAuth'
import { getHoyArgentina } from '@/lib/horarios'
import { DURACIONES, horasQueOcupa } from '@/lib/slots'

const REGEX_FECHA = /^\d{4}-\d{2}-\d{2}$/
const REGEX_HORA = /^([01]\d|2[0-3]):[0-5]\d$/

function noAutorizado() {
  return Response.json({ error: 'No autorizado' }, { status: 401 })
}

// Lista los bloqueos de hoy en adelante (con motivo, por eso pide token)
export async function GET(req) {
  if (!verificarToken(req.headers.get('authorization'))) return noAutorizado()

  const { data, error } = await supabase
    .from('bloqueos')
    .select('id, fecha, hora, motivo')
    .gte('fecha', getHoyArgentina())
    .order('fecha', { ascending: true })
    .order('hora', { ascending: true, nullsFirst: true })

  if (error) {
    console.error('[bloqueos GET]', error)
    return Response.json({ error: 'Error al obtener bloqueos' }, { status: 500 })
  }

  const bloqueos = (data || []).map(b => ({ ...b, hora: b.hora ? b.hora.slice(0, 5) : null }))
  return Response.json({ bloqueos })
}

// Crea un bloqueo de día entero (horas vacío/null) o de algunos horarios.
// No cancela turnos: devuelve los que quedan pisados para que el barbero avise.
export async function POST(req) {
  if (!verificarToken(req.headers.get('authorization'))) return noAutorizado()

  let body
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: 'Body inválido' }, { status: 400 })
  }

  const { fecha, horas, motivo } = body || {}

  if (typeof fecha !== 'string' || !REGEX_FECHA.test(fecha) || isNaN(new Date(fecha + 'T00:00:00'))) {
    return Response.json({ error: 'Fecha inválida' }, { status: 400 })
  }
  if (fecha < getHoyArgentina()) {
    return Response.json({ error: 'No se puede bloquear una fecha pasada' }, { status: 400 })
  }
  if (horas != null && !Array.isArray(horas)) {
    return Response.json({ error: 'Horarios inválidos' }, { status: 400 })
  }

  const horasLimpias = [...new Set(horas || [])]
  if (horasLimpias.some(h => typeof h !== 'string' || !REGEX_HORA.test(h))) {
    return Response.json({ error: 'Formato de hora inválido (HH:MM)' }, { status: 400 })
  }

  const diaEntero = horasLimpias.length === 0
  const motivoLimpio = typeof motivo === 'string' && motivo.trim() ? motivo.trim().slice(0, 200) : null

  // Bloqueos que ya existen para esa fecha (para no duplicar)
  const { data: existentes, error: errExistentes } = await supabase
    .from('bloqueos')
    .select('id, hora')
    .eq('fecha', fecha)

  if (errExistentes) {
    console.error('[bloqueos POST] existentes', errExistentes)
    return Response.json({ error: 'Error al guardar el bloqueo' }, { status: 500 })
  }

  const yaDiaEntero = existentes.some(b => b.hora === null)
  const horasExistentes = existentes.filter(b => b.hora !== null).map(b => b.hora.slice(0, 5))

  if (diaEntero) {
    if (!yaDiaEntero) {
      const { error } = await supabase
        .from('bloqueos')
        .insert({ fecha, hora: null, motivo: motivoLimpio })
      // 23505 = ya existía (carrera con otro request): no es error
      if (error && error.code !== '23505') {
        console.error('[bloqueos POST] dia entero', error)
        return Response.json({ error: 'Error al guardar el bloqueo' }, { status: 500 })
      }
    }

    // Los bloqueos por hora de ese día quedan redundantes
    const { error: errBorrar } = await supabase
      .from('bloqueos')
      .delete()
      .eq('fecha', fecha)
      .not('hora', 'is', null)

    if (errBorrar) console.error('[bloqueos POST] limpiar horas', errBorrar)
  } else {
    if (yaDiaEntero) {
      return Response.json({ error: 'Ese día ya está bloqueado entero' }, { status: 409 })
    }

    const nuevas = horasLimpias.filter(h => !horasExistentes.includes(h))
    if (nuevas.length > 0) {
      const { error } = await supabase
        .from('bloqueos')
        .insert(nuevas.map(hora => ({ fecha, hora, motivo: motivoLimpio })))

      if (error && error.code !== '23505') {
        console.error('[bloqueos POST] horas', error)
        return Response.json({ error: 'Error al guardar el bloqueo' }, { status: 500 })
      }
    }
  }

  // Turnos activos que quedan dentro de lo bloqueado
  const { data: turnos, error: errTurnos } = await supabase
    .from('turnos')
    .select('id, nombre, telefono, fecha, hora, servicio')
    .eq('fecha', fecha)
    .eq('cancelado', false)
    .order('hora', { ascending: true })

  if (errTurnos) {
    // El bloqueo ya se guardó: avisamos que no se pudo chequear
    console.error('[bloqueos POST] turnos', errTurnos)
    return Response.json({ success: true, turnosAfectados: [], errorTurnos: true })
  }

  let afectados = turnos || []
  if (!diaEntero) {
    // Un turno pisa el bloqueo si alguna de sus horas reales está bloqueada
    // (mechas a las 16:00 ocupa 16, 17 y 18)
    afectados = afectados.filter(t =>
      horasQueOcupa(t.hora, DURACIONES[t.servicio] || 1).some(h => horasLimpias.includes(h))
    )
  }

  return Response.json({
    success: true,
    turnosAfectados: afectados.map(t => ({ ...t, hora: t.hora.slice(0, 5) })),
  })
}

// Desbloquea por id
export async function DELETE(req) {
  if (!verificarToken(req.headers.get('authorization'))) return noAutorizado()

  let body
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: 'Body inválido' }, { status: 400 })
  }

  const { id } = body || {}
  if (!id || typeof id !== 'string') {
    return Response.json({ error: 'Falta id' }, { status: 400 })
  }

  const { error } = await supabase.from('bloqueos').delete().eq('id', id)

  if (error) {
    console.error('[bloqueos DELETE]', error)
    return Response.json({ error: 'Error al desbloquear' }, { status: 500 })
  }

  return Response.json({ success: true })
}
