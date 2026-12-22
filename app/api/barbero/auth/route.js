import crypto from 'crypto'
import { verificarToken } from '@/lib/barberoAuth'

export async function POST(req) {
  const { password } = await req.json()

  if (password !== process.env.BARBERO_PASSWORD) {
    return Response.json({ error: 'Contraseña incorrecta' }, { status: 401 })
  }

  const timestamp = Date.now().toString()
  const payload = `${timestamp}:${password}`
  const signature = crypto.createHmac('sha256', password).update(payload).digest('hex')
  const token = `${timestamp}:${signature}`

  return Response.json({ token })
}

// Valida el token guardado en el panel (misma lógica que el resto de las rutas)
export async function GET(req) {
  if (!verificarToken(req.headers.get('authorization'))) {
    return Response.json({ error: 'Token inválido o expirado' }, { status: 401 })
  }

  return Response.json({ valid: true })
}
