// Deployment-specific values stay outside the source tree and build artifacts.
import {isIP} from 'node:net'

function requireField(ok) {
  if (!ok) throw new Error('Deployment configuration rejected')
}
function endpoint(raw) {
  let url
  try { url = new URL(raw) } catch { requireField(false) }
  requireField(url.protocol === 'https:' && !url.username && !url.password && !url.port &&
    !url.search && !url.hash && !isIP(url.hostname) && url.hostname.includes('.') &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(url.hostname))
  return url
}
export function deployment(env) {
  const origin = env.TEACHER_ORIGIN || ''
  const payment = env.TEACHER_PAYMENT_URL || ''
  const pin = env.TEACHER_PAYMENT_HOST || ''
  const operator = env.TEACHER_OPERATOR || ''
  const email = env.TEACHER_CONTACT || ''
  if (origin) requireField(endpoint(origin).origin === origin)
  if (payment || pin) {
    const u = endpoint(payment)
    requireField(u.hostname === pin && payment === u.origin + u.pathname && u.pathname !== '/')
  }
  if (email) requireField(/^[A-Za-z0-9._+-]{1,64}@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}$/.test(email))
  if (operator) requireField(/^[\p{L}\p{N} （）()._-]{2,100}$/u.test(operator) && operator.trim() === operator)
  if (env.TEACHER_PUBLIC === '1') {
    requireField(origin && payment && operator && email)
    for (const host of [endpoint(origin).hostname, pin, email.split('@')[1]]) {
      requireField(!/(?:^|\.)(?:invalid|localhost|example|test|example\.(?:org|net|com))$/i.test(host))
    }
  }
  return Object.freeze({origin, payment, pin, operator, email})
}
export const current = deployment(process.env)
