# Your own plugins

Vencord calls plugins that are not official _userplugins_. With Vencord itself you need a source install for them, with Git, Node, pnpm and a terminal. With N3kCord you need none of these, and you can go back to an earlier version.

![Adding custom plugins](images/custom-plugins.gif)

1. On the Home page, choose **Install custom plugins** and confirm that you trust them.
2. Pick one plugin's folder, or a folder that holds many.
3. Quit Discord, including its icon next to the clock, and turn on the ones you want. Then choose **Install N3kCord** if it is not installed yet, and open Discord.

N3kCord copies the plugins and builds Vencord with them on your computer, which takes a few seconds, or up to a minute the first time. They are never uploaded. When you update Vencord or N3kCord, they are built in again.

If a plugin has an error, N3kCord shows it and keeps the build you had.

## What is accepted

| You choose                                                                                                           | N3kCord adds                                                       |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| A folder with an `index.ts` or `index.tsx` that calls `definePlugin`, with `name` first, as Vencord's build requires | That plugin                                                        |
| A folder of such folders, for example `src/userplugins` of a Vencord checkout                                        | All of them, and folders starting with `_`, which hold shared code |
| A folder with one or more `.ts` files that call `definePhoenixPlugin`                                                | Plugins for [Discord Phoenix](PHOENIX.md#write-a-plugin)           |

A Vencord plugin can bring a version for Phoenix in its folder, as `phoenix/index.ts`. N3kCord adds both then. [VoiceTimeMachine](https://github.com/n3k4a-Edu/VoiceTimeMachine) does this.

Plugins can use everything that Vencord offers, including `native.ts`. Packages from npm, and features that only other Vencord forks have, are not available.

> [!WARNING]
> A plugin can do anything your Discord account can. One with a `native.ts`, and every plugin for Phoenix, can also do anything on your computer that you can. Only add plugins from people you trust.

## Remove one

Choose **Remove** next to it. The folder you added it from is not touched.
