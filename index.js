/**
 * Host half: the client reports its geometry decisions here while the split is
 * being brought up, so a browser-side failure is observable instead of silent.
 * It also earns the bundle its Loader row (the equal split itself is pure
 * browser layout).
 *
 * The route shares Connection's browser-session admission with `/api`, so only
 * this page can append to the log.
 */
import { appendFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** Stable Cordis plugin name. */
export const name = 'dsh-even-split'

/** Route prefix claimed on the application HTTP server. */
const ROUTE_PREFIX = '/even-split/log'

/** Largest accepted diagnostic body. */
const MAX_BODY_BYTES = 256 * 1024

/** Where the browser writes its diagnostic lines. */
const LOG_PATH = join(tmpdir(), 'dsh-even-split.log')

/** Services the diagnostic route needs. */
export const inject = ['webServer', 'connection']

/**
 * Append one diagnostic record.
 * @param entry - JSON-serializable record.
 */
function record(entry) {
  try {
    appendFileSync(LOG_PATH, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`)
  } catch {
    // Diagnostics must never break the plugin.
  }
}

/**
 * Mount the diagnostic route.
 * @param ctx - Host plugin context.
 */
export function apply(ctx) {
  record({ phase: 'host-active' })
  const route = {
    kind: 'prefix',
    path: ROUTE_PREFIX,
    handler: (req, res) => { void handle(ctx, req, res) },
  }
  ctx.effect(() => ctx.webServer.register(route), 'even-split: diagnostic route')
}

/**
 * Admit, parse, and append browser diagnostics.
 * @param ctx - Host plugin context.
 * @param req - incoming request.
 * @param res - response to settle.
 */
async function handle(ctx, req, res) {
  const admission = ctx.connection.admit(req)
  if ('rejection' in admission) {
    record({ phase: 'rejected', status: admission.rejection })
    res.writeHead(admission.rejection, { 'cache-control': 'no-store' })
    res.end()
    return
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { allow: 'POST', 'cache-control': 'no-store' })
    res.end()
    return
  }
  try {
    const body = await readBody(req, MAX_BODY_BYTES)
    const payload = JSON.parse(body.toString('utf8'))
    const entries = Array.isArray(payload?.entries) ? payload.entries : [payload]
    for (const entry of entries.slice(0, 200)) record({ phase: 'client', ...entry })
    res.writeHead(204, { 'cache-control': 'no-store' })
    res.end()
  } catch (error) {
    record({ phase: 'bad-report', message: error instanceof Error ? error.message : String(error) })
    res.writeHead(400, { 'cache-control': 'no-store' })
    res.end()
  }
}

/**
 * Read a bounded request body.
 * @param req - incoming request.
 * @param maxBytes - inclusive byte cap.
 * @returns the complete body.
 */
function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > maxBytes) {
        reject(new Error('diagnostic body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => { resolve(Buffer.concat(chunks)) })
    req.on('error', reject)
  })
}
