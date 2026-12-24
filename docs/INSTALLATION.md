# Installation

You need Windows 10 or 11 and the Discord desktop app. If you used official Vencord before, your plugins, settings and themes stay as they are.

1. Download `N3kCordManager-Setup-<version>.exe` from the [latest release](https://github.com/n3k4a-Edu/N3kCord/releases/latest) and open it. The file is not code-signed, so Windows may show a warning.
2. Quit Discord, including its icon next to the clock.
3. Select **Discord Classic**, then choose **Install N3kCord**.

![The Home page of N3kCord](images/manager-home.png)

If another client mod is installed, N3kCord asks before replacing it and keeps it. Uninstalling brings it back.

## Uninstall

Quit Discord and choose **Uninstall N3kCord**. Discord goes back to what it was before. Then remove the app in Windows Settings > Apps. Your Vencord settings in `%APPDATA%\Vencord` are kept.

## Check your download

GitHub shows a SHA-256 for every file on the release page. Compare it with:

```powershell
Get-FileHash .\N3kCordManager-Setup-<version>.exe
```

## Build it yourself

You need Node 22.18 or newer, pnpm, and Rust with the MSVC toolchain.

```powershell
pnpm install --frozen-lockfile
pnpm --dir ecosystem/desktop install --frozen-lockfile
cargo build --release --locked --manifest-path phoenix/Cargo.toml
node ecosystem/stage.ts --installer
```

The setup is written to `release/out`.

## macOS and Linux

N3kCord's app is only made for Windows. The Vencord source in this repository builds on every system, but there [official Vencord](https://vencord.dev) is the better choice.
