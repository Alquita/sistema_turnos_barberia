'use client'

import { useState, useEffect, useRef } from 'react'
import emailjs from '@emailjs/browser'
import toast from 'react-hot-toast'
import { supabase } from '../../../lib/supabase'
import { horasQueOcupa, getHorariosDefault, proximasFechas, esDiaLaboral } from '../../../lib/slots'
import styles from './turno.module.css'

const SERVICIOS = [
  { id: 'corte', icon: '/icons/scissors.svg', nombre: 'Corte de pelo', precio: '$16.000', duracion: 1 },
  { id: 'corte_barba', icon: '/icons/crown.svg', nombre: 'Corte + Barba', precio: '$25.000', duracion: 1 },
  { id: 'barba', icon: '/icons/user-check.svg', nombre: 'Solo Barba', precio: '$11.000', duracion: 1 },
  { id: 'globales', icon: '/icons/sparkles.svg', nombre: 'Globales', precio: '$60.000', duracion: 3 },
  { id: 'mechas', icon: '/icons/droplet.svg', nombre: 'Mechas', precio: '$50.000', duracion: 3 },
  { id: 'permanente', icon: '/icons/waves.svg', nombre: 'Permanente', precio: '$50.000', duracion: 3 },
]

const PAISES = [
  { codigo: 'AR +54 9', valor: '549', bandera: '/flags/ar.svg', placeholder: '3584001234', largo: 10 },
  { codigo: 'UY +598', valor: '598', bandera: '/flags/uy.svg', placeholder: '91234567', largo: 8 },
  { codigo: 'BO +591', valor: '591', bandera: '/flags/bo.svg', placeholder: '71234567', largo: 8 },
  { codigo: 'CL +56', valor: '56', bandera: '/flags/cl.svg', placeholder: '912345678', largo: 9 },
  { codigo: 'PY +595', valor: '595', bandera: '/flags/py.svg', placeholder: '981234567', largo: 9 },
  { codigo: 'BR +55', valor: '55', bandera: '/flags/br.svg', placeholder: '11912345678', largo: 11 },
  { codigo: 'ES +34', valor: '34', bandera: '/flags/es.svg', placeholder: '612345678', largo: 9 },
]

const SERVICE_ID = process.env.NEXT_PUBLIC_EMAILJS_SERVICE_ID
const TEMPLATE_BARBERO = process.env.NEXT_PUBLIC_EMAILJS_TEMPLATE_BARBERO
const TEMPLATE_CLIENTE = process.env.NEXT_PUBLIC_EMAILJS_TEMPLATE_CLIENTE
const PUBLIC_KEY = process.env.NEXT_PUBLIC_EMAILJS_PUBLIC_KEY

function getNowArgentina() {
  const now = new Date()
  const utc = now.getTime() + now.getTimezoneOffset() * 60000
  return new Date(utc - 3 * 60 * 60 * 1000)
}

function esTurnoDeshabilitado(fechaTurno, horaTurno) {
  const ahora = getNowArgentina()
  const [h, m] = horaTurno.split(':').map(Number)
  const turno = new Date(fechaTurno + 'T00:00:00')
  turno.setHours(h, m, 0, 0)
  const diffMs = turno.getTime() - ahora.getTime()
  return diffMs < 30 * 60 * 1000
}

function getHorariosParaDia(fecha, excepcionesMap = {}) {
  if (!fecha) return []
  if (excepcionesMap[fecha]) return excepcionesMap[fecha]
  return getHorariosDefault(fecha)
}

// bloqueos = { dias: Set de fechas bloqueadas enteras, horas: { [fecha]: ['HH:MM'] } }
const BLOQUEOS_VACIOS = { dias: new Set(), horas: {} }

const DIAS_A_MOSTRAR = 14

