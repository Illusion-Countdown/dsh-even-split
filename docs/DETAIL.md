# Even split

Keeps the right Sidebar panel and the conversation at equal widths, side by side, and keeps them
equal when the left Sidebar collapses or the window changes size.

## Behaviour

- While the right column is shown, the divider between the conversation and the panel sits at the
  midpoint of the space left of the left Sidebar. Both halves are the same width.
- Collapse the left Sidebar and both halves widen together: the divider follows the sidebar edge.
- Drag the left Sidebar wider or narrower, resize the window, open the Files panel, or switch
  Sessions — the split is recomputed each time.
- The right column's own drag handle is hidden, because every drag it accepted would be undone on the
  next frame. Disable this plugin to resize the right column by hand again.

Fullscreen presentation is unaffected: it already covers the viewport, and its grid track keeps the
same equal split underneath.

## Limits

- The frame protects a 400px minimum for the conversation. When the space left of the sidebar is
  under 800px, the conversation keeps 400px and the panel takes the remainder instead of both halves
  shrinking below that floor.
- The width lives in the layout store, which has no public setter; this plugin calls the private
  store action behind `ctx.layout.panels`. A release that removes it leaves the plugin idle rather
  than breaking the frame.
- Floating panels, splits inside the right column, and the left Sidebar's own width controls keep
  working normally.

## How it works

1. Read the frame's computed `grid-template-columns` — the sidebar, centre, and right track widths
   the browser actually used.
2. Request half of `centre + right` from the layout store; the frame's own column solver then lands
   both columns at that width.
3. Follow the frame with a `ResizeObserver` (window changes) and a `MutationObserver` on its
   attributes (sidebar toggle, panel open, fullscreen), coalesced to one request per animation frame.
   A request the solver refuses is not repeated for the same geometry.
