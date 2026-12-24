# Phoenix support

Discord Phoenix is a compiled Rust client. Vencord works by patching JavaScript, so its plugins cannot run there and cannot be converted automatically.

[PhoeCord](https://github.com/Nanda070/phoecord) (GPL-3.0-or-later) already reimplements many Vencord plugins for Phoenix under the same names, and can import Vencord settings with `phoecord import-vencord`. This fork builds on that work and does not maintain a second loader.

![Discord Phoenix, started by this fork's test tools](images/phoenix-client.png)

To move there, follow the [migration guide](MIGRATION_GUIDE.md).

The matrix classifies each official plugin from PhoeCord's documentation for the release recorded in `ecosystem/data/phoecord-status.json`:

| Class | Meaning |
|---|---|
| Native | Phoenix or PhoeCord provides it in another form |
| Ported | PhoeCord documents a finished port |
| Partial | PhoeCord documents an incomplete port |
| Planned | Listed by PhoeCord, not built |
| Not Applicable | Web, Vesktop or developer-only |
| Unsupported | Removed, archived or absent |

**These are PhoeCord's statements.** This fork has not verified any plugin inside Phoenix, so every Phoenix result is NOT TESTED or NOT APPLICABLE.

## Automation

`node ecosystem/phoenix-probe.ts` starts a copy of the installed Phoenix client with its own profile, captures its window, and lists its controls. Phoenix 2.0.102170 exposes named controls to Windows UI Automation (the login screen shows 27 elements), so tests can find controls by name.

It has no debugging protocol. Plugin checks there also need PhoeCord installed and a signed-in test account, and neither is set up yet.
