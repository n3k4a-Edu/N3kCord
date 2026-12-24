# Backup and restore

N3kCord copies your Vencord settings and QuickCSS before every change it makes to your Vencord plugins, and before every restore.

![Backing up and restoring](images/backup-restore.gif)

- **Back up now:** the **Backups** page.
- **Restore:** quit Discord, then choose **Restore** next to a backup. Your current settings are backed up first, so you can undo it.

Backups are in `%LOCALAPPDATA%\N3kCordManager\backups`, one folder each. They contain your plugin settings, which can include API keys that you typed into a plugin. Do not share them.

Themes and your own plugins are not backed up, and neither are the settings and data of Phoenix plugins, which are in `%LOCALAPPDATA%\N3kCordManager\phoenix`.
