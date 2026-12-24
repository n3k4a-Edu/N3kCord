# Privacy

This fork has no server, account, analytics or telemetry. Vencord's own blocking of Discord analytics is unchanged.

## What stays on your computer

| What | Where |
|---|---|
| Vencord settings and themes | `%APPDATA%\Vencord` |
| Vencord Manager's builds, backups and log | `%LOCALAPPDATA%\VencordManager` |

The log lists actions and errors. It does not contain messages, tokens or passwords.

## What connects to the internet

| When | Where |
|---|---|
| The installer looks for and downloads builds | GitHub |
| You choose **Check now** or **Get PhoeCord** | GitHub |
| You use Vencord's optional cloud sync | Vencord's server |
| A plugin needs an outside service | Depends on the plugin. Read its description |

GitHub sees your IP address and the name of the app, as with any download.

## Test results

Published results contain only plugin names, versions and checks from a signed-out test client. Screenshots made during tests stay on the computer that ran them, because they can show account data. The pictures in this documentation come from a separate copy of Discord with no account.
