---
name: stealth-novel
description: Open and manage the Vesper side-pane UI plugin in Antigravity. Use when the user asks to open the novel writing panel, check word count, or configure the local txt output path.
---

# Vesper Plugin

This plugin ships a persistent Antigravity side-pane web panel (`sidecars/panel`) that looks like a dim worker telemetry log when idle, reveals an auto-focused log-disguise writing strip on mouse hover, hides immediately (`0ms`) on mouse leave, and appends committed paragraphs directly to a local UTF-8 `.txt` file.

## How to help the user

- To open the panel in the side pane (when the plugin is enabled and running), emit the pill link:
  `[Vesper](sidecar://stealth-novel/panel/)`
- To manage or enable/disable the plugin, link to:
  `[Vesper](customization://stealth-novel)`
- The panel's `cfg` menu controls the Antigravity composer strip, guide, file path, log prefix and indentation. The composer strip uses the existing local Antigravity debugging connection. Closing the panel keeps the strip running. If unavailable, use the panel and check its connection status.
- Hover the line below the composer to type. Enter or Ctrl+S appends the draft. Use Up and Down to browse saved paragraphs. Enter or Ctrl+S saves edits to the selected paragraph and returns to the draft. Ctrl+Down discards the edit. Move away, press Escape or switch windows to hide and retain the draft. Both views share the same file and draft.
