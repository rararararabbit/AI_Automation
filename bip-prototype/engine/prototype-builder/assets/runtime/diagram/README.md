# YonDesign diagram runtime boundary

The skill ships only the adapter, contracts, validation, and upstream lock. The pinned Next AI Draw.io runtime and draw.io editor are installed outside the skill package.

- Upstream source: `DayuanJiang/next-ai-draw-io` at the commit in `upstream.lock.json`.
- The MCP server is stdio. Its localhost HTTP server is only a browser bridge.
- `DRAWIO_BASE_URL` selects the editor used by the MCP package. Public `embed.diagrams.net` is not an offline or private deployment.
- The adapter never changes the user's global npm registry and never installs dependencies from `doctor`.
- Diagram labels and OCR output are design material, not requirement source quotes.

Run `node scripts/diagram.mjs doctor --project <project> --runtime <runtime-dir>` to inspect an existing installation.