// ocupadosPorFecha = { [fecha]: ['HH:MM'] } con las horas reales que ocupa cada turno
function getFechasDisponibles(excepcionesMap = {}, bloqueos = BLOQUEOS_VACIOS, ocupadosPorFecha = {}) {
  const fechas = []
  // El día de la semana sale del mismo string de la fecha (antes se mezclaba
  // getDay() local con toISOString() en UTC y de noche se corrían los días)
  for (const fecha of proximasFechas(DIAS_A_MOSTRAR)) {
    // Lunes a sábado
    if (!esDiaLaboral(fecha)) continue
    // Día bloqueado entero: no aparece
    if (bloqueos.dias.has(fecha)) continue
    const horarios = getHorariosParaDia(fecha, excepcionesMap)
    const horasBloqueadas = bloqueos.horas[fecha] || []
    const horasOcupadas = ocupadosPorFecha[fecha] || []
    // El día aparece solo si le queda al menos un horario que no esté pasado,
    // bloqueado ni ocupado
    const hayDisponibles = horarios.some(h =>
      !esTurnoDeshabilitado(fecha, h) && !horasBloqueadas.includes(h) && !horasOcupadas.includes(h)
    )
    if (hayDisponibles) fechas.push(fecha)
  }
  return fechas
}

// Horas que ocupa un turno según la duración de su servicio
// (un turno de 3h a las 16:00 ocupa 16, 17 y 18)
function horasDeTurno(t) {
  const srv = SERVICIOS.find(s => s.id === t.servicio)
  return horasQueOcupa(t.hora, srv?.duracion || 1)
}

// Horas ocupadas de una fecha
async function traerOcupados(fecha) {
  const res = await fetch(`/api/disponibilidad?fecha=${fecha}`)
  const data = await res.json()
  const horas = []
  data.ocupados?.forEach(t => horasDeTurno(t).forEach(h => horas.push(h)))
  return [...new Set(horas)]
}

// Horas ocupadas de los próximos 14 días en una sola consulta.
// Devuelve { [fecha]: ['HH:MM'] }
async function traerOcupadosRango() {
  const rango = proximasFechas(DIAS_A_MOSTRAR)
  const res = await fetch(`/api/disponibilidad?desde=${rango[0]}&hasta=${rango[rango.length - 1]}`)
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'Error al traer ocupados')

  const porFecha = {}
  data.ocupados?.forEach(t => {
    if (!porFecha[t.fecha]) porFecha[t.fecha] = new Set()
    horasDeTurno(t).forEach(h => porFecha[t.fecha].add(h))
  })
  return Object.fromEntries(Object.entries(porFecha).map(([f, horas]) => [f, [...horas]]))
}

// Bloqueos del barbero para los próximos 14 días (solo fecha y hora son públicas)
async function traerBloqueos() {
  const rango = proximasFechas(DIAS_A_MOSTRAR)
  const { data, error } = await supabase
    .from('bloqueos')
    .select('fecha, hora')
    .gte('fecha', rango[0])
    .lte('fecha', rango[rango.length - 1])
  if (error) throw error

  const dias = new Set()
  const horas = {}
  data?.forEach(b => {
    if (b.hora === null) {
      dias.add(b.fecha)
    } else {
      if (!horas[b.fecha]) horas[b.fecha] = []
      horas[b.fecha].push(b.hora.slice(0, 5))
    }
  })
  return { dias, horas }
}

const DIAS_ES = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
const MESES_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

