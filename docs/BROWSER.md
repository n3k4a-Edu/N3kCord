# Discord in the browser

N3kCord can also run on [discord.com](https://discord.com/app) in **Chrome, Edge, Brave and Opera**, as an extension. It is Vencord's own extension with N3kCord's page and, if you choose Vencord Arabic, its nine plugins. If you only want official Vencord there, use [its own extension](https://vencord.dev/download/), which updates by itself.

Client mods are against Discord's Terms of Service in the browser too. [Read about the risk](SECURITY.md) first.

## On Windows, with the app

1. Download `N3kCordManager-Setup` from the [latest release](https://github.com/n3k4a-Edu/N3kCord/releases/latest) and open it. Windows may warn you, because it is not code-signed. You do not need the Discord app.
2. In N3kCord, select **Discord in the browser** on the Home page.
3. Under **What do you want there?**, choose **Vencord** or **Vencord Arabic**. The choice also counts for the Discord app, which must be closed for this.
4. Choose **Prepare the extension**. The app builds it on your computer, with your own plugins inside.
5. Open `chrome://extensions` (`edge://extensions` in Edge, `opera://extensions` in Opera) and turn on **Developer mode**.
6. Choose **Copy the folder** in N3kCord, then **Load unpacked** in the browser. Paste into the **Folder** field and choose **Select Folder**.
7. Turn off any other Vencord extension, because two at once do not work, and open [discord.com/app](https://discord.com/app).

## On macOS and Linux

The app is only for Windows, but the browser does not need it.

1. Download `N3kCord-Browser-<version>.zip` from the [latest release](https://github.com/n3k4a-Edu/N3kCord/releases/latest) and unpack it into a folder that you keep.
2. Open the extensions page and turn on **Developer mode**, as in step 5 above.
3. Choose **Load unpacked** and select that folder.
4. Turn off any other Vencord extension, and open [discord.com/app](https://discord.com/app).

This file has the plugins from Vencord Arabic. It was not tried on macOS or Linux yet.

## Discord in Arabic

With the plugins from Vencord Arabic, ArabicUI is on by itself if your browser is in Arabic. If not, turn it on in Discord under User Settings > Plugins, and reload the page.

## Updates

**With the app:** updating Vencord, the Arabic text, your own plugins or N3kCord also updates the folder. Then press the reload arrow on the extension, or restart the browser. Your settings stay. Vencord still comes straight from its official repository.

**With the ZIP file:** nothing updates by itself. Download the new one, replace the files in the same folder, and press the reload arrow.

**Going back:** choosing an older version in the app only changes the Discord app. For an older extension, use the ZIP file of an [older release](https://github.com/n3k4a-Edu/N3kCord/releases).

## What is different

- **Settings are separate.** The browser keeps its own plugins, themes and settings. The Plugins page of the app is for the Discord app only. In the browser, choose plugins in Discord's own settings.
- **Fewer plugins.** Ones that need the Discord app are missing, and a few that only make sense in a browser are added. Your own plugins that have a `native.ts`, such as VoiceTimeMachine, need the Discord app too.
- **No Discord Phoenix.** It is a Windows program, so no extension can reach it.

## Firefox

Not supported yet. Firefox only keeps extensions that Mozilla has signed, and this one is not. Use [official Vencord](https://vencord.dev/download/) there.

## Why is it not in the Chrome Web Store?

It would need a review for every update, so Vencord's updates would no longer come straight from its repository. Chrome may remind you that developer mode extensions are on.

## Forgot the passcode of PasscodeLock?

The app cannot turn it off in a browser. Turn the extension off to get back into Discord. To start over, delete the browser's site data for discord.com, which also signs you out and deletes Vencord's settings there, and turn the extension on again.

## Remove it

Remove the extension in your browser first. Then choose **Remove** in N3kCord, or delete the folder you unpacked.
