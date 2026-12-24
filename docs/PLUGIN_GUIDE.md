# Plugin guide

A plugin adds something to Discord or changes it. Vencord comes with 174 of them, and almost all are off until you turn them on.

## Turn plugins on and off

**In Discord:** User Settings > Vencord Settings > Plugins. This is also where a plugin's own options are.

**In Vencord Manager:** quit Discord first, including its icon next to the clock, then use the switch on the **Plugins** page.

![Turning on a plugin in Vencord Manager](images/plugins.gif)

Your settings are backed up before every change in Vencord Manager.

## Read a plugin's details

Choose a plugin's name to see who made it, whether it is official, which plugins it needs, whether it exists on Phoenix, and how it was tested.

![Plugin details](images/manager-plugins.png)

## A plugin working in Discord

This is `oneko`, which adds a cat that follows your mouse.

![The oneko plugin running in Discord Classic](images/plugin-in-discord.gif)

## Where plugins come from

| Folder | Plugins |
|---|---|
| `src/plugins` | Official Vencord plugins |
| `src/forkplugins` | Added by this fork |
| `src/userplugins` | Your own. Git ignores this folder |

To write one, follow [Vencord's documentation](https://docs.vencord.dev). The same format works in all three folders.

Plugins are code with full access to your Discord account. Only add plugins you trust.
