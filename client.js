/**
 * Even split 鈥?Client half.
 *
 * The frame solves three grid tracks itself (`AppFrame`, ui-layout): a fixed
 * sidebar track, a protected centre, and a right column whose width is the
 * stored `rightbar` preference 鈥?`computeColumns` narrows it to
 * `min(viewport - sidebar - 400, clamp(preference, 300, 0.7 * viewport))`.
 * Nothing on the public `ctx.layout` face sets that preference; the frame's own
 * drag handle does, through the store action behind `ctx.layout.panels`.
 *
 * This plugin keeps the divider at the midpoint of the space left of the
 * sidebar, so the conversation and the file panel are always two equal halves
 * and both grow when the left Sidebar collapses:
 *
 * 1. Read the three *used* track widths from the frame's computed
 *    `grid-template-columns` (Chromium resolves them to px).
 * 2. Ask the layout store for half of `centre + right`. `computeColumns` then
 *    lands centre and right at that same half down to an 800px span, below
 *    which the centre keeps its 400px floor and the right column takes the
 *    remainder 鈥?the frame's own squeeze rule, unchanged.
 * 3. Follow the frame: a ResizeObserver for window changes, a MutationObserver
 *    on the frame's attributes for sidebar toggles, panel opens, and fullscreen
 *    flips. The right column's idle drag handle is hidden, because every drag it
 *    accepted would be undone on the next frame; disable this plugin to resize
 *    the column by hand again.
 *
 * The store action is reached through `ctx.layout.panels`, a property the
 * layout controller keeps private in TypeScript but publishes at runtime. A
 * release that removes it leaves this plugin inert rather than broken: the
 * guard below simply never asks for a width.
 *
 * Every decision is reported to the bundle's Host half (`/even-split/log`) while
 * this is being brought up, because a browser-side no-op is otherwise
 * indistinguishable from a plugin that never loaded.
 */

/** Stable plugin identity, also the style element's owner. */
const PLUGIN_ID = 'dsh-even-split'

/** The right column's grid item; its parent is the frame that owns the tracks. */
const COLUMN_SELECTOR = '[data-rightbar-col]'

/** The frame's right resize handle: hidden, since the split is not user-resizable here. */
const HANDLE_SELECTOR = '[data-side="rightbar"]'

/** Host route receiving the diagnostics. */
const LOG_URL = '/even-split/log'

/** Below this many px, re-asking the store cannot move the layout. */
const EPSILON = 2

/** Diagnostic entries this page may still send. */
let budget = 160

/** Pending diagnostic entries. */
let queue = []

/** Flush timer handle. */
let flushTimer = 0

/**
 * Queue one diagnostic record; flushed in batches so a burst costs one request.
 * @param entry - JSON-serializable record.
 */
function report(entry) {
  if (budget <= 0) return
  budget -= 1
  queue.push(entry)
  if (queue.length > 40) queue.shift()
  if (flushTimer !== 0) return
  flushTimer = setTimeout(() => {
    flushTimer = 0
    const entries = queue
    queue = []
    if (entries.length === 0) return
    fetch(LOG_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ entries }),
    }).catch(() => {})
  }, 500)
}

/**
 * Parse the computed `grid-template-columns` of the frame.
 * @param value - resolved track sizes, such as `280px 640px 320px`.
 * @returns the three widths, or null for any other shape.
 */
function parseTracks(value) {
  if (typeof value !== 'string') return null
  const parts = value.trim().split(/\s+/).map(part => Number.parseFloat(part))
  if (parts.length !== 3) return null
  return parts.some(width => !Number.isFinite(width)) ? null : parts
}

/**
 * The right column width that makes both halves equal.
 * @param center - the centre track's used width.
 * @param right - the right track's used width; 0 while the column is closed.
 * @returns the requested width, or null when the column has no track.
 */
function desiredRight(center, right) {
  if (!(right > 0) || !(center > 0)) return null
  return Math.round((center + right) / 2)
}

/**
 * Whether the right column's own handle holds a drag right now, so the sync
 * never fights a gesture (the handle is hidden, but a future frame may show it).
 * @returns true while that handle is being dragged.
 */
function rightHandleDragging() {
  return document.querySelector(`${HANDLE_SELECTOR}[data-dragging]`) !== null
}

