<p align="center">
  <img src="docs/assets/character.jpg" width="560" alt="A cat-eared girl holding a pixel-cat plush, with a screen reading tailscale up behind her">
</p>

<p align="center"><sub>Character and icon artwork created with gpt-image-2.6.</sub></p>

English · [简体中文](README.md)

# tailcat-webui

A quiet console for [tailcat](https://github.com/tailscale/tailcat): manage the tunnel, port
mappings, and client tickets in a browser. The console listens on loopback only; remote access is
the tailcat tunnel itself.

## Features

- **One command to start**: `npx tailcat-webui`, then open `http://127.0.0.1:17890/`.
- **Ticket**: address, QR code, and the `tailcat forward` command a client runs, on one ticket you
  copy or scan.
- **Tunnel**: start, stop, restart, rotate the address, or pin the exit to a region or relay host.
- **Identity and access**: saved key or ephemeral address, PSK, hybrid post-quantum handshake, device
  allow-list, access log.
- **Relay**: the default relay map, or a custom DERP map URL saved separately and copied to the client.
- **Install tailcat**: detect the local version and, when needed, install a verified upstream release
  into the state directory; Homebrew works on macOS too.
- **Quiet and local**: binds `127.0.0.1`/`::1` only, opens no public port, and never touches the
  system firewall or proxy settings.

## Requirements

- Node.js >= 20.19 (ESM, no build step, no runtime dependencies)
- tailcat >= 0.8.0 on `PATH`, at a configured path, or installed from the console

## Quick start

```sh
npx tailcat-webui
# or from a checkout:
node bin/tailcat-webui.js
```

1. Open the URL the console prints (by default <http://127.0.0.1:17890/>).
2. Under Settings → Tunnel and identity, add one port mapping, e.g. virtual port `13080` to
   `localhost:8080`.
3. Start the tunnel and hand the ticket's address, QR code, and command to the client.

## The ticket

The standalone console pairs **the first saved port mapping**, and the command forwards that virtual
port to `18080` on the client:

```
tailcat forward tc… 18080:13080
```

With no mapping saved there is nothing to forward, so the ticket shows only the address and the QR
code, and no command. The address is never written to logs.

Run the forward on the client and open `http://127.0.0.1:18080/`. Both sides must use the same relay
map: if a custom DERP map URL is saved, copy it to the client as `TAILCAT_DERPMAP_URL=<url>` unless
the address embeds its relay nodes.

## Options

```
tailcat-webui [--port <n>] [--binary <path>] [--state-dir <dir>] [--no-open] [--open] [--version] [--help]
```

| Flag | Meaning |
| --- | --- |
| `--port <n>` | Local console port (default `17890`). An occupied port is an error; no silent fallback. |
| `--binary <path>` | tailcat executable name or path (default `tailcat`). |
| `--state-dir <dir>` | Where preferences, the device allow-list, and a managed tailcat live. |
| `--open` / `--no-open` | Try to open the system browser after starting (default: do not). |
| `--version` / `--help` | Print the version or usage. |

`SIGINT` and `SIGTERM` stop the tunnel and exit 0. Configuration and startup failures exit 1.

## Screenshots

The Screenshots workflow captures the interface against a real server and stores the images in
`docs/screenshots/`:

![Overview, light](docs/screenshots/01-overview-light.png)

![The keeper card](docs/screenshots/09-keeper.png)

| Ticket | QR code |
| --- | --- |
| ![Ticket](docs/screenshots/03-ticket-light.png) | ![QR code](docs/screenshots/04-ticket-qr-light.png) |

| Settings | Diagnostics |
| --- | --- |
| ![Settings](docs/screenshots/05-settings-light.png) | ![Diagnostics](docs/screenshots/06-diagnostics-light.png) |

| Dark overview | Phone (390×844) |
| --- | --- |
| ![Dark overview](docs/screenshots/02-overview-dark.png) | ![Phone overview](docs/screenshots/07-mobile-overview.png) |

When tailcat is not installed:

![tailcat is not installed](docs/screenshots/08-install-missing.png)

## Documentation

- Core API contract and security model: [docs/CORE-API.md](docs/CORE-API.md)
- Visual and interaction spec: [docs/DESIGN.md](docs/DESIGN.md)
- Attribution for the bundled QR encoder: [NOTICE](NOTICE)

## License

MIT.
