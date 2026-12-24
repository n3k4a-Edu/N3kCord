# User guide

This is about the optional Vencord Manager. To install Vencord, see [Installation](INSTALLATION.md).

## Plugins

Quit Discord, then use the switch beside a plugin. The change applies the next time Discord starts. Vencord Manager backs up your settings before every change. A plugin's own options are in Discord under **Settings > Vencord > Plugins**.

**Test status** says whether the plugin's feature was seen working. BLOCKED means it could not be checked, not that it is broken. The [testing guide](TESTING_GUIDE.md) explains every status.

## Backup and restore

**Backups** keeps copies of your settings and QuickCSS in `%LOCALAPPDATA%\VencordManager\backups`. Restoring needs Discord closed, and saves your current settings first.

## Updates and going back

**Updates** lists the builds on your computer. Choose **Use this version** to switch, then restart Discord. Downloads are checked against the checksum GitHub publishes, and damaged builds are refused.

## Moving to Phoenix

1. On **Home**, choose **Get PhoeCord**. The app downloads its installer, checks it and opens it.
2. On **Phoenix**, choose **Copy my plugins to PhoeCord**. The list there shows which of your plugins have a port.
3. Open Phoenix from **Home**.

## Problems

| Problem | What to do |
|---|---|
| "Quit Discord first" | Right-click Discord's icon next to the clock and choose Quit |
| Discord updated and Vencord is gone | Choose **Install Vencord** in the installer again |
| Discord shows an error at startup | Choose an older build in **Updates**, or uninstall with the installer |
| A plugin misbehaves | Turn it off, then restore a backup if needed |
| Something else | See **Logs**, or `%LOCALAPPDATA%\VencordManager\manager.log` |

## Questions

**Can I be banned?** Client mods break Discord's Terms of Service. Discord may act against accounts that use them.

**Is this official Vencord?** It is a fork: Vencord's own code and plugins, kept up to date with the official project, plus additions. It is not run by the Vencord team, so do not ask them for support with it.

**Do Vencord plugins run on Phoenix?** No. PhoeCord provides separate ports of many of them.