window.__ModuleLoader__.load({
  id: PLUGIN_ID,
  factory() {
    /** Client services this plugin needs: the layout controller. */
    const inject = ['layout']

    /**
     * Keep the split even for the lifetime of the plugin.
     * @param ctx - client Cordis context carrying `ctx.layout`.
     */
    function apply(ctx) {
      if (typeof document === 'undefined') return

      // Debug handle: a headless harness drives the column through the same
      // services the page uses. Local page only; it exposes nothing new.
      try {
        window.__dshDebug = Object.assign(window.__dshDebug ?? {}, { evenSplit: ctx })
      } catch { /* frozen window */ }

      const panels = ctx?.layout?.panels
      report({
        phase: 'apply',
        hasLayout: ctx?.layout !== undefined && ctx?.layout !== null,
        hasPanels: panels !== undefined && panels !== null,
        hasSetter: typeof panels?.setRightbar === 'function',
      })

      ctx.effect(() => {
        const tag = document.createElement('style')
        tag.dataset.plugin = PLUGIN_ID
        tag.dataset.pluginCss = `${PLUGIN_ID}/handle.css`
        tag.textContent = `${HANDLE_SELECTOR} { display: none !important; }\n`
        document.head.appendChild(tag)
        return () => { tag.remove() }
      }, 'even-split: hide the rightbar drag handle')

      ctx.effect(() => {
        let frame = null
        let frameObserver = null
        let resizeObserver = null
        let raf = 0
        let poll = 0
        let heartbeat = 0
        let pending = null
        let last = null
        const stats = { syncs: 0, requests: 0, mutations: 0 }

        /** Fold this frame's changes into one sync per animation frame. */
        const schedule = () => {
          if (raf !== 0) return
          raf = requestAnimationFrame(() => { raf = 0; sync() })
        }

        /**
         * Request the equal split once for the current geometry.
         *
         * A request the layout refuses (the centre floor or the store's clamp
         * bounds the width) must not be repeated for the same geometry, or the
         * two halves would trade commits forever; `pending` holds the one
         * outstanding request and is cleared whenever the tracks move.
         */
        const sync = () => {
          stats.syncs += 1
          try {
            if (frame === null || !frame.isConnected) {
              report({ phase: 'sync', action: 'rebind' })
              bind()
              startPoll()
              return
            }
            if (rightHandleDragging()) { report({ phase: 'sync', action: 'dragging' }); return }
            // The frame eases its tracks across a sidebar toggle; the computed
            // widths are interpolated until it settles, so sync only at the ends.
            if (frame.hasAttribute('data-animating')) { report({ phase: 'sync', action: 'animating' }); return }
            const raw = getComputedStyle(frame).gridTemplateColumns
            const tracks = parseTracks(raw)
            if (tracks === null) { report({ phase: 'sync', action: 'unparsed', raw }); return }
            const want = desiredRight(tracks[1], tracks[2])
            if (last === null || last[0] !== tracks[0] || last[1] !== tracks[1] || last[2] !== tracks[2]) pending = null
            last = tracks
            if (want === null) { pending = null; report({ phase: 'sync', action: 'closed', tracks }); return }
            if (Math.abs(tracks[2] - want) < EPSILON) { pending = null; report({ phase: 'sync', action: 'even', tracks }); return }
            if (pending === want) { report({ phase: 'sync', action: 'held', tracks, want }); return }
            if (typeof ctx?.layout?.panels?.setRightbar !== 'function') {
              pending = want
              report({ phase: 'sync', action: 'no-setter', tracks, want })
              return
            }
            pending = want
            stats.requests += 1
            report({ phase: 'sync', action: 'request', tracks, want })
            ctx.layout.panels.setRightbar(want)
          } catch (error) {
            report({ phase: 'error', at: 'sync', message: error instanceof Error ? error.message : String(error) })
          }
        }

        /**
         * Find the frame the columns live in.
         * @returns the frame element, or null before the shell renders it.
         */
        function findFrame() {
          const column = document.querySelector(COLUMN_SELECTOR)
          return column === null ? null : column.parentElement
        }

        /** Poll once a second while the shell has not mounted its frame yet. */
        function startPoll() {
          if (poll !== 0) return
          if (findFrame() !== null) { bind(); return }
          poll = setInterval(() => {
            if (findFrame() === null) return
            stopPoll()
            bind()
          }, 1000)
        }

        /** Stop the mounting poll once the frame is bound. */
        function stopPoll() {
          if (poll === 0) return
          clearInterval(poll)
          poll = 0
        }

        /** (Re)attach both observers to the frame the columns belong to. */
        function bind() {
          const next = findFrame()
          if (next === null) { startPoll(); return }
          if (next === frame) return
          frameObserver?.disconnect()
          frameObserver = null
          resizeObserver?.disconnect()
          resizeObserver = null
          frame = next
          stopPoll()
          const column = document.querySelector(COLUMN_SELECTOR)
          report({
            phase: 'bind',
            hasColumn: column !== null,
            prevIsCentre: column !== null && column.previousElementSibling !== null,
            sample: getComputedStyle(frame).gridTemplateColumns,
          })
          resizeObserver = new ResizeObserver(schedule)
          resizeObserver.observe(frame)
          frameObserver = new MutationObserver(() => {
            stats.mutations += 1
            schedule()
          })
          frameObserver.observe(frame, {
            attributes: true,
            attributeFilter: ['style', 'data-animating', 'data-sidebar-collapsed', 'data-rightbar-collapsed', 'data-rightbar-fullscreen'],
          })
          schedule()
        }

        heartbeat = setInterval(() => {
          report({ phase: 'heartbeat', ...stats })
          stats.syncs = 0
          stats.requests = 0
          stats.mutations = 0
        }, 2000)

        bind()
        startPoll()

        return () => {
          if (raf !== 0) cancelAnimationFrame(raf)
          if (heartbeat !== 0) clearInterval(heartbeat)
          stopPoll()
          frameObserver?.disconnect()
          resizeObserver?.disconnect()
          frame = null
        }
      }, 'even-split: equal split')
    }

    return { inject, apply }
  },
})
