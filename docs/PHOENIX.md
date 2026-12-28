# Discord Phoenix (preview)

Phoenix is Discord's new native desktop app. It is written in Rust and has no JavaScript, so Vencord cannot run in it: there is nothing for Vencord to patch. N3kCord has its own engine for Phoenix instead, with 124 of Vencord's plugins and 2 from Vencord Arabic written again for it.

> [!CAUTION]
> **Do not open Discord Phoenix with N3kCord, with any account.** On 28 December 2026 Discord closed a test account seconds after three messages were sent in Phoenix through N3kCord, and wrote that it saw suspicious activity and a broken rule. Discord did not name the exact reason, but N3kCord's engine for Phoenix is the likely one. If you used it: open Phoenix without N3kCord from now on, and look at **Settings > Account Standing**. If Discord closed your account, use **Forgot your password** in Discord. The next version will not run this engine. The normal Discord app and the browser do not use it.

> [!IMPORTANT]
> This is a preview. Phoenix 2.0.102170 was seen reaching its sign-in screen through the engine, reacting to an answer that a plugin changed, and running a custom plugin. It also signed in to a simulated Discord with a made-up account, with almost all plugins on and without an error from any of them. After that it shows "No Access", because Discord only gives it to selected accounts, so nobody has seen the plugins in its main window yet. If you try it, please [report what you see](https://github.com/n3k4a-Edu/N3kCord/issues).

## Use it

1. Quit Phoenix if it is open.
2. On N3kCord's **Phoenix** page, turn on plugins, or choose **Turn on the ones I use in Vencord**. That leaves off the ones that act on their own, and names them.
3. On **Home**, select **Discord Phoenix** and choose **Open Phoenix with N3kCord**.

Keep N3kCord running, because the plugins run in it. You can close its window.

If Phoenix restarts itself, quit it and open it from N3kCord again. Otherwise it runs without plugins.

Phoenix has to be installed already. N3kCord does not unlock it for accounts that Discord has not given it to. If Discord offered it to you and it does not install, turn off **Block Discord Phoenix** in Vencord's settings in Discord Classic: Vencord blocks it by default, because Vencord does not work there.

![The Phoenix page](images/manager-phoenix.png)

## Plugins

[Search them on the website](https://n3k4a-edu.github.io/N3kCord/plugins.html#phoenix), with what each one does, in English and Arabic.

| About                    | Plugins                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Your status              | AutoDNDWhilePlaying, CustomIdle, CustomRPC, GameActivityToggle, IgnoreActivities, MusicRichPresence                                                                                                                                                                                                                                                                                                                                                     |
| Messages you send        | AddAttachments, AnonymiseFileNames, BetterGifPicker, BetterUploadButton, CharacterCounter, ClearURLs, CustomCommands, GifPaste, GifProviderSwitcher, GreetStickerPicker, MessageClickActions, MoreQuickReactions, NoMaskedUrlPaste, NoReplyMention, petpet, PreviewMessage, QuickMention, QuickReply, SendTimestamps, SilentMessageToggle, SilentTyping, SpotifyShareCommands, StickerPaste, SuperReactionTweaks, TextReplace, Translate, VoiceMessages |
| Messages you see         | AlwaysTrust, BetterSearch, CopyEmojiMarkdown, Dearrow, DontRoundMyTimestamps, FixCodeblockGap, JumpToTop, MessageLatency, MessageLinkEmbeds, MessageLogger, NoBlockedMessages, OpenInApp, ReplaceGoogleSearch, ReplyTimestamp, RevealAllSpoilers, ShikiCodeblocks, Unindent, UnsuppressEmbeds, ValidReply, ValidUser, ViewRaw, WhoReacted                                                                                                               |
| Pictures and files       | BetterGifAltText, BlurNSFW, CopyFileContents, DirectFileDownload, FixImagesQuality, HideMedia, ImageFilename, ImageLink, ImageZoom, NoMosaic, PictureInPicture, ReverseImageSearch, ViewIcons, VoiceDownload                                                                                                                                                                                                                                            |
| People                   | CopyUserURLs, EditUsers, ForceOwnerCrown, FriendInvites, ImplicitRelationships, IRememberYou, IrcColors, MutualGroupDMs, NoProfileThemes, PlatformIndicators, RelationshipNotifier, ReviewDB, ShowConnections, ShowMeYourName, ShowTimeoutDuration, SortFriendRequests, UserMessagesPronouns, UserVoiceShow                                                                                                                                                           |
| Servers                  | AccountPanelServerProfile, AlwaysExpandRoles, BetterRoleContext, BetterRoleDot, ExpressionManager, MemberCount, MutedServersActivityBadge, NewGuildSettings, NoServerEmojis, OverrideForumDefaults, PauseInvitesForever, PermissionsViewer, ServerInfo, ServerListIndicators                                                                                                                                                                            |
| Voice and music          | BiggerStreamPreview, CallTimer, DisableCallIdle, SpotifyControls, VcNarrator, VoiceChatDoubleClick, VolumeBooster                                                                                                                                                                                                                                                                                                                                       |
| Notifications and typing | HomeTyping, NoPendingCount, NoTypingAnimation, OnePingPerDM, PinDMs, ReadAllNotificationsButton, TypingIndicator, TypingTweaks, XSOverlay                                                                                                                                                                                                                                                                                                                           |
| Privacy and the app      | BetterSessions, LoadingQuotes, NoF1, NoTrack, oneko, StartupTimings, StreamerModeOnStream, SupportHelper, VencordToolbox                                                                                                                                                                                                                                                                                                                                |

All of them are off until you turn them on. Many differ from the original, because the engine cannot change Phoenix's window. It works with what Phoenix and Discord say to each other, with commands, and with an overlay. Most descriptions say what is different.

The [test matrix](PLUGIN_TEST_MATRIX.md) shows for every Vencord plugin whether it is here.

### Commands

Where Vencord adds a button or a menu entry, you type a command as a message here. It starts with a dot or a slash. Discord does not get the command, and only you see the answer. This works only while the plugin is on and Phoenix was opened from N3kCord. If you misspell a command or its plugin is off, it is sent as a normal message that everyone sees.

Some commands change something for everybody, such as `.greet`, `.edit`, `.embeds` or `.emojidelete`. petpet, QuickReply, QuickMention, SpotifyShareCommands, CustomCommands and Translate turn your command into another message and send that.

Send a command with `--help` after it to see how it is used, such as `.download --help`. `.toolbox` lists your plugins that are on, with most of their commands.

<details>
<summary>All commands</summary>

| Command                | What it does                                                                                                                        | Plugin                     |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| `.exitidle`            | Goes online again after you were idle                                                                                               | CustomIdle                 |
| `.gameactivity`        | Switches game activity on or off                                                                                                    | GameActivityToggle         |
| `.spotifyactivity`     | Switches Spotify activity on or off                                                                                                 | GameActivityToggle         |
| `.attach`              | Adds the files you send with it to your own message. As a reply                                                                     | AddAttachments             |
| `.commands`            | Lists the commands you made                                                                                                         | CustomCommands             |
| `.greet`               | Greets a new member with a sticker: wumpus, nelly, clyde, choco, doggo, peach. As a reply                                           | GreetStickerPicker         |
| `.petpet`              | Sends a GIF of a hand that pets a picture: of @user, of the message you reply to, or behind a link                                  | petpet                     |
| `.preview`             | Shows your message only to you                                                                                                      | PreviewMessage             |
| `.reply`               | Sends your text as a reply to the last message. With `^2` before the text it is the one before it                                   | QuickReply                 |
| `.edit`                | Changes the text of your last message in this channel. ^2 is the one before it. As a reply it changes that message                  | QuickReply                 |
| `.mention`             | Sends your text with a mention of the author instead of a reply. As a reply                                                         | QuickMention               |
| `.nosticker`           | Drops the sticker that waits for your next message in this channel                                                                  | StickerPaste               |
| `.track`               | Sends a link to the track you hear, with your text before it                                                                        | SpotifyShareCommands       |
| `.album`               | The same for its album                                                                                                              | SpotifyShareCommands       |
| `.artist`              | The same for its artist                                                                                                             | SpotifyShareCommands       |
| `.translate`           | As a reply, shows the translation of a message. With a text, sends its translation                                                  | Translate                  |
| `.voice`               | Opens a window to record a voice message for this channel. Nothing is sent before you choose Send there                             | VoiceMessages              |
| `.emoji`               | Copies emojis as text, from your text or from the message you reply to                                                              | CopyEmojiMarkdown          |
| `.top`                 | Links to the first message in this channel                                                                                          | JumpToTop                  |
| `.open`                | Opens a link in its app                                                                                                             | OpenInApp                  |
| `.search`              | Gives links that search for a text, or for the message you reply to                                                                 | ReplaceGoogleSearch        |
| `.reveal`              | Reveals all spoilers in a message. As a reply                                                                                       | RevealAllSpoilers          |
| `.revealall`           | Reveals all spoilers in this channel, except in your own messages                                                                   | RevealAllSpoilers          |
| `.embeds`              | Shows the embeds of a message again, or removes them, for everybody. As a reply                                                     | UnsuppressEmbeds           |
| `.raw`                 | Shows and copies the raw data of the message you reply to, its text, this channel or this server                                    | ViewRaw                    |
| `.whoreacted`          | Lists who reacted to a message. As a reply                                                                                          | WhoReacted                 |
| `.react`               | Adds up to 5 reactions to a message, by emoji or by number in your own list. As a reply                                             | MoreQuickReactions         |
| `.copyfile`            | Copies the contents of a text file. As a reply                                                                                      | CopyFileContents           |
| `.download`            | Saves the file of a message into your Downloads folder. As a reply                                                                  | DirectFileDownload         |
| `.hidemedia`           | Hides the attachments, embeds and stickers of a message, or shows them again. As a reply                                            | HideMedia                  |
| `.pip`                 | Opens the video of a message in a window that can float above everything. As a reply                                                | PictureInPicture           |
| `.code`                | Opens the code blocks of a message in a window, with the colors of VS Code. As a reply                                              | ShikiCodeblocks            |
| `.imagesearch`         | Gives links that search for the picture of a message. As a reply                                                                    | ReverseImageSearch         |
| `.avatar`              | Shows the avatar of a user, or your own                                                                                             | ViewIcons                  |
| `.banner`              | Shows the banner of a user, or your own                                                                                             | ViewIcons                  |
| `.decoration`          | Shows the avatar decoration of a user, or your own                                                                                  | ViewIcons                  |
| `.servericon`          | Shows the icon of this server                                                                                                       | ViewIcons                  |
| `.serverbanner`        | Shows the banner of this server                                                                                                     | ViewIcons                  |
| `.groupicon`           | Shows the icon of this group                                                                                                        | ViewIcons                  |
| `.download`            | Saves a voice message into your Downloads folder. As a reply                                                                        | VoiceDownload              |
| `.userurl`             | Copies the link to someone's profile. Without a user it takes the author of the message you reply to                                | CopyUserURLs               |
| `.edituser`            | Changes how someone looks to you                                                                                                    | EditUsers                  |
| `.createfriendinvite`  | Generates a friend invite link                                                                                                      | FriendInvites              |
| `.friendinvites`       | View a list of all generated friend invites                                                                                         | FriendInvites              |
| `.revokefriendinvites` | Revokes all generated friend invites                                                                                                | FriendInvites              |
| `.implicit`            | Lists people Discord thinks you should be friends with                                                                              | ImplicitRelationships      |
| `.remembered` | Lists the people you wrote to and the owners of your servers. With `clear` it empties the list | IRememberYou |
| `.reviews`             | Shows the reviews of a user or of this server                                                                                       | ReviewDB                   |
| `.serverprofile`       | Shows your profile in this server                                                                                                   | AccountPanelServerProfile  |
| `.role`                | Shows the colour, id, position and icon of a role in this server                                                                    | BetterRoleContext          |
| `.rolecolor`           | Copies the role colour of someone in this server                                                                                    | BetterRoleDot              |
| `.clone`               | Copies the first emoji of the message to a server of yours. As a reply                                                              | ExpressionManager          |
| `.emojirename`         | Gives an emoji of this server another name                                                                                          | ExpressionManager          |
| `.emojidelete`         | Deletes an emoji of this server, after you confirmed it                                                                             | ExpressionManager          |
| `.stickerlink`         | Copies the link to the sticker of the message. As a reply                                                                           | ExpressionManager          |
| `.pauseinvites`        | Pauses the invites of this server until you resume them                                                                             | PauseInvitesForever        |
| `.resumeinvites`       | Opens the invites of this server again                                                                                              | PauseInvitesForever        |
| `.permissions`         | Shows the permissions of this server's roles, or of a user, role or channel                                                         | PermissionsViewer          |
| `.serverinfo`          | Shows the info of this server                                                                                                       | ServerInfo                 |
| `.serverpeople`        | Shows which friends, blocked and ignored users are in this server                                                                   | ServerInfo                 |
| `.streampreview`       | Shows the preview of someone's stream                                                                                               | BiggerStreamPreview        |
| `.play`                | Goes on playing on Spotify                                                                                                          | SpotifyControls            |
| `.pause`               | Pauses Spotify                                                                                                                      | SpotifyControls            |
| `.next`                | Plays the next track on Spotify                                                                                                     | SpotifyControls            |
| `.prev`                | Plays the previous track on Spotify, or this one from its start                                                                     | SpotifyControls            |
| `.shuffle`             | Switches shuffle on Spotify                                                                                                         | SpotifyControls            |
| `.repeat`              | Repeats everything, one track or nothing on Spotify                                                                                 | SpotifyControls            |
| `.volume`              | Sets Spotify's volume from 0 to 100                                                                                                 | SpotifyControls            |
| `.seek`                | Jumps to a time in the track on Spotify, such as 1:20                                                                               | SpotifyControls            |
| `.uservolume`          | Makes a user or their stream louder than Discord allows                                                                             | VolumeBooster              |
| `.pin`                 | Pins this direct message or group. With a number it goes to that position of the custom order                                       | PinDMs                     |
| `.unpin`               | Unpins this direct message or group, or the one with this number in .pins                                                           | PinDMs                     |
| `.pins`                | Lists your pinned direct messages and groups                                                                                        | PinDMs                     |
| `.readall`             | Marks everything in your servers as read                                                                                            | ReadAllNotificationsButton |
| `.sessions`            | Shows the devices on which you are signed in                                                                                        | BetterSessions             |
| `.sessionname`         | Names a device by its number in .sessions. Without a name it gets its own one back                                                  | BetterSessions             |
| `.startup`             | Shows the times of the last start                                                                                                   | StartupTimings             |
| `.debug`               | Copies debug info. With "plugins" only the list of plugins, and with "window" which buttons Phoenix has, without anything you wrote | SupportHelper              |
| `.toolbox`             | Lists your plugins and their commands, or switches one                                                                              | VencordToolbox             |

</details>

DirectFileDownload and VoiceDownload both have `.download`. If both are on, DirectFileDownload answers, which saves voice messages too.

### Overlay

CallTimer, CharacterCounter, HomeTyping, LoadingQuotes, MemberCount, MutedServersActivityBadge, oneko, ServerListIndicators, SpotifyControls and TypingTweaks draw in a second window that lies exactly over Phoenix's. It follows Phoenix, and hides behind other windows with it. You cannot click it, which is why SpotifyControls has commands instead of buttons.

ImageZoom and NoF1 use a small Windows PowerShell helper that takes keys while Phoenix is in front. AlwaysExpandRoles, BetterGifPicker, BetterUploadButton, CharacterCounter, MessageClickActions, NoMaskedUrlPaste, StreamerModeOnStream and VoiceChatDoubleClick share another one. It uses what Phoenix offers to screen readers to read how long your message is, to press buttons for you, and to know when a click joins a voice channel or a link would replace selected text. It runs only while one of them is on. An antivirus program may ask about it. PictureInPicture, ShikiCodeblocks and VoiceMessages open a small window of Microsoft Edge.

### How often plugins ask Discord

All requests of plugins to Discord go through one guard, one at a time. For something you do, such as a command, plugins together may send 30 a minute and 300 an hour. By themselves it is 10 a minute and 120 an hour, at least a second apart. Discord publishes no limits for people, so these numbers are careful guesses. If Discord says to wait, plugins wait. If it wants to check your account, they stop for a day, or until you open Phoenix from N3kCord again. A status that a plugin sets is sent at most every 5 seconds. Plugins may never add friends, join servers, open direct messages or pay for you, and only delete, send, or change servers and channels when you did something that asks for it. The few that contact Discord on their own are marked in the app. This guards against mistakes. It does not stop a plugin that you add from getting around it.

### What they send to others

These ask a service other than Discord. No other plugin does.

| Plugin              | Who gets what                                                                                                                                          |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ClearURLs           | GitHub is asked for the list of tracking parameters                                                                                                    |
| Dearrow             | `sponsor.ajay.app` gets the ids of YouTube videos in messages you see, and `dearrow-thumb.ajay.app` gets them when it replaces a picture               |
| GifProviderSwitcher | Tenor or Giphy is asked for popular GIFs when you open the GIF picker, and gets what you search for. Tenor also gets which GIF you choose              |
| MusicRichPresence   | Last.fm or ListenBrainz gets the user name in the settings. ListenBrainz tracks without a cover are looked up on MusicBrainz and the Cover Art Archive |
| OpenInApp           | The site of a short link is asked where the link leads, when you use `.open`                                                                           |
| ReviewDB            | `manti.vendicated.dev` gets the id of the user or server you ask about                                                                                 |
| ShikiCodeblocks     | jsDelivr is asked for a theme and for the colors of the languages in the message, when you use `.code`. A theme of your own comes from its link        |
| SpotifyControls     | Spotify gets your commands, and gives the cover                                                                                                        |
| Translate           | Google, DeepL or Kagi gets the text you translate. With autoTranslate, that is every message you send                                                  |

ReplaceGoogleSearch and ReverseImageSearch only give you links. A search engine gets something when you open one.

### What is not proven yet

Nobody was signed in, so check these first if you try Phoenix, and tell us what you see:

- **VolumeBooster**: Phoenix may cut the volume to Discord's own limit.
- **NoPendingCount**: it relies on how Phoenix treats requests that are marked as spam.
- **DontRoundMyTimestamps**: that Phoenix rounds up like Discord Classic is likely, but not seen.
- **BetterSearch**: the form of Phoenix's search requests is partly assumed.
- **GifPaste and StickerPaste**: that Phoenix sends what you pick as a message with nothing else in it is assumed.
- **AlwaysTrust**: that Phoenix opens an address that is shown without asking, like Discord Classic does.
- **AlwaysExpandRoles, BetterGifPicker, BetterUploadButton, MessageClickActions and StreamerModeOnStream**: they press buttons and keys for you. Pressing worked on Phoenix's sign-in screen, but the names of the buttons in its main window come from its program and were not seen there. `.debug window` copies a report that tells whether they are right. A button that is not where it should be, or that something covers, is not pressed.
- **NoMaskedUrlPaste and VoiceChatDoubleClick**: they work on what Phoenix tells screen readers about the message box and the voice channels, which was not seen there.
- **CharacterCounter**: it found and read the text fields of the sign-in screen. The message box was not seen.
- **ImageZoom and NoF1**: the key was taken from another program in a test, not from Phoenix.

### What cannot be done

| Why                                                                                                                       | Plugins                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| They change Discord's window, its sounds, or what clicks and keys in it do. The engine has no way into that               | AlwaysAnimate, ArabicUI, BetterFolders, BetterSettings, BetterYouTubeEmbeds, ClientTheme, ColorSighted, CopyUserMention, CustomUserColors, FavoriteEmojiFirst, FixSpotifyEmbeds, FullSearchContext, MentionAvatars, NotificationVolume, PasscodeLock, PlainFolderIcon, RoleColorEverywhere, SecretRingToneEnabler, ShowAllMessageButtons, ShowBadgesInChat, SmoothType, UnlockedAvatarZoom, WhosWatching |
| They repair or extend Vencord, or Discord's JavaScript and styles. Phoenix has neither                                    | BlockPhoenix, ConcatenatedComponentExtractor, ConsoleJanitor, ConsoleShortcuts, CrashHandler, F8Break, FixDiscordCss, NoDevtoolsWarning, NoMiddleClickPaste, ReactErrorDecoder, Settings, ThemeAttributes                                                                                         |
| Phoenix has a setting for it: **Enable Unread Message Badge**                                                             | NoSystemBadge                                                                                                                                                                                                                                                                                     |
| Phoenix does it by itself, as its program says: it opens the channel you were in                                          | KeepCurrentChannel                                                                                                                                                                                                                                                                                |
| Left out on purpose. They give something that Discord charges for, or get around its limits, permissions or safety checks | Decor, Experiments, FakeNitro, FakeProfileThemes, iLoveSpam, NoOnboardingDelay, NoUnblockToJump, PermissionFreeWill, ShowHiddenChannels, ShowHiddenThings, SpotifyCrack, USRBG                                                                                                                    |

The rest are for browsers, Vesktop or people who develop Vencord.

## How it works

```mermaid
flowchart LR
    P[Discord Phoenix] <-->|REST and gateway| E[N3kCord engine<br>on your computer]
    E <--> D[Discord]
    E --- G[Plugins]
```

Vencord's plugins change Discord's JavaScript. Phoenix has none, but it says the same things to Discord's servers, so these plugins work on that conversation.

1. A small launcher starts Phoenix with a hook in it. The hook answers two questions that Phoenix asks **Windows**: which proxy to use, and whether to trust one certificate.
2. Phoenix then connects through the engine. The engine reads REST calls and gateway messages, in JSON or ETF, compressed or not, and gives them to the plugins.
3. A plugin can also answer a command that you typed, or show something in the overlay. The launcher tells the app where Phoenix's window is.

Discord's files are not changed. In the memory of the running Phoenix, the hook replaces its links to two functions of Windows. It does not depend on addresses inside Discord that move with every update. If an update stops asking Windows those two questions, Phoenix is not started and N3kCord says so.

The code is in [`phoenix/`](../phoenix). What this means for your account is in [Security](SECURITY.md#discord-phoenix).

## Write a plugin

A Phoenix plugin is a TypeScript file in the shape of a Vencord plugin:

```ts
import { definePhoenixPlugin } from "@n3kcord/phoenix";

export default definePhoenixPlugin({
    name: "ShoutLess",
    description: "Turns messages in capitals into lower case before you send them",
    authors: ["you"],
    requests: /^POST \/channels\/\d+\/messages$/,

    onRequest({ body }) {
        if (body.content && body.content === body.content.toUpperCase())
            body.content = body.content.toLowerCase();
    },
});
```

A plugin can also have `commands`, which answer only you, and draw with `context.overlay`. With `needsCache`, `context.cache` has the servers, channels, people and voice states that Discord told the client about. `context.store` keeps things across restarts. Your plugins run after all others except MessageLogger.

It can have several files, which N3kCord puts into one when you add it. A plugin that also exists for Vencord keeps its version for Phoenix in `phoenix/index.ts` in the same folder, and can use its `native.ts` there. [VoiceTimeMachine](https://github.com/n3k4a-Edu/VoiceTimeMachine) is an example.

Put the file in a folder and choose that folder with **Install custom plugins** on the Home page. Then turn the plugin on in the **Phoenix** page and open Phoenix from N3kCord again. [`types.ts`](../phoenix/engine/types.ts) describes everything a plugin can do.

The engine does not hand sign-in requests, or the gateway messages that hold your token, to plugins. That prevents mistakes, not attacks: a plugin you add runs inside N3kCord with full access to your computer, even while it is switched off. Only add ones you trust.
