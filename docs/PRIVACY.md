# Privacy

N3kCord has no server, account, analytics or telemetry. In Discord Classic, Vencord's own blocking of Discord analytics is unchanged.

## What stays on your computer

| What                                                                                                                                   | Where                                   |
| -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Vencord settings and themes                                                                                                            | `%APPDATA%\Vencord`                     |
| Builds, your own plugins, backups and the log                                                                                          | `%LOCALAPPDATA%\N3kCordManager`         |
| Settings and data of Phoenix plugins, such as API keys, names you gave people, pinned chats, and the names of your friends and servers | `%LOCALAPPDATA%\N3kCordManager\phoenix` |

In a browser, Vencord's settings and themes are in the browser's own storage for discord.com.

The log lists actions and errors. It does not contain messages, tokens or passwords.

## What connects to the internet

| When                                            | Where                                                                                                    |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| You choose **Check now** or an update button    | GitHub                                                                                                   |
| You use Vencord's optional cloud sync           | Vencord's server                                                                                         |
| Discord runs with Vencord                       | `badges.vencord.dev`, for the list of donor badges                                                       |
| Some plugins for Discord Phoenix are on         | Eight of them use an outside service. [Which, and what it gets](PHOENIX.md#what-they-send-to-others)     |
| You choose a font in ArabicUI | Google Fonts |
| Another plugin needs an outside service         | Depends on the plugin. Read its description                                                              |

GitHub sees your IP address, as with any download.

## Discord Phoenix

When you open Phoenix from N3kCord, its connection to Discord passes through the N3kCord app on your computer. It goes from there straight to where Phoenix sent it. See [Security](SECURITY.md#discord-phoenix).

Discord's own analytics are not blocked there until you turn on the NoTrack plugin.

## Test results

Published results contain only plugin names, versions and checks from a signed-out copy of Discord. The pictures in these guides come from such copies too.
