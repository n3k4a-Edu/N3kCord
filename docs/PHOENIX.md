# Discord Phoenix (preview)

Phoenix is Discord's new native desktop app. It is written in Rust and has no JavaScript, so Vencord cannot run in it: there is nothing for Vencord to patch. N3kCord has its own engine for Phoenix instead, with 27 of Vencord's plugins written again for it.

> [!IMPORTANT]
> This is a preview. Phoenix 2.0.102170 was seen reaching its sign-in screen through the engine, reacting to an answer that a plugin changed, and running a custom plugin. Everything after sign-in was only tested against a simulated Discord. If you try it, please [report what you see](https://github.com/n3k4a-Edu/N3kCord/issues).

## Use it

1. Quit Phoenix if it is open.
2. On N3kCord's **Phoenix** page, turn on plugins, or choose **Turn on the ones I use in Vencord**.
3. On **Home**, select **Discord Phoenix** and choose **Open Phoenix with N3kCord**.

Keep N3kCord running, because the plugins run in it. You can close its window.

If Phoenix restarts itself, quit it and open it from N3kCord again. Otherwise it runs without plugins.

Phoenix has to be installed already. N3kCord does not unlock it for accounts that Discord has not given it to. If Discord offered it to you and it does not install, turn off **Block Discord Phoenix** in Vencord's settings in Discord Classic: Vencord blocks it by default, because Vencord does not work there.

![The Phoenix page](images/manager-phoenix.png)

## Plugins

| About              | Plugins                                                                                                                           |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Your status        | AutoDNDWhilePlaying, CustomIdle, CustomRPC, IgnoreActivities                                                                      |
| Messages you send  | AnonymiseFileNames, ClearURLs, NoReplyMention, SendTimestamps, SilentMessageToggle, SilentTyping, TextReplace                     |
| Messages you see   | BetterGifAltText, BlurNSFW, Dearrow, FixCodeblockGap, MessageLinkEmbeds, MessageLogger, NoBlockedMessages, OnePingPerDM, Unindent |
| Servers and people | NewGuildSettings, NoProfileThemes, OverrideForumDefaults, RelationshipNotifier, ServerInfo, VcNarrator                            |
| Privacy            | NoTrack                                                                                                                           |

Some differ from the original, because the engine cannot draw in Phoenix's window. VcNarrator shows notifications instead of speaking, for example. Each description says so.

The [test matrix](PLUGIN_TEST_MATRIX.md) shows for every Vencord plugin whether it is here. About 20 more could be written the same way. Most of the others change what the window looks like, which this engine cannot do. Some have no use on Phoenix, such as those for browsers.

## How it works

```mermaid
flowchart LR
    P[Discord Phoenix] <-->|REST and gateway| E[N3kCord engine<br>on your computer]
    E <--> D[Discord]
    E --- G[Plugins]
```

Vencord's plugins change Discord's JavaScript. Phoenix has none, but it says the same things to Discord's servers, so these plugins work on that conversation.

1. A small launcher starts Phoenix with a hook in it. The hook answers two questions that Phoenix asks **Windows**: which proxy to use, and whether to trust one certificate.
2. Phoenix then connects through the engine. The engine reads REST calls and gateway messages, in JSON or ETF, compressed or not, and gives them to the plugins.

Discord's own code is not touched. The hook does not depend on addresses inside Discord that move with every update. If an update stops asking Windows those two questions, Phoenix is not started and N3kCord says so.

The code is in [`phoenix/`](../phoenix). What this means for your account is in [Security](SECURITY.md#discord-phoenix).

## Write a plugin

A Phoenix plugin is one TypeScript file in the shape of a Vencord plugin:

```ts
import { definePhoenixPlugin } from "@n3kcord/phoenix";

export default definePhoenixPlugin({
    name: "ShoutLess",
    description: "Turns messages in capitals into lower case before you send them",
    authors: ["you"],
    requests: /^POST \/channels\/\d+\/messages$/,

    onRequest({ body }) {
        if (body.content && body.content === body.content.toUpperCase())
            body.content = body.content.toLowerCase();
    },
});
```

Put the file in a folder and choose that folder with **Install custom plugins** on the Home page. Then turn the plugin on in the **Phoenix** page and open Phoenix from N3kCord again. [`types.ts`](../phoenix/engine/types.ts) describes everything a plugin can do.

The engine does not hand sign-in requests, or the gateway messages that hold your token, to plugins. That prevents mistakes, not attacks: a plugin you add runs inside N3kCord with full access to your computer, even while it is switched off. Only add ones you trust.
