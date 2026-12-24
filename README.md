<div align="center">

<img src="docs/brand/n3kcord.svg" alt="" width="112">

# N3kCord

**Vencord with your own plugins built in, no coding tools needed.**

A fork of [Vencord](https://github.com/Vencord/Vencord), with a Windows app around it and a preview engine for Discord Phoenix.

### [Download for Windows](https://github.com/n3k4a-Edu/N3kCord/releases/latest)

[Quick start](docs/QUICK_START.md) · [Features](docs/FEATURES.md) · [Phoenix](docs/PHOENIX.md) · [FAQ](docs/FAQ.md)

<img src="docs/images/custom-plugins.gif" alt="Adding three custom plugins to Vencord and installing it, all in N3kCord's window" width="860">

</div>

## Why N3kCord

**Add your own Vencord plugins.** Plugins that are not official usually mean Git, Node, pnpm and a new build after every update. Here you pick a folder. N3kCord builds Vencord with your plugins on your computer, and does it again when you update. [How it works](docs/CUSTOM_PLUGINS.md)

**Vencord's updates, straight from Vencord.** The app downloads the official source itself, so you normally do not wait for this fork. N3kCord's own updates are separate. [Updates](docs/UPDATE_GUIDE.md)

**Undo.** N3kCord backs up your Vencord settings before every Vencord plugin you switch in it, and older versions are one click away. [Backups](docs/BACKUP_RESTORE.md)

<img src="docs/images/plugins.gif" alt="Searching for a plugin and turning it on" width="700">

## Discord Phoenix

Phoenix is Discord's new native app. It is written in Rust and has no JavaScript, so Vencord has nothing to patch there. N3kCord has its own engine for it, with **108 Vencord plugins rewritten** so far.

It is a proxy on your computer that reads and changes what Phoenix and Discord say to each other. That includes your account token, so read [what protects it](docs/SECURITY.md#discord-phoenix) first. In Phoenix itself, a small hook only changes the answers to two questions that it asks Windows, so nothing depends on addresses inside Discord that move with every update.

```ts
import { definePhoenixPlugin } from "@n3kcord/phoenix";

export default definePhoenixPlugin({
    name: "ShoutLess",
    description: "Turns messages in capitals into lower case before you send them",
    authors: ["you"],
    requests: /^POST \/channels\/\d+\/messages$/,
    onRequest({ body }) {
        if (body.content && body.content === body.content.toUpperCase()) body.content = body.content.toLowerCase();
    }
});
```

> [!IMPORTANT]
> This is a preview. The real client was seen working through the engine up to its sign-in screen. What comes after that was tested against a simulated Discord. [What works, and how](docs/PHOENIX.md)

## Compared with official Vencord

| | Vencord | N3kCord |
|---|---|---|
| Official plugins, themes, QuickCSS | All | The same: 166 plugins in Discord for Windows. The other 9 are for browsers, Vesktop or development |
| Your own plugins | Build from source with Git, Node and pnpm | Pick a folder |
| Updates | From Vencord, by themselves | From Vencord, built with your plugins, when you choose to |
| Settings backup | Export, or cloud sync | The same, and automatic before changes to Vencord plugins made in N3kCord |
| Going back to an older build | By hand | One click |
| Discord Phoenix | Not supported. Keeps Discord on the classic app unless you turn that off | Preview, 108 plugins, not tried signed in yet |
| Windows, macOS, Linux, browsers | All | Windows only |
| Support from the Vencord team | Yes | No |

If you do not need the extras, use [official Vencord](https://vencord.dev).

## Load-tested in the open

All 166 official plugins for Discord on Windows, and one for developers, were loaded in a real, signed-out client, one by one and all together, and every patch matched. That only checks loading. Whether a plugin's feature works has been checked for one so far, because the others need a signed-in account. [Every result](docs/PLUGIN_TEST_MATRIX.md) · [How testing works](docs/TESTING_GUIDE.md)

## Before you install

Client mods are against Discord's Terms of Service, and Discord may act against accounts that use them. Do not use one on an account you cannot afford to lose.

The setup is not code-signed, so Windows may warn about it. You can [check your download](docs/INSTALLATION.md#check-your-download) or [build it yourself](docs/INSTALLATION.md#build-it-yourself). [Security](docs/SECURITY.md) · [Privacy](docs/PRIVACY.md) · [Troubleshooting](docs/TROUBLESHOOTING.md)

Problems belong [in this repository](https://github.com/n3k4a-Edu/N3kCord/issues), not with the Vencord team. [Contributing](docs/CONTRIBUTING.md) · [How it is built](docs/ARCHITECTURE.md)

## Credits

Vencord is made by [Vendicated](https://github.com/Vendicated) and its [contributors](https://github.com/Vencord/Vencord/graphs/contributors). The client mod and every official plugin here are their work. If you like them, [sponsor Vendicated](https://github.com/sponsors/Vendicated). [All credits](docs/UPSTREAM_CREDITS.md)

[GPL-3.0-or-later](LICENSE). N3kCord is not affiliated with or endorsed by Vencord or Discord.
