import { supabaseAdmin as supabase } from '@/lib/supabaseAdmin'
import { getNowArgentina, getHorariosParaFecha, getBloqueos } from '@/lib/horarios'
import { DURACIONES, horasQueOcupa, entraEnHorarios } from '@/lib/slots'

const REGEX_FECHA = /^\d{4}-\d{2}-\d{2}$/
const REGEX_HORA = /^([01]\d|2[0-3]):[0-5]\d$/

function esTurnoDeshabilitado(fecha, hora) {
  const ahora = getNowArgentina()
  const [h, m] = hora.split(':').map(Number)
  const turno = new Date(fecha + 'T00:00:00')
  turno.setHours(h, m, 0, 0)
  return (turno.getTime() - ahora.getTime()) < 30 * 60 * 1000
}

export async function POST(req) {
  const body = await req.json()
  const { nombre, telefono, servicio, fecha, hora, direccion, email } = body

  if (!nombre || !telefono || !servicio || !fecha || !hora || !direccion || !email) {
    return Response.json({ error: 'Faltan campos obligatorios' }, { status: 400 })
  }

  if (typeof fecha !== 'string' || !REGEX_FECHA.test(fecha) || typeof hora !== 'string' || !REGEX_HORA.test(hora)) {
    return Response.json({ error: 'Fecha u hora inválida' }, { status: 400 })
  }

  if (esTurnoDeshabilitado(fecha, hora)) {
    return Response.json({ error: 'El horario seleccionado ya no está disponible.' }, { status: 400 })
  }

  const duracion = DURACIONES[servicio] || 1
  const horariosDia = await getHorariosParaFecha(fecha)

  // La hora tiene que existir en los horarios de ese día (excepción o default)
  if (!horariosDia.includes(hora)) {
    return Response.json({ error: 'Ese horario no está disponible. Elegí otro.' }, { status: 409 })
  }

  // Servicios largos: hora, hora+1, hora+2 tienen que existir (horas corridas)
  if (!entraEnHorarios(hora, duracion, horariosDia)) {
    return Response.json({ error: `Este servicio dura ${duracion} horas seguidas y no entra en ese horario. Elegí otro.` }, { status: 409 })
  }

  const horasARevisar = horasQueOcupa(hora, duracion)

  // Bloqueos del barbero: día entero o alguna de las horas que ocupa el servicio
  let bloqueos
  try {
    bloqueos = await getBloqueos(fecha)
  } catch (err) {
    console.error('[reserva POST] bloqueos', err)
    return Response.json({ error: 'Error al verificar disponibilidad' }, { status: 500 })
  }

  if (bloqueos.diaEntero || horasARevisar.some(h => bloqueos.horas.includes(h))) {
    return Response.json({ error: 'Ese horario no está disponible. Elegí otro.' }, { status: 409 })
  }

  // Choque con turnos existentes: cada turno ocupa sus horas reales
  // (un turno de 3h a las 16:00 ocupa 16, 17 y 18)
  const { data: existentes, error: errExistentes } = await supabase
    .from('turnos')
    .select('hora, servicio')
    .eq('fecha', fecha)
    .eq('cancelado', false)

  if (errExistentes) {
    console.error('[reserva POST] existentes', errExistentes)
    return Response.json({ error: 'Error al verificar disponibilidad' }, { status: 500 })
  }

  const horasOcupadas = new Set()
  existentes?.forEach(t => {
    horasQueOcupa(t.hora, DURACIONES[t.servicio] || 1).forEach(h => horasOcupadas.add(h))
  })

  if (horasARevisar.some(h => horasOcupadas.has(h))) {
    return Response.json({ error: 'Ese horario ya fue reservado. Elegí otro.' }, { status: 409 })
  }

  const { data: turno, error: sbError } = await supabase
    .from('turnos')
    .insert([{ nombre, telefono, servicio, fecha, hora, direccion, email }])
    .select()
    .single()

  if (sbError) {
    console.error('[reserva POST]', sbError)
    return Response.json({ error: 'Error al guardar el turno' }, { status: 500 })
  }

  const baseUrl = process.env.NEXT_PUBLIC_URL
  const cancelLink = `${baseUrl}/cancelar?token=${turno.token_cancelacion}`
  const cancelLinkBarbero = `${baseUrl}/cancelar-barbero?token=${turno.token_cancelacion}`
  const mapsLink = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(direccion + ', Río Cuarto, Córdoba')}`

  return Response.json({
    success: true,
    token: turno.token_cancelacion,
    cancelLink,
    cancelLinkBarbero,
    mapsLink
  })
}
