# Installation

Installing works exactly as it does for Vencord. You need Windows 10 or 11 and Discord Classic.

> No release has been published yet, so there is nothing to download. For now, [build it yourself](#build-it-yourself).

![Installing, then uninstalling](images/install.gif)

1. Open `VencordInstaller.exe`. There is no setup wizard. The file is not code-signed, so Windows SmartScreen may warn about it.
2. Select your Discord.
3. Choose **Install Vencord**.

If Discord is open, the installer closes it first and starts it again afterwards. Your Vencord settings, themes and plugins are shared, so they stay as they were.

The same window has **Repair Vencord** and **Uninstall Vencord**. Uninstalling gives back the original Discord. If you used official Vencord before, open its installer and install it again.

`VencordInstallerCli.exe` does the same from a terminal, with `-install`, `-repair` and `-uninstall`.

## Vencord Manager (optional)

`VencordManager-Setup-<version>.exe` installs a separate app for managing plugins and backups, going back to older versions, and moving to Discord Phoenix. Discord does not need it to run Vencord. See [Features](FEATURES.md#vencord-manager).

## Build it yourself

You need Node 22.18 or newer and pnpm.

```powershell
pnpm install --frozen-lockfile
pnpm --dir ecosystem/desktop install --frozen-lockfile
node ecosystem/stage.ts --installer
```

This writes the Vencord Manager setup to `release/out`. It contains the Vencord build, so you can install Vencord from its **Home** page without a release.

The installer is a separate repository, [n3k4a-Edu/Installer](https://github.com/n3k4a-Edu/Installer), with its own build instructions. It downloads Vencord from this repository's releases.
