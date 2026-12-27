# Changelog

## 1.15.23-n3k.8

- **Discord in the browser**: an extension for Chrome, Edge, Brave and Opera, with official Vencord or Vencord Arabic. The app builds it with your own plugins and keeps it up to date from the official Vencord repository. For macOS and Linux there is a ZIP file on the release page. [How to use it](BROWSER.md)
- The Home page is now three steps: where you use Discord, what you want there, and install

## 1.15.23-n3k.7

- **Choose what to install** on the Home page: official **Vencord** alone, or **Vencord Arabic**. That is Vencord with Discord in Arabic and eight more plugins from [Vencord Arabic](VENCORD_ARABIC.md) by viciouscal: CopyUserMention, CustomUserColors, HomeTyping, IRememberYou, PasscodeLock, ShowBadgesInChat, SmoothType and WhosWatching
- **Vencord Arabic has its own updates.** New Arabic text comes straight from its repository. New plugin code is announced, and comes with N3kCord after it was read
- Discord Phoenix: HomeTyping and IRememberYou, with the command `.remembered`
- The [website](https://n3k4a-edu.github.io/N3kCord/plugins.html) lists every plugin for Discord and for Phoenix, with a search, in English and Arabic
- The README lists the official download of N3kCord, Vencord, Vencord Arabic and VoiceTimeMachine

## 1.15.23-n3k.6

- **Report a problem**: the Logs page prepares a text with the versions, your Phoenix plugins and the end of the log. It leaves out names of folders, accounts and your own plugins, and nothing is sent. You read it and paste it on GitHub yourself
- Discord Phoenix: a plugin is only stopped when it fails three times within ten minutes, and then you get a notification. Before, three errors in a whole day were enough, nobody told you, and its commands went to the channel as normal messages
- Discord Phoenix: reactions to one message count as one limit, so quick ones no longer make Discord ask every plugin to wait
- Discord Phoenix: the answer of a slow command also arrives when the connection was lost meanwhile
- Discord Phoenix: fixes in BlurNSFW, CustomCommands, CustomRPC, EditUsers, IrcColors, MessageLogger, MusicRichPresence, NoReplyMention, RelationshipNotifier and SuperReactionTweaks. BlurNSFW now looks up a channel that Discord left out when it started, so it is marked as acting on its own

## 1.15.23-n3k.5

- Discord Phoenix: MoreQuickReactions, NoMaskedUrlPaste, ShikiCodeblocks and VoiceChatDoubleClick, so 124 of Vencord's plugins now have a version for it
- Discord Phoenix: BetterGifPicker never opened the favorites, because it did not recognize the search field of the GIF picker

## 1.15.23-n3k.4

- Discord Phoenix: AlwaysTrust, CharacterCounter, AlwaysExpandRoles, BetterGifPicker, BetterUploadButton, MessageClickActions and StreamerModeOnStream, so 120 of Vencord's plugins now have a version for it. Most of these press buttons through what Phoenix offers to screen readers, and still have to be tried in its main window
- Discord Phoenix: `.debug window` copies which buttons Phoenix has, for people who want to help

## 1.15.23-n3k.3

- **Discord PTB and Canary**: they are in the list on the Home page when you have them, and you can install into each on its own
- Discord Phoenix: QuickReply, QuickMention, GifPaste, StickerPaste and MutedServersActivityBadge, so 113 of Vencord's plugins now have a version for it
- Custom plugins can bring a version for Vencord and one for Discord Phoenix in the same folder. [VoiceTimeMachine](https://github.com/n3k4a-Edu/VoiceTimeMachine), which records your voice calls, is the first
- Discord Phoenix: a slow translation can no longer let a message through untranslated when another plugin also takes its time

## 1.15.23-n3k.2

- Discord Phoenix: 81 more plugins, so 108 of Vencord's now have a version for it. The guide says [why the others do not](PHOENIX.md#what-cannot-be-done)
- Discord Phoenix: commands that you type as a message, and an overlay that draws over the window
- Discord Phoenix: RelationshipNotifier also tells you what happened while N3kCord was closed, and ServerInfo answers in the channel instead of with a notification
- Discord Phoenix: a guard limits how often plugins may ask Discord, and plugins that act on their own are marked and no longer turned on by **Turn on the ones I use in Vencord**
- The app asks before it adds custom plugins, and notes on a few Vencord plugins what to know about them
- The Phoenix page has a search box, a filter, and groups
- The engine now closes together with Phoenix
- An older release is no longer offered as an update

## 1.15.23-n3k.1

The first release, on Vencord 1.15.23 at `39263b01c`.

- All 166 official Vencord plugins for Discord on Windows
- N3kCord Manager for Windows: install and uninstall, plugin switches, backups, versions and rollback
- Install custom plugins: builds Vencord with your own userplugins on your computer
- Two separate update tracks: Vencord from its official repository, N3kCord from its own releases
- Discord Phoenix preview: an engine of its own with 27 plugins, and a format for writing more
- Load results for every official plugin in a real Discord Classic client
