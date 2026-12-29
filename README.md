# Veyn — Personal Developer Workspace

A local-first desktop workspace for managing your software projects — files,
tasks, notes, drafts, terminal sessions, and Git — all in one calm, beautiful
UI. Veyn runs as a **Tauri 2 + Rust** desktop app (Linux, macOS, Windows) with
a React 19 + TypeScript + Vite frontend, and also works as a browser preview
for UI development.

![Version](https://img.shields.io/badge/version-1.0.0-lime) 
![Platform](https://img.shields.io/badge/platform-Linux%20%7C%20macOS%20%7C%20Windows-blue)

## Features

- **Library** — Home dashboard, Projects, Drafts, global Tasks, and Settings
- **Project workspace** — Overview, Files, Code editor, Terminal, Tasks,
  Notes, Docs, Activity feed, and Git view per project
- **Draft → Generate pipeline** — author a project draft (YAML/markdown),
  validate it, and materialize a real project on disk from 13 templates
  (Next.js, React+Vite, Expo, Node, Python, Astro, Vue, Angular, Java,
  Spring Boot, Quarkus, Express, empty)
- **Real filesystem (desktop)** — Rust scans project directories, streams
  file contents on demand, watches for external changes, and keeps `.veyn/`
  project metadata in sync
- **Real Git (desktop)** — status, staging, diffs, commits, branches, and
  history via the real `git` CLI (SSH agent, GPG signing, credential
  helpers and `.gitconfig` all respected)
- **Real terminal (desktop)** — native PTY sessions with your shell
  (zsh / bash / fish / pwsh) rendered through xterm.js, with cwd
  tracking and scrollback
- **Encrypted workspace archives** — export/import the whole workspace as a
  PIN-protected `.veyn` archive (PBKDF2 + AES-256-GCM)
- **Notes with media** — rich notes supporting images and video, stored
  locally
- **Appearance** — Light/Dark/System themes, curated blurred wallpapers or
  your own background image with adjustable blur, launch reveal animation
- **Editor integration** — detects installed editors (VS Code, Cursor, etc.)
  per OS and opens files/projects in them
- **Updates** — Tauri updater plugin with signed releases (Ed25519),
  dismissible startup banner + Settings → About update card
- **Logging** — rolling `aven.log` under the OS data dir (`AVEN_LOG` /
  `RUST_LOG` to change verbosity); panics are captured to the log

## Tech stack

| Layer    | Technology |
| -------- | ---------- |
| Frontend | React 19, TypeScript, Vite 8, Tailwind CSS 4, Video.js 8 |
| Desktop  | Tauri 2.13, Rust (stable) |
| Storage  | SQLite (`rusqlite`) for metadata; filesystem for projects & media |
| Git      | `git` CLI via `std::process::Command` |
| Terminal | `portable-pty` + `@xterm/xterm` |
| Plugins  | `tauri-plugin-updater`, `tauri-plugin-single-instance`, `tauri-plugin-window-state`, `tauri-plugin-process`, `tauri-plugin-clipboard-manager`, `tauri-plugin-opener` |

## Project layout

```
src/                  React frontend
  services/           Storage, platform, archive, media, generation engine,
                      Tauri bridge (isTauriRuntime / invokeAven adapters)
  components/         library views, workspace panels, modals, common UI
  data/               seed data, templates, editors, wallpapers
src-tauri/            Rust backend
  src/commands/       Tauri command domains: window, store, fs, git,
                      terminal, archive, media, editors, backup
  src/error.rs        Unified AvenError → { code, message }
  src/platform.rs     Per-OS data dirs (~/.local/aven, ~/Library/…,
                      %LOCALAPPDATA%\AVEN)
docs/superpowers/     Design spec + implementation plans
```

## Development

Prerequisites: Node.js 20+, Rust stable (1.85+), and on Linux the
WebKitGTK 4.1 / GTK dev packages.

```bash
npm install          # frontend deps
npm run dev          # browser preview on http://localhost:3000
npm run lint         # tsc --noEmit
npm run build        # production build → dist/
```

### Desktop app

```bash
npx tauri dev        # dev mode: Vite HMR + native window
npx tauri build      # production bundle (AppImage/deb, .app/dmg, msi/nsis)
```

The first `cargo` build downloads and compiles the Rust dependency tree —
subsequent builds are fast.

### Release signing & updates

Updater artifacts are signed with an Ed25519 keypair. The **private key
is never committed** — it lives at `~/.config/aven/updater.key` on the
maintainer's machine (override with `TAURI_SIGNING_PRIVATE_KEY` pointing
at the key string or file path, and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`
if the key is password-protected):

```bash
export TAURI_SIGNING_PRIVATE_KEY="$(cat ~/.config/aven/updater.key)"
npx tauri build      # emits signed *.sig updater artifacts
```

Publish each release on GitHub with a `latest.json` updater manifest at
the endpoint configured in `src-tauri/tauri.conf.json`
(`…/releases/latest/download/latest.json`). The public key in
`tauri.conf.json` must match `updater.key.pub`.

## Desktop data locations

| OS      | Path                                             |
| ------- | ------------------------------------------------ |
| Linux   | `~/.local/aven`                                  |
| macOS   | `~/Library/Application Support/AVEN`             |
| Windows | `%LOCALAPPDATA%\AVEN`                            |

Contains `aven.db` (SQLite), `media/`, `archive/`, and `backups/`. Your actual
projects live wherever you choose (default `~/Projects`).

## Roadmap status

- [x] Phase 0 — Tauri 2 scaffold, `AvenError`, `AppState`, OS dirs,
      capabilities, `tauriBridge` adapter
- [x] Phase 1 — Frameless window, rounded corners, window-state
      persistence, single-instance, DPI-aware chrome events
- [x] Phase 2 — SQLite persistence (`rusqlite` bundled, WAL, versioned
      migrations, normalized tables, debounced writes, legacy
      localStorage import, `reset_workspace_to_empty`)
- [x] Phase 3 — Real filesystem commands + file watcher (metadata-only
      tree scans, lazy `read_file_text`, atomic writes, entry CRUD with
      trash, project scaffolding/import, native dialogs, `notify`
      watcher emitting `aven://fs-changed`, `.veyn/` disk sync)
- [x] Phase 4 — Real archive/restore (OS archive dir, prune-list with
      hard-blocked `.git`, EXDEV copy fallback, progress events, SQLite
      metadata round-trip)
- [x] Phase 5 — Cross-platform editor detection & launching (concurrent
      probes, OS-specific paths incl. Snap/Flatpak, terminal-editor
      routing, argv-only spawning)
- [x] Phase 6 — Real PTY terminal (`portable-pty` sessions, xterm.js UI,
      `aven://pty-out` streaming) + real Git via `git` CLI (status,
      stage/unstage, commit, branches, log, bounded diff)
- [x] Phase 7 — On-disk media vault (`<data_dir>/media/` + `media`
      table, `aven-media://` protocol with HTTP Range for video seeking,
      magic-byte validation) + encrypted `Workspace.veyn` export/import
      (AES-256-GCM, PBKDF2 150k, gzip, `.git`-safe pruning, native save/
      open dialogs, progress events)
- [x] Phase 8 — Updater signing (Ed25519, key outside git) + GitHub
      `latest.json` endpoint, rolling `aven.log` + panic hook, clipboard/
      opener plugins, strict CSP, least-privilege capabilities

