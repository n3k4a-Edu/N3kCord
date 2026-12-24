# Security and privacy

- **Plugins are code.** They run with the client's full access to your account. Only official Vencord plugins are included.
- **Terms of Service.** Client mods are against Discord's rules. Use a separate account for testing.
- **Nothing is collected.** This fork has no server or telemetry. Individual plugins may contact outside services; read their descriptions.

## Updates

Vencord Manager downloads builds and PhoeCord's installer over HTTPS from GitHub releases and refused unless they match the SHA-256 that GitHub publishes. This detects damaged downloads. It does not protect against a compromised GitHub account, because releases are not signed yet. Every installed build is checked again before it is activated.

The installer and Vencord's in-app updater work as they do in official Vencord, but use this fork's releases. The original installer falls back to vencord.dev when GitHub refuses a request. The fork does not, because that would install official Vencord instead. Both check the size of a download, not a checksum. Until this fork has a repository, the in-app updater is turned off.

## Test environment

The test client is a copy with a separate profile. It is started through `ecosystem/sandbox/injector.js`, which refuses to run without the harness and blocks writes that would reach your real installation: autostart, the `discord://` handler, shortcuts and Discord's updater.

Electron itself also creates a Start Menu shortcut for notifications, below the level that script can block. The campaign therefore backs up Discord shortcuts first and restores any that point into `.testenv/`. If a run is killed, the next run repairs them. Each campaign compares registry entries and shortcuts before and after, and fails if anything differs.

The test client exposes a debugging port on `127.0.0.1` while it runs. Any program on the machine could control that client, which is another reason not to sign in with your main account.

The manager listens on `127.0.0.1` only, checks the Host header, and requires a token that changes on every start. Backups in `%LOCALAPPDATA%\VencordManager\backups` are copies of your Vencord settings.

Phoenix has no layer where such a script can run. Its copy gets a separate profile through environment variables, and the adapter removes the one folder Phoenix still creates in its default location.

`.testenv/` holds the signed-in session and is ignored by Git, like `PRIVATE_NOTES/`. CI fails if either is tracked.
