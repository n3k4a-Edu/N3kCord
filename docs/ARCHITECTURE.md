# How the fork is built

This is a direct fork of Vencord. One product, two tracks underneath.

## Classic track: Vencord

`src/`, `browser/`, `scripts/` and `packages/` are Vencord's own code and history. Classic users run this source.

| Where | What |
|---|---|
| `src/plugins/` | Official plugins. Not edited here, so updates merge cleanly |
| `src/forkplugins/` | Plugins this fork adds. Same format and API as official ones |
| `scripts/build/` | Vencord's build. Two lines changed so that it also reads `src/forkplugins/` |

An improvement to Vencord itself belongs in Vencord's source, as a small change that can still merge with upstream. A new feature belongs in `src/forkplugins/`. Nothing in Vencord is rewritten without need.

The version always starts with the Vencord version it contains: `1.15.22-fork.1` is the first build of this fork on Vencord 1.15.22.

Installing uses a fork of [Vencord/Installer](https://github.com/Vencord/Installer), kept in its own repository as Vencord does. It has the same window and steps. Vencord's own in-app updater then keeps the build current from this fork's releases.

## Phoenix track: PhoeCord

Phoenix is a compiled client, so this track shares no code with Vencord. PhoeCord supplies the loader and the plugins, and this fork supplies the shared app around it. `ecosystem/data/phoecord-status.json` records what a given PhoeCord release supports.

If a better way to support Phoenix appears, only this track changes.

## Shared app

`ecosystem/` holds the Windows app, the tests and the update scripts for both tracks.
