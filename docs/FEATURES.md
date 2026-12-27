# Features

## From official Vencord

Everything Vencord has for Discord on Windows is here: its official plugins, themes and QuickCSS, settings sync, and blocked Discord analytics. Only its own updater is off, because N3kCord does the updates.

## Discord in Arabic

On the Home page you choose what to install: official Vencord alone, or Vencord Arabic, which is Vencord with Discord in Arabic and eight more plugins from that project. Each has updates of its own. [More](VENCORD_ARABIC.md)

## In the browser

An extension for discord.com in Chrome, Edge, Brave and Opera, with your own plugins inside. The app builds and updates it, and a ZIP file on the release page is for macOS and Linux. [More](BROWSER.md)

## N3kCord Manager

A Windows app around Vencord. After installing, it does not have to be open for Discord Classic.

![N3kCord's Home page](images/manager-home.png)

| Page    | What you can do                                                      |
| ------- | -------------------------------------------------------------------- |
| Home    | Install or uninstall, open Discord, add your own plugins, prepare the browser extension |
| Plugins | Read what each plugin does and switch it on or off                   |
| Phoenix | Choose plugins for Discord Phoenix                                   |
| Updates | Update Vencord and N3kCord separately, and go back to an older build |
| Backups | Save and restore your Vencord settings                               |
| Tests   | Check plugins in a separate copy of Discord. For developers          |
| Logs    | See what the app did                                                 |

### Your own plugins, without a build setup

Pick a folder, and N3kCord builds Vencord with your userplugins, without Git, Node, pnpm or a terminal. Updates keep them, and you can go back to an older version. [More](CUSTOM_PLUGINS.md)

### Vencord updates straight from the source

Vencord comes from its official repository, not from this fork's releases. [More](UPDATE_GUIDE.md)

### Undo

Your Vencord settings are backed up before every Vencord plugin you switch in N3kCord, and older versions are one click away. [More](BACKUP_RESTORE.md)

## Discord Phoenix (preview)

An engine for Discord's new native app, with 124 of Vencord's plugins and 2 from Vencord Arabic, their commands and an overlay. [More](PHOENIX.md)

## A public test record

All 166 official plugins for Discord on Windows, and one for developers, were loaded in a real, signed-out Discord client, and every patch matched, alone and all together. That checks loading, not every feature: only one plugin's feature has been verified so far, because most need a signed-in account. [How testing works](TESTING_GUIDE.md) · [All results](PLUGIN_TEST_MATRIX.md)
