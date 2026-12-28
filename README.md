<div align="center">

<img src="docs/brand/n3kcord.svg" alt="" width="112">

# N3kCord

English · [العربية](docs/README.ar.md)

**Your own Vencord plugins in Discord, without a terminal. Pick a folder, and the Windows app does the rest.**

[![Latest release](https://img.shields.io/github/v/release/n3k4a-Edu/N3kCord?label=release&color=ff6b3d)](https://github.com/n3k4a-Edu/N3kCord/releases/latest)
[![Stars](https://img.shields.io/github/stars/n3k4a-Edu/N3kCord?color=ffb35c)](https://github.com/n3k4a-Edu/N3kCord/stargazers)
[![Checks](https://github.com/n3k4a-Edu/N3kCord/actions/workflows/distribution-checks.yml/badge.svg)](https://github.com/n3k4a-Edu/N3kCord/actions/workflows/distribution-checks.yml)

### [Download for Windows](https://github.com/n3k4a-Edu/N3kCord/releases/latest)

[<img src="docs/images/demo.webp" alt="N3kCord in 17 seconds: plugins fly into Discord, the app builds and installs them, and 108 plugins appear for Discord Phoenix" width="860">](https://n3k4a-edu.github.io/N3kCord/#en)

[▶ Watch with sound (45 seconds)](https://n3k4a-edu.github.io/N3kCord/#en) · [▶ اتفرّج بالعربي](https://n3k4a-edu.github.io/N3kCord/#ar)

[Website](https://n3k4a-edu.github.io/N3kCord/) · [All plugins](https://n3k4a-edu.github.io/N3kCord/plugins.html) · [Quick start](docs/QUICK_START.md) · [Features](docs/FEATURES.md) · [Phoenix](docs/PHOENIX.md) · [FAQ](docs/FAQ.md)

</div>

> [!CAUTION]
> **Do not open Discord Phoenix with N3kCord, with any account.** On 28 December 2026 Discord closed a test account seconds after three messages were sent in Phoenix through N3kCord, and wrote that it saw suspicious activity and a broken rule. Discord did not name the exact reason, but N3kCord's engine for Phoenix is the likely one. If you used it: open Phoenix without N3kCord from now on, and look at **Settings > Account Standing**. If Discord closed your account, use **Forgot your password** in Discord. The next version will not run this engine. The normal Discord app and the browser do not use it.

N3kCord is an independent project, built on [Vencord](https://github.com/Vencord/Vencord). The Windows app and the engine for Discord Phoenix are N3kCord's own. What runs in the normal Discord app is Vencord's work, and that of Vencord Arabic if you choose it. The Vencord team does not make, endorse or support N3kCord.

| What | Status |
| --- | --- |
| Your own plugins, and Vencord's for Windows, in the normal Discord app, Discord PTB and Canary | ✅ Works today |
| [Discord in the browser](docs/BROWSER.md): Chrome, Edge, Brave and Opera | ✅ New. Tested signed out in Chrome and Edge |
| Discord Phoenix, Discord's new app | ⛔ Do not use it. Discord closed a test account |

## Start in a minute

You need Windows 10 or 11 and the Discord desktop app. Use Discord in a browser, also on macOS or Linux? [There is an extension](docs/BROWSER.md). The Discord app on macOS and Linux is not supported, use [official Vencord](https://vencord.dev/download/) there. Client mods are against Discord's Terms of Service, so [read about the risk](#before-you-install) first.

1. [Download the setup](https://github.com/n3k4a-Edu/N3kCord/releases/latest) and open it. Windows may warn you, because it is not code-signed. [Check your download](docs/INSTALLATION.md#check-your-download)
2. Quit Discord, including its icon next to the clock.
3. Have your own plugins? Choose **Install custom plugins**, pick the folder, and switch on the ones you want. If not, skip this step.
4. Select **Discord Classic**. Under **What do you want there?**, choose **Vencord** or **Vencord Arabic**. Then choose **Install** and **Open Discord**.

<img src="docs/images/custom-plugins.gif" alt="Adding three custom plugins, switching one on and installing, all in N3kCord's window" width="760">

## Why N3kCord

**Your own plugins, without a terminal.** With Vencord itself, plugins that are not official need a source install with Git, Node and pnpm. Here you pick a folder, and N3kCord builds Vencord with your plugins on your computer. [How it works](docs/CUSTOM_PLUGINS.md)

**Updates straight from Vencord.** When you choose to update, the app downloads the official source itself, so you normally do not wait for this project. Nothing updates by itself, and N3kCord's own updates are separate. [Updates](docs/UPDATE_GUIDE.md)

**Two to choose from.** Install official Vencord alone, or **Vencord Arabic**: Vencord with Discord in Arabic and eight more plugins from [the project of that name](https://github.com/viciouscal/Vencord). You can change it at any time, and each has updates of its own. [What is in it, and what is left out](docs/VENCORD_ARABIC.md)

**Undo.** Your Vencord settings are backed up before every Vencord plugin you switch in the app, and older versions are one click away. [Backups](docs/BACKUP_RESTORE.md)

<img src="docs/images/manager-plugins.png" alt="The Plugins page with the details of a plugin" width="760">

<details>
<summary><b>More pictures of the app</b></summary>
<br>

<img src="docs/images/manager-home.png" alt="The Home page, where you install and add plugins" width="760">

<img src="docs/images/manager-phoenix.png" alt="The Phoenix page with its groups of plugins" width="760">

<img src="docs/images/manager-updates.png" alt="The Updates page with older versions" width="760">

</details>

## Compared with official Vencord

| | Vencord | N3kCord |
| --- | --- | --- |
| Official plugins, themes, QuickCSS | All | All that work in Discord for Windows |
| Your own plugins | Build from source with Git, Node and pnpm | Pick a folder |
| Updates | Automatic | When you choose, with your plugins built in again |
| Settings backup | Export, or cloud sync | The same, and automatic before you switch a Vencord plugin in the app |
| Going back to an older build | By hand | One click |
| Discord Phoenix | No | Experimental |
| Discord app | Windows, macOS, Linux | Windows only |
| Browsers | Chromium and Firefox, updates by itself | Chromium only, as an unpacked folder |
| Support from the Vencord team | Yes | No |

If you do not need the extras, use [official Vencord](https://vencord.dev).

All 166 official plugins for Discord on Windows load without errors in a signed-out client. Most of their features still have to be checked with a signed-in account. [Every result](docs/PLUGIN_TEST_MATRIX.md)

## Discord Phoenix

Phoenix is Discord's new native app. It has no JavaScript, so Vencord cannot run there. N3kCord has its own engine for it, with **124 Vencord plugins rewritten** so far. Many work differently than in Vencord.

It works as a proxy on your computer, so your account token passes through it. [What protects it](docs/SECURITY.md#discord-phoenix) · [How it works](docs/PHOENIX.md#how-it-works) · [Write a plugin](docs/PHOENIX.md#write-a-plugin)

> [!IMPORTANT]
> This is a preview. The real client was seen working through the engine up to its sign-in screen. What comes after that was tested against a simulated Discord. [What works, and how](docs/PHOENIX.md)

## Official downloads

| | Download | Source |
| --- | --- | --- |
| **N3kCord** | [Latest release](https://github.com/n3k4a-Edu/N3kCord/releases/latest) | This repository |
| **Vencord** | [vencord.dev/download](https://vencord.dev/download/) | [Vendicated/Vencord](https://github.com/Vendicated/Vencord) |
| **Vencord Arabic** | [vencordar.com/download](https://vencordar.com/download) | [viciouscal/Vencord](https://github.com/viciouscal/Vencord) |
| **VoiceTimeMachine** | [Latest release](https://github.com/n3k4a-Edu/VoiceTimeMachine/releases/latest) | [n3k4a-Edu/VoiceTimeMachine](https://github.com/n3k4a-Edu/VoiceTimeMachine) |

N3kCord brings Vencord with it, so you only need the first one. The others are separate projects, and N3kCord does not check their downloads.

## Before you install

Client mods, N3kCord included, are against Discord's Terms of Service. Discord may limit or close an account that uses one, and nobody can promise that it will not. Phoenix may be riskier, because its connection goes through N3kCord, so do not use your real account there. [More about the risk](docs/FAQ.md)

Plugins are code. Each one can do anything your Discord account can, and some can do anything on your computer that you can. Only add plugins from people you trust.

[Security](docs/SECURITY.md) · [Privacy](docs/PRIVACY.md) · [Troubleshooting](docs/TROUBLESHOOTING.md) · [Build it yourself](docs/INSTALLATION.md#build-it-yourself)

## Take part

- **Found a problem, or have an idea?** [Open an issue](https://github.com/n3k4a-Edu/N3kCord/issues/new/choose), in English or Arabic. Please do not ask the Vencord team about N3kCord.
- **Want to write code?** Plugins for Phoenix are written in TypeScript, and many are one small file. [Start here](docs/PHOENIX.md#write-a-plugin) · [Contributing](docs/CONTRIBUTING.md) · [How it is built](docs/ARCHITECTURE.md)
- **Following Phoenix, or using your own plugins?** Star the repository ⭐ to find it again, or choose Watch > Custom > Releases to hear about new versions.

## Credits

Vencord is made by [Vendicated](https://github.com/Vendicated) and its [contributors](https://github.com/Vencord/Vencord/graphs/contributors). The client mod and every official plugin here are their work. Nine more plugins are from [Vencord Arabic](docs/VENCORD_ARABIC.md) by viciouscal. The Phoenix plugins are rewritten from Vencord's, and this repository is a fork of theirs. If you like them, [sponsor Vendicated](https://github.com/sponsors/Vendicated). [All credits](docs/UPSTREAM_CREDITS.md)

[GPL-3.0-or-later](LICENSE). N3kCord is not affiliated with or endorsed by Vencord or Discord.
