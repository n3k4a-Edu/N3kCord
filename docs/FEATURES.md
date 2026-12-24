# Features

## From official Vencord

Everything Vencord has is here, unchanged: all 174 official plugins, themes and QuickCSS, settings sync, blocked Discord analytics, and support for Stable, PTB and Canary.

## Added by this fork

### Vencord Manager

An optional Windows app. Vencord works without it.

![Vencord Manager home](images/manager-home.png)

| Page | What you can do |
|---|---|
| Home | See your Discord versions, install or uninstall Vencord, open Discord |
| Plugins | Read what each plugin does and switch it on or off |
| Tests | Check plugins in a separate copy of Discord. For developers |
| Phoenix | See which of your plugins exist on Discord Phoenix, and copy them there |
| Updates | See new official changes, and go back to an older build |
| Backups | Save and restore your settings |
| Logs | See what the app did |

### A public test record for every plugin

Each official plugin is loaded on its own in a real Discord client, and the result is published. All 166 plugins that apply to Discord Classic load and patch it cleanly, alone and all together. Only one plugin's feature has been verified so far, because most features need a signed-in account. [How testing works](TESTING_GUIDE.md) · [All results](PLUGIN_TEST_MATRIX.md)

### Help with Discord Phoenix

Vencord cannot run on Discord's new native client. This fork shows which of your plugins have a port in [PhoeCord](https://github.com/Nanda070/phoecord) and helps you move. [Phoenix support](PHOENIX_SUPPORT.md)

### Updates you can review

Official Vencord changes are merged with their full history on a separate branch, checked, and proposed as a pull request. [How updating works](UPDATE_GUIDE.md)
