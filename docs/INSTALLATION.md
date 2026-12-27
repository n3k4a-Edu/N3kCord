# Installation

This is for the Discord app on Windows 10 or 11. For discord.com, see [Discord in the browser](BROWSER.md). If you used official Vencord before, your plugins, settings and themes stay as they are.

1. Download `N3kCordManager-Setup-<version>.exe` from the [latest release](https://github.com/n3k4a-Edu/N3kCord/releases/latest) and open it. The file is not code-signed, so Windows may show a warning.
2. Quit Discord, including its icon next to the clock.
3. Select **Discord Classic**, or Discord PTB or Canary if you use one of those, then choose **Install Vencord** (or **Install Vencord Arabic**).

![The Home page of N3kCord](images/manager-home.png)

If another client mod is installed, N3kCord asks before replacing it and keeps it. Uninstalling brings it back.

## Uninstall

Quit Discord and choose **Uninstall**. Discord goes back to what it was before. Then remove the app in Windows Settings > Apps.

Two folders are kept: your Vencord settings in `%APPDATA%\Vencord`, and N3kCord's builds, backups and your own plugins in `%LOCALAPPDATA%\N3kCordManager`. Only delete the second one after uninstalling N3kCord from Discord, because Discord loads it from there.

## Check your download

GitHub shows a SHA-256 for every file on the release page. Compare it with:

```powershell
Get-FileHash .\N3kCordManager-Setup-<version>.exe
```

## Build it yourself

You need Git, Node 22.18 or newer, pnpm, and a current Rust with the MSVC toolchain. Use a full clone, not the ZIP file.

```powershell
git clone https://github.com/n3k4a-Edu/N3kCord
cd N3kCord
git remote add upstream https://github.com/Vencord/Vencord
git fetch --no-tags upstream main
pnpm install --frozen-lockfile
pnpm --dir ecosystem/desktop install --frozen-lockfile
cargo build --release --locked --manifest-path phoenix/Cargo.toml
node ecosystem/stage.ts --installer
```

The setup is written to `release/out`.

## macOS and Linux

N3kCord's app is only made for Windows. [The extension for browsers](BROWSER.md) works on every system. The Vencord source in this repository builds on every system, but there [official Vencord](https://vencord.dev) is the better choice.
