# Security

- **Plugins are code.** They run with your Discord client's full access to your account. N3kCord comes with official Vencord plugins and its own. You decide what else to add.
- **Terms of Service.** Client mods are against Discord's rules.
- **Report a problem** privately through [GitHub's security advisories](https://github.com/n3k4a-Edu/N3kCord/security/advisories/new).

## Updates

**Vencord** is downloaded as source from its official repository at one exact commit, over HTTPS, and built on your computer. You trust the Vencord team's repository, as you do when you use Vencord.

**N3kCord** is downloaded from this repository's releases and refused unless it matches the SHA-256 that GitHub publishes. This detects damaged downloads. It does not protect against a compromised GitHub account, because releases are not code-signed.

Every build is checked again before it is activated.

## The app

It listens on `127.0.0.1` only, checks the Host header, and needs a token that changes on every start. Its window has no access to Node. Backups in `%LOCALAPPDATA%\N3kCordManager\backups` are copies of your Vencord settings and can hold API keys that you gave to plugins.

## Discord Phoenix

To have plugins there, N3kCord reads the connection between Phoenix and Discord. That connection carries your account's token, so this is what protects it:

- The engine runs on your computer. Traffic goes from it to Discord and nowhere else, and Discord's certificate is checked as usual.
- **Windows is not changed.** No certificate is added to its store, and its proxy settings stay as they are. Only the Phoenix that N3kCord starts trusts the engine.
- The certificate is made on your computer. The key that signed it is thrown away at once, and the other one can be read only by your Windows account.
- The engine's port needs a password that is new each time and that only Phoenix gets, so other programs cannot use it.
- Plugins never see sign-in requests, passwords or the messages that hold the token. The log does not contain them either.

A program that already runs under your Windows account could still get at these things, as it could with Discord itself.

## Test environment

Tests use copies of Discord with a separate profile. `ecosystem/sandbox/injector.js` blocks writes that would reach your real installation: autostart, the `discord://` handler, shortcuts and Discord's updater. What it cannot block is backed up first and restored, and each run compares the registry and shortcuts before and after.

A test client exposes a debugging port on `127.0.0.1` while it runs, so any program on the computer could control it. Do not sign in to it with your main account.

`.testenv/` holds test profiles and is ignored by Git. CI fails if it is ever tracked.
