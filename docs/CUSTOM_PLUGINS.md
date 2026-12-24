# Your own plugins

Vencord calls plugins that are not official *userplugins*. Normally you need Git, Node and pnpm, and have to build Vencord again after every update. N3kCord does that for you.

![Adding custom plugins](images/custom-plugins.gif)

1. On the Home page, choose **Install custom plugins**.
2. Pick one plugin's folder, or a folder that holds many.
3. Turn on the ones you want. Then install N3kCord, or restart Discord if it is already installed.

N3kCord copies the plugins and builds Vencord with them on your computer, which takes a few seconds, or up to a minute the first time. They are never uploaded. When you update Vencord or N3kCord, they are built in again.

If a plugin has an error, N3kCord shows it and keeps the build you had.

## What is accepted

| You choose | N3kCord adds |
|---|---|
| A folder with an `index.ts` or `index.tsx` that calls `definePlugin` | That plugin |
| A folder of such folders, for example `src/userplugins` of a Vencord checkout | All of them, and folders starting with `_`, which hold shared code |
| A `.ts` file, or a folder of them, that calls `definePhoenixPlugin` | Plugins for [Discord Phoenix](PHOENIX.md#write-a-plugin) |

Plugins can use everything that Vencord offers, including `native.ts`. Packages from npm are not available.

> [!WARNING]
> A plugin can do anything your Discord account can. Only add plugins from people you trust.

## Remove one

Choose **Remove** next to it. The folder you added it from is not touched.
