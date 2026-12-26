<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules

- All extraction logic lives in `src/engine/` and is a faithful port of the Python programs in `reference/python/`; output files must stay byte-identical to them (why: users compare exports against the originals). `src/test/parity.test.ts` enforces this against golden files produced by `reference/python/make_fixtures.py`.
- The model file is read in a Web Worker (`src/engine/worker.ts`) through a read-only block-reading SQLite VFS (`src/engine/sqlite.ts`); never load the whole file into memory or send it to a server (why: models reach 3 GB and must stay local).
- No backend, network fonts or CDN assets: the app must run offline inside the Electron shell in `electron/` (why: it ships as a portable Windows app). Package with `@electron/packager` from a staged copy in `/tmp`, never install Electron in the project.
- UI text is Spanish.

- Keep desktop release preparation in `scripts/package-desktop.mjs`; stage outside the repository and retain project and dependency license notices (why: reproducible GPL distribution without committing binaries).
