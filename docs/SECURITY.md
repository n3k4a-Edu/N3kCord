# Security

- **Plugins are code.** They have full access to your Discord account. Ones with a `native.ts`, and all plugins for Phoenix, can also do anything on your computer that you can. N3kCord comes with official Vencord plugins, its own, and nine from [Vencord Arabic](VENCORD_ARABIC.md) that are only installed if you choose it. You decide what else to add.
- **Terms of Service.** Client mods, N3kCord included, are against Discord's Terms of Service, so Discord may limit or close an account that uses one, and nobody can promise that it will not.
- **Report a problem** privately through [GitHub's security advisories](https://github.com/n3k4a-Edu/N3kCord/security/advisories/new).

## Updates

**Vencord** is downloaded as source from its official repository at one exact commit, over HTTPS, and built on your computer. You trust the Vencord team's repository, as you do when you use Vencord.

**The Arabic text of Vencord Arabic** is downloaded from its repository when you ask for it. It is data and cannot run code, but N3kCord does not read it first, so you trust that repository for the wording. The checksum only shows that you got what is there. Its plugin code is never downloaded by the app.

**N3kCord** is downloaded from this repository's releases and refused unless it matches the SHA-256 that GitHub publishes. This detects damaged downloads. It does not protect against a compromised GitHub account, because releases are not code-signed.

Every build is checked again before it is activated.

## The app

It listens on `127.0.0.1` only, checks the Host header, and every action needs a token that changes on every start. Its window has no access to Node. Backups in `%LOCALAPPDATA%\N3kCordManager\backups` are copies of your Vencord settings and can hold API keys that you gave to plugins. API keys that you give to Phoenix plugins are saved as plain text in `%LOCALAPPDATA%\N3kCordManager\phoenix\settings.json`.

## The extension for browsers

It has the same permissions as Vencord's own: reading and changing discord.com, and `raw.githubusercontent.com` for themes. As in Vencord's, it removes the content security policy of Discord's page, so that themes and plugins can load things from other sites. That policy is also a protection, so only use plugins and themes you trust. The extension only runs on discord.com, and has no part that updates itself. [How to use it](BROWSER.md)

## Discord Phoenix

To have plugins there, N3kCord reads the connection between Phoenix and Discord. That connection carries your account's token, so this is what protects it:

- The engine runs on your computer and sends nothing to N3kCord or its author. It reads only the connections to Discord's API and gateway, and passes others on unread. Discord's certificate is checked as usual. Eight plugins also contact other services when they are on. Translate, for example, sends the text you translate. [Which, and what they get](PHOENIX.md#what-they-send-to-others).
- **Windows is not changed.** No certificate is added to its store, and its proxy settings stay as they are. Only the Phoenix that N3kCord starts trusts the engine.
- The certificate is made on your computer. The key that signed it is thrown away at once, and the other one can be read only by your Windows account.
- The engine's port needs a password that is new each time and that only Phoenix gets, so other programs cannot use it.
- The engine does not hand sign-in requests, passwords or the messages that hold the token to plugins, and does not log them. This is not a sandbox: a plugin that you add yourself runs inside N3kCord and could get around it.

What you should know before you use it:

- **Discord could notice it.** The connection reaches its servers from N3kCord instead of from Phoenix, and does not look exactly the same. The risk for your account may be higher than with Vencord in Discord Classic, so do not use it with an account you cannot afford to lose.
- **A few plugins contact Discord on their own.** They are marked in the app, and [the engine limits how often](PHOENIX.md#how-often-plugins-ask-discord). None of N3kCord's own sends messages, adds friends or joins servers by itself. This only lowers the risk.
- **Antivirus programs may block it.** `n3kcord-phoenix.exe` loads `n3kcord_hook.dll` into Phoenix when it starts it. Malware uses the same method, and the files are not signed. The source is in [`phoenix/hook`](../phoenix/hook) and [`phoenix/launcher`](../phoenix/launcher).
- **A Windows proxy is not used** by Phoenix while it runs through N3kCord.

A program that already runs under your Windows account could still get at these things, as it could with Discord itself.

## Test environment

Tests use copies of Discord with a separate profile. `ecosystem/sandbox/injector.js` blocks writes that would reach your real installation: autostart, the `discord://` handler, shortcuts and Discord's updater. What it cannot block is backed up first and restored, and each run compares the registry and shortcuts before and after.

A test client exposes a debugging port on `127.0.0.1` while it runs, so any program on the computer could control it. Do not sign in to it with your main account.

`.testenv/` holds test profiles and is ignored by Git. CI fails if it is ever tracked.
