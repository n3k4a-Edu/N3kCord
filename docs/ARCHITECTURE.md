# How N3kCord is built

One repository and one app. N3kCord's app and its engine for Phoenix are written for it. The repository is a direct fork of Vencord.

| Where                                       | What                                                                            |
| ------------------------------------------- | ------------------------------------------------------------------------------- |
| `src/`, `browser/`, `scripts/`, `packages/` | Vencord's own code and history. Official files are left alone, so updates merge |
| `src/forkplugins/`                          | Vencord plugins that N3kCord adds, most of them only to Vencord Arabic          |
| `ecosystem/`                                | N3kCord Manager, the tests and the update scripts                               |
| `phoenix/hook`, `phoenix/launcher`          | Rust. Start Discord Phoenix so that it connects through the engine              |
| `phoenix/engine`                            | TypeScript. The proxy, the gateway and the plugin interface                     |
| `phoenix/plugins`                           | Plugins for Phoenix                                                             |
| `testing/`                                  | Test results for every official plugin                                          |

Two lines in `scripts/build/` differ from Vencord, so that its build also reads `src/forkplugins/`.

```mermaid
flowchart LR
    V[Official Vencord source] --> B
    P[Your plugins folder] --> B
    B[N3kCord builds them on your computer] --> D[Discord]
    E[N3kCord's own engine and 126 plugins] --> X[Discord Phoenix, experimental]
```

## Versions

A version starts with the Vencord version it contains: `1.15.23-n3k.1` is the first N3kCord on Vencord 1.15.23. A build made on someone's computer adds the official commit if it is newer, and `.custom` if it has their own plugins.

## Building Vencord on the user's computer

The app comes with Vencord's source and the few packages that its build needs. `ecosystem/lib/vencord-source.ts` copies the source to a work folder, adds the user's plugins as Vencord's userplugins, and runs Vencord's own build script. That takes a few seconds.

An update downloads the source of the newest official commit and does the same. If anything fails, the previous source and build stay.

Vencord's own updater is off in these builds. It would replace them with one that lacks the user's plugins.

## Installing

Discord loads `app.asar`. N3kCord puts a small one in its place that loads `%LOCALAPPDATA%\N3kCordManager\loader.js`, which names the active build. Changing versions only changes that file. The original, or the mod that was there before, is kept and comes back on uninstall.

## The extension for browsers

`ecosystem/lib/vencord-source.ts` runs Vencord's own script for browsers the same way, and `ecosystem/lib/browser-extension.ts` gives the result N3kCord's name, icon and version. It asks for no more permissions than Vencord's extension. The app keeps it in `%LOCALAPPDATA%\N3kCordManager\browser-extension`, always the same folder, because the browser remembers an unpacked extension by its folder. `ecosystem/stage.ts` packs the same files into the ZIP file of a release, and `ecosystem/browser-e2e.ts` tries that in Chrome or Edge.

## The Phoenix engine

[How it works](PHOENIX.md#how-it-works)

| File                                   | Does                                                                      |
| -------------------------------------- | ------------------------------------------------------------------------- |
| `authority.ts`                         | Makes the certificates                                                    |
| `proxy.ts`                             | Accepts Phoenix's connections, and reads and changes REST calls           |
| `gateway.ts`, `websocket.ts`, `etf.ts` | Read and change gateway messages, without breaking the compressed stream  |
| `hub.ts`                               | Runs plugins, keeps the token from them, and stops one that keeps failing |