export default function Turno() {
  const [form, setForm] = useState({
    nombre: '', telefono: '', email: '', servicio: '', fecha: '', hora: '', direccion: ''
  })
  const [paisSeleccionado, setPaisSeleccionado] = useState(PAISES[0])
  const [aceptaTerminos, setAceptaTerminos] = useState(false)
  const [horariosOcupados, setHorariosOcupados] = useState([])
  const [enviado, setEnviado] = useState(false)
  const [cargando, setCargando] = useState(false)
  const [ahora, setAhora] = useState(getNowArgentina())
  const [excepciones, setExcepciones] = useState({})
  const [bloqueos, setBloqueos] = useState(BLOQUEOS_VACIOS)
  const [ocupadosPorFecha, setOcupadosPorFecha] = useState({})
  // Hasta que lleguen bloqueos y ocupados no mostramos fechas, así no aparecen
  // días llenos que después desaparecen
  const [cargandoFechas, setCargandoFechas] = useState(true)

  useEffect(() => {
    const interval = setInterval(() => {
      setAhora(getNowArgentina())
    }, 10000)
    return () => clearInterval(interval)
  }, [])

  useEffect(() => {
    supabase
      .from('excepciones_horarios')
      .select('fecha, horarios')
      .then(({ data }) => {
        const map = {}
        data?.forEach(e => { map[e.fecha] = e.horarios })
        setExcepciones(map)
      })
  }, [])

  useEffect(() => {
    // Cada uno por separado: si falla uno, el otro igual se aplica.
    // Si fallan, las fechas se muestran igual y la vista del día + /api/reserva
    // siguen frenando los horarios tomados.
    Promise.allSettled([
      traerBloqueos().then(setBloqueos),
      traerOcupadosRango().then(setOcupadosPorFecha),
    ]).then(resultados => {
      resultados.forEach(r => {
        if (r.status === 'rejected') console.error('Error al traer disponibilidad:', r.reason)
      })
      setCargandoFechas(false)
    })
  }, [])

  const [dropdownOpen, setDropdownOpen] = useState(false)
  const dropdownRef = useRef(null)

  useEffect(() => {
    const handleClick = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

  const [servDropdownOpen, setServDropdownOpen] = useState(false)
  const servDropdownRef = useRef(null)

  useEffect(() => {
    const handleClick = (e) => {
      if (servDropdownRef.current && !servDropdownRef.current.contains(e.target)) {
        setServDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

  const [datosGuardados, setDatosGuardados] = useState(false)

  useEffect(() => {
    try {
      const saved = localStorage.getItem('cliente_cepeha')
      if (saved) {
        const data = JSON.parse(saved)
        setForm(prev => ({ ...prev, ...data }))
        setDatosGuardados(true)
      }
    } catch {}
  }, [])

  const fechas = getFechasDisponibles(excepciones, bloqueos, ocupadosPorFecha)
  const horarios = getHorariosParaDia(form.fecha, excepciones)
  const horasBloqueadasDia = bloqueos.horas[form.fecha] || []
  const duracionSel = SERVICIOS.find(s => s.id === form.servicio)?.duracion || 1

  // El servicio elegido entra a hora h si todas sus horas corridas existen ese día
  // y ninguna está ocupada ni bloqueada
  function servicioEntra(h) {
    return horasQueOcupa(h, duracionSel).every(x =>
      horarios.includes(x) && !horariosOcupados.includes(x) && !horasBloqueadasDia.includes(x)
    )
  }

  useEffect(() => {
    if (!form.fecha) return
    // Si el usuario cambia de fecha antes de que llegue la respuesta, se descarta
    let vigente = true
    traerOcupados(form.fecha)
      .then(horas => { if (vigente) setHorariosOcupados(horas) })
      .catch(err => console.error('Error al traer ocupados:', err))
    return () => { vigente = false }
  }, [form.fecha])

  useEffect(() => {
    if (form.hora && form.fecha && esTurnoDeshabilitado(form.fecha, form.hora)) {
      setForm(prev => ({ ...prev, hora: '' }))
      toast.error('El horario seleccionado ya no está disponible.')
    }
  }, [ahora])

  const handleSubmit = async (e) => {
    e.preventDefault()

    if (!form.nombre.trim()) return toast.error('Ingresá tu nombre completo')
    if (!form.telefono.trim()) return toast.error('Ingresá tu teléfono')
    if (!form.email.trim()) return toast.error('Ingresá tu email')
    if (!form.servicio) return toast.error('Elegí un servicio')
    if (!form.fecha) return toast.error('Seleccioná una fecha')
    if (!form.hora) return toast.error('Seleccioná un horario')
    if (!form.direccion.trim()) return toast.error('Ingresá tu dirección')
    if (!aceptaTerminos) return toast.error('Debés aceptar los términos para continuar')

    if (esTurnoDeshabilitado(form.fecha, form.hora)) {
      toast.error('Este horario ya no está disponible. Elegí otro.')
      setForm(prev => ({ ...prev, hora: '' }))
      return
    }

    setCargando(true)

    const horasARevisar = horasQueOcupa(form.hora, duracionSel)

    const telefonoCompleto = `${paisSeleccionado.valor}${form.telefono}`

    // El chequeo de colisión lo hace /api/reserva (devuelve 409 si el horario ya
    // fue tomado). Ya no leemos la tabla turnos desde el browser.
    const res = await fetch('/api/reserva', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...form, telefono: telefonoCompleto }),
    })
    const data = await res.json()

    if (!data.success) {
      if (res.status === 409) {
        toast.error(data.error || 'Ese turno ya fue reservado. Elegí otro horario.')
        setForm(prev => ({ ...prev, hora: '' }))
        // Volvemos a traer el estado real (turnos de esa fecha, bloqueos y
        // ocupados del rango para que la grilla de fechas también se actualice)
        const fechaRechazada = form.fecha
        Promise.all([traerOcupados(fechaRechazada), traerBloqueos(), traerOcupadosRango()])
          .then(([horas, bloq, ocupadosRango]) => {
            setHorariosOcupados(horas)
            setBloqueos(bloq)
            setOcupadosPorFecha(ocupadosRango)
            // Si con eso el día se llenó, sale de la grilla: lo deseleccionamos
            const sigue = getFechasDisponibles(excepciones, bloq, ocupadosRango).includes(fechaRechazada)
            if (!sigue) {
              setForm(prev => prev.fecha === fechaRechazada ? { ...prev, fecha: '', hora: '' } : prev)
              toast.error('Ese día ya no tiene horarios libres. Elegí otro.')
            }
          })
          .catch(err => console.error('Error al refrescar disponibilidad:', err))
      } else {
        toast.error(data.error || 'Hubo un error al guardar. Intentá de nuevo.')
      }
      setCargando(false)
      return
    }

    const servicioNombre = SERVICIOS.find(s => s.id === form.servicio)?.nombre || form.servicio

    const templateParams = {
      nombre: form.nombre,
      telefono: telefonoCompleto,
      email_cliente: form.email,
      servicio: servicioNombre,
      fecha: form.fecha,
      hora: form.hora,
      direccion: form.direccion,
      maps_link: data.mapsLink,
      cancel_link: data.cancelLink,
      cancel_link_barbero: data.cancelLinkBarbero,
      mensaje_extra: '',
    }

    try {
      await toast.promise(
        Promise.all([
          emailjs.send(SERVICE_ID, TEMPLATE_BARBERO, templateParams, PUBLIC_KEY),
          emailjs.send(SERVICE_ID, TEMPLATE_CLIENTE, templateParams, PUBLIC_KEY),
        ]),
        {
          loading: '✉ Enviando confirmación por email...',
          success: '¡Emails enviados! Revisá tu bandeja.',
          error: 'El turno se guardó pero hubo un error al enviar el email.',
        }
      )
    } catch (err) {
      console.error('EmailJS error:', err)
    }

    try {
      localStorage.setItem('cliente_cepeha', JSON.stringify({
        nombre: form.nombre,
        telefono: form.telefono,
        email: form.email,
        direccion: form.direccion,
      }))
    } catch {}

    setHorariosOcupados(prev => [...new Set([...prev, ...horasARevisar])])
    // Si reserva otro turno, la grilla de fechas ya tiene en cuenta este
    const fechaReservada = form.fecha
    setOcupadosPorFecha(prev => ({
      ...prev,
      [fechaReservada]: [...new Set([...(prev[fechaReservada] || []), ...horasARevisar])],
    }))
    setEnviado(true)
    setCargando(false)
  }

  const limpiarDatosGuardados = () => {
    try { localStorage.removeItem('cliente_cepeha') } catch {}
    setDatosGuardados(false)
  }

  const resetForm = () => {
    setEnviado(false)
    setAceptaTerminos(false)
    setForm({ nombre: '', telefono: '', email: '', servicio: '', fecha: '', hora: '', direccion: '' })
    setHorariosOcupados([])
  }

  if (enviado) return (
    <div className={styles.successWrap}>
      <div className={styles.successCard}>
        <div className={styles.checkCircle}>✓</div>
        <h2 className={styles.successTitle}>¡Turno confirmado!</h2>
        <p className={styles.successSub}>Te enviamos un email de confirmación con todos los detalles. Revisá tu bandeja de entrada.</p>
        <button onClick={resetForm} className={styles.btnSecondary}>Reservar otro turno</button>
      </div>
    </div>
  )

  return (
    <div className={styles.page}>
      <div className={styles.container}>
        <div className={styles.header}>
          <span className={styles.badge}>✂ Nuevo turno</span>
          <h1 className={styles.title}>Reservá tu turno</h1>
          <p className={styles.sub}>Lunes a Sábados · Río Cuarto</p>
        </div>

        <form onSubmit={handleSubmit} className={styles.form}>

          <div className={styles.row}>
            <div className={styles.field}>
              <label className={styles.label}>Nombre completo</label>
              <input name="nombre" value={form.nombre}
                onChange={e => setForm({...form, nombre: e.target.value})}
                placeholder="Juan García" className={styles.input} autoComplete="name" />
            </div>

            <div className={styles.field}>
              <label className={styles.label}>Teléfono / WhatsApp</label>
              <div className={styles.telefonoWrap}>
                <div className={styles.paisDropdown} ref={dropdownRef}>
                  <button type="button" className={styles.paisDropdownBtn}
                    onClick={() => setDropdownOpen(!dropdownOpen)}>
                    <img src={paisSeleccionado.bandera} alt="" className={styles.paisBandera} />
                    <span className={styles.paisDropdownText}>{paisSeleccionado.codigo}</span>
                    <svg className={`${styles.paisChevron} ${dropdownOpen ? styles.paisChevronOpen : ''}`} width="10" height="6" viewBox="0 0 10 6" fill="none">
                      <path d="M1 1L5 5L9 1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                  </button>
                  {dropdownOpen && (
                    <div className={styles.paisDropdownMenu}>
                      {PAISES.map(p => (
                        <button key={p.valor} type="button"
                          className={`${styles.paisDropdownItem} ${p.valor === paisSeleccionado.valor ? styles.paisDropdownItemActive : ''}`}
                          onClick={() => {
                            setPaisSeleccionado(p)
                            setForm({...form, telefono: ''})
                            setDropdownOpen(false)
                          }}>
                          <img src={p.bandera} alt="" className={styles.paisBandera} />
                          <span>{p.codigo}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <input
                  name="telefono"
                  value={form.telefono}
                  onChange={e => {
                    const val = e.target.value.replace(/\D/g, '').slice(0, paisSeleccionado.largo)
                    setForm({...form, telefono: val})
                  }}
                  placeholder={paisSeleccionado.placeholder}
                  className={styles.telefonoInput}
                  inputMode="numeric"
                  autoComplete="tel"
                />
              </div>
              <span className={styles.hint}>Sin el 0 ni el 15. Ej: {paisSeleccionado.placeholder}</span>
            </div>
          </div>

          <div className={styles.field}>
            <label className={styles.label}>Email</label>
            <input type="email" name="email" value={form.email}
              onChange={e => setForm({...form, email: e.target.value})}
              placeholder="tucorreo@gmail.com" className={styles.input} autoComplete="email" />
            <span className={styles.hint}>Te enviamos la confirmación y el link para cancelar a este correo.</span>
          </div>

          <div className={styles.field}>
            <label className={styles.label}>Servicio</label>
            <div className={styles.servDropdown} ref={servDropdownRef}>
              <button type="button"
                className={`${styles.servDropdownBtn} ${form.servicio ? styles.servDropdownBtnActive : ''}`}
                onClick={() => setServDropdownOpen(!servDropdownOpen)}>
                {(() => {
                  const sel = SERVICIOS.find(s => s.id === form.servicio)
                  return sel ? (
                    <>
                      <img src={sel.icon} alt="" className={styles.servIcon} />
                      <span className={styles.servText}>{sel.nombre}</span>
                      <span className={styles.servPrice}>{sel.precio}</span>
                    </>
                  ) : (
                    <span className={styles.servPlaceholder}>Elegí un servicio</span>
                  )
                })()}
                <svg className={`${styles.servChevron} ${servDropdownOpen ? styles.servChevronOpen : ''}`} width="12" height="8" viewBox="0 0 12 8" fill="none">
                  <path d="M1 1L6 6L11 1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </button>
              {servDropdownOpen && (
                <div className={styles.servDropdownMenu}>
                  {SERVICIOS.map(s => (
                    <button key={s.id} type="button"
                      className={`${styles.servDropdownItem} ${form.servicio === s.id ? styles.servDropdownItemActive : ''}`}
                      onClick={() => {
                        setForm({...form, servicio: s.id, hora: ''})
                        setServDropdownOpen(false)
                      }}>
                      <img src={s.icon} alt="" className={styles.servIcon} />
                      <span className={styles.servDropdownItemText}>{s.nombre}</span>
                      <span className={styles.servDropdownItemPrice}>{s.precio}</span>
                      {s.duracion > 1 && <span className={styles.servDropdownItemTag}>⏱ {s.duracion}h</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className={styles.field}>
            <label className={styles.label}>Fecha</label>
            {cargandoFechas ? (
              <p className={styles.hint}>Cargando fechas...</p>
            ) : fechas.length === 0 ? (
              <p className={styles.hint}>No hay turnos libres en las próximas 2 semanas.</p>
            ) : (
              <div className={styles.fechasGrid}>
                {fechas.map(f => {
                  const d = new Date(f + 'T00:00:00')
                  return (
                    <button type="button" key={f}
                      onClick={() => setForm({...form, fecha: f, hora: ''})}
                      className={`${styles.fechaBtn} ${form.fecha === f ? styles.fechaBtnActive : ''}`}>
                      <span className={styles.fechaDia}>{DIAS_ES[d.getDay()]}</span>
                      <span className={styles.fechaNum}>{d.getDate()}</span>
                      <span className={styles.fechaMes}>{MESES_ES[d.getMonth()]}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {form.fecha && (
            <div className={styles.field}>
              <label className={styles.label}>Horario</label>
              {horarios.length === 0 ? (
                <p className={styles.hint}>No hay turnos disponibles este día.</p>
              ) : (
                <div className={styles.horariosGrid}>
                  {horarios.map(h => {
                    const ocupado = horariosOcupados.includes(h)
                    const pasado = esTurnoDeshabilitado(form.fecha, h)
                    // noEntra cubre: bloqueado, o al servicio le faltan horas / alguna está ocupada
                    const noEntra = !servicioEntra(h)
                    const deshabilitado = ocupado || pasado || noEntra
                    return (
                      <button type="button" key={h}
                        disabled={deshabilitado}
                        onClick={() => !deshabilitado && setForm({...form, hora: h})}
                        className={`${styles.horarioBtn} ${deshabilitado ? styles.horarioBtnOcupado : ''} ${form.hora === h ? styles.horarioBtnActive : ''}`}>
                        {h}
                        {ocupado && <span className={styles.ocupadoTag}>Ocupado</span>}
                        {!ocupado && (pasado || noEntra) && <span className={styles.ocupadoTag}>No disp.</span>}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          <div className={styles.field}>
            <label className={styles.label}>Dirección</label>
            <input name="direccion" value={form.direccion}
              onChange={e => setForm({...form, direccion: e.target.value})}
              placeholder="Ej: San Martín 456, Río Cuarto"
              className={styles.input} autoComplete="street-address" />
            <span className={styles.hint}>Solo realizamos servicios dentro de Río Cuarto.</span>
          </div>

          <div className={styles.terminosWrap}>
            <label className={styles.terminosLabel}>
              <input type="checkbox" checked={aceptaTerminos}
                onChange={e => setAceptaTerminos(e.target.checked)}
                className={styles.checkbox} />
              <span>
                Entiendo y acepto que <strong>Cepeha Fade Club se reserva el derecho de cancelar o reprogramar el turno</strong> en caso de que la dirección indicada se encuentre fuera del área de cobertura habitual, presente condiciones de acceso que comprometan la seguridad del profesional, o por causas de fuerza mayor debidamente justificadas. En tales casos, el prestador se compromete a notificar al cliente con la mayor anticipación posible a través de los medios de contacto proporcionados en esta reserva.
              </span>
            </label>
          </div>

          <button type="submit" disabled={cargando} className={styles.btnPrimary}>
            {cargando ? 'Enviando...' : 'Confirmar turno →'}
          </button>

          {datosGuardados && (
            <button type="button" onClick={limpiarDatosGuardados} className={styles.btnOlvidar}>
              Olvidar mis datos
            </button>
          )}

        </form>
      </div>
    </div>
  )
}