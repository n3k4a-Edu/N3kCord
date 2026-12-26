# Troubleshooting

| Problem                                                  | What to do                                                                                                                                    |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| "Quit Discord first"                                     | Right-click Discord's icon next to the clock and choose **Quit Discord**. Closing the window is not enough                                    |
| Windows warns about the setup                            | The file is not code-signed. Only continue if you downloaded it from this repository. You can [check it](INSTALLATION.md#check-your-download) |
| Vencord is gone after a Discord update                   | Quit Discord and choose **Install N3kCord** again                                                                                             |
| Discord does not start after an update                   | Open **Updates** in N3kCord and go back to an older build. If that does not help, choose **Uninstall N3kCord**                                |
| "Vencord could not be built"                             | The message names the plugin and the line. Your previous build is still in use. Remove the plugin or fix it                                   |
| A plugin does not work                                   | Restart Discord and look it up in the [test matrix](PLUGIN_TEST_MATRIX.md). Turn off your own plugins to see if one is the cause              |
| Your settings are gone                                   | Restore them on the **Backups** page                                                                                                          |
| Phoenix does not start, or your antivirus removes a file | The antivirus may block the part that loads N3kCord into Phoenix. [Why](SECURITY.md#discord-phoenix). Do not turn your antivirus off for it   |
| Phoenix has no connection                                | N3kCord was ended while Phoenix was open. Quit Phoenix and open it from N3kCord again                                                         |
| Discord's Start Menu shortcut opens a test copy          | A plugin test was cut off. Open N3kCord once and it repairs the shortcut                                                                      |

## Reporting a problem

Open an issue [in this repository](https://github.com/n3k4a-Edu/N3kCord/issues), not with the Vencord team. Include:

- The version lines at the bottom of Discord's settings
- What you did, what you expected and what happened
- The text from **Logs > Prepare a report** in N3kCord. It leaves out names of folders, accounts and your own plugins. Read it before you post it

Never post your Discord token, and check screenshots for private messages.
