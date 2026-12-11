# dsh-even-split

Keeps the right Sidebar panel and the conversation at **equal widths, side by side**, and re-splits
them when the left Sidebar collapses — so the divider between the conversation and the file panel
follows the sidebar edge instead of the conversation swallowing the freed space.

![icon](icon.svg)

## Behaviour

- The divider sits at the midpoint of the space left of the left Sidebar: conversation and panel are
  always the same width.
- Collapse the left Sidebar and both halves widen together.
- The split is recomputed on a window resize, a sidebar drag, opening the Files panel, and switching
  Sessions.

## Install

Through the **Plugins** page: **Add**, enter the spec, install, then enable **Even split**.

```
github:Illusion-Countdown/dsh-even-split
```

Or through an agent:

```text
plugin_manager install_bundle  target = github:Illusion-Countdown/dsh-even-split
```

Reload the page if the layout does not change immediately.

## Limits

- The conversation keeps a 400px floor: below an 800px span the panel takes the remainder instead of
  both halves shrinking under it.
- The right column's drag handle is hidden while this plugin is on (a drag would be undone on the
  next frame). Disable the plugin to resize by hand.
- Depends on a private store action behind `ctx.layout.panels`; if a future release removes it, this
  plugin goes quiet rather than breaking the frame.

## How it works

Read the frame's computed `grid-template-columns` (the sidebar, centre, and right track widths the
browser actually used), then ask the layout store for half of `centre + right`. The frame's own
column solver lands both columns at that width; a `ResizeObserver` and a `MutationObserver` on the
frame's attributes keep it true.

## License

MIT — see [LICENSE](LICENSE).
