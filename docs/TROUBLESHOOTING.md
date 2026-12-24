# Troubleshooting

| Problem | What to do |
|---|---|
| "Quit Discord first" | Right-click Discord's icon next to the clock and choose **Quit Discord**. Closing the window is not enough |
| Windows warns about the installer | The files are not code-signed. Only continue if you downloaded them from this repository or built them yourself |
| The installer cannot fetch release info | This fork has no published release yet. [Build it yourself](INSTALLATION.md#build-it-yourself) |
| Discord updated and Vencord is gone | Open the installer and choose **Install Vencord** again |
| Discord does not start, or shows an error | Choose **Repair Vencord**. If that does not help, choose **Uninstall Vencord** |
| Discord broke after a Vencord update | In Vencord Manager, open **Updates** and go back to the older build |
| A plugin does not work | Restart Discord, then check its entry in the [test matrix](PLUGIN_TEST_MATRIX.md). Turn off other plugins to see if one of them is the cause |
| Your settings are gone | Restore one from **Backups** |
| Discord's Start Menu shortcut opens a test copy | A plugin test was cut off. Open Vencord Manager once and it repairs the shortcut |
| Vencord does not load on Phoenix | It cannot. See [Phoenix support](PHOENIX_SUPPORT.md) |

## Reporting a problem

Open an issue [in this repository](https://github.com/n3k4a-Edu/Vencord/issues), not with the Vencord team. Include:

- The version lines at the bottom of Discord's settings
- What you did, what you expected and what happened
- `%LOCALAPPDATA%\VencordManager\manager.log`, if you used Vencord Manager

Never post your Discord token, and check screenshots for private messages.
