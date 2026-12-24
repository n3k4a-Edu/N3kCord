# Backup and restore

Vencord Manager can save your Vencord settings: which plugins are on, their options, and your QuickCSS. It does not save themes, messages or your Discord account.

![Backing up and restoring](images/backup-restore.gif)

## Back up

Open **Backups** and choose **Back up now**. A backup is also made automatically before every plugin change and every restore.

## Restore

1. Quit Discord, including its icon next to the clock.
2. Open **Backups** and choose **Restore** beside the backup you want.

Your current settings are saved as a new backup first, so a restore can be undone.

## Where backups are

`%LOCALAPPDATA%\VencordManager\backups`, one folder per backup. You can copy these folders to another computer. Old backups are never deleted automatically.
