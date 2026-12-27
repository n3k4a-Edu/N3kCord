# FAQ

**Is this official Vencord?**
No. N3kCord is an independent project by [n3k4a-Edu](https://github.com/n3k4a-Edu), built on Vencord. The Vencord team does not run or support it, so please do not ask them for help with it.

**Why use this instead of official Vencord?**
For the Windows app around it: your own plugins without Git, Node, pnpm or a terminal, backups, going back to an older build, and the Phoenix preview. If you need none of that, use [official Vencord](https://vencord.dev).

**Do I get Vencord's updates later than others?**
Normally not, but you have to ask for them. Official Vencord updates itself. Here you open **Updates** and choose **Check now**, and the app downloads the newest version from the official repository itself. [How updates work](UPDATE_GUIDE.md)

**Can I be banned?**
Yes, that can happen. Client mods, N3kCord included, are against Discord's Terms of Service, and nobody can promise that Discord will not limit or close your account. Phoenix with N3kCord may be riskier than Vencord in Discord Classic, because its connection goes through N3kCord. Do not use it with an account you cannot afford to lose.

**Do plugins do things with my account on their own?**
N3kCord's own plugins for Phoenix never send messages, add friends or join servers by themselves. The few that contact Discord on their own are marked in the app, and [the engine limits how often](PHOENIX.md#how-often-plugins-ask-discord). This lowers the risk and does not remove it.

In Discord Classic, Vencord's plugins run as the Vencord team wrote them, and N3kCord does not limit them. Some ask Discord by themselves. The **Plugins** page notes this for a few of them.

**Does the app have to stay open?**
For Discord Classic, no. For Discord Phoenix, yes, because its plugins run in the app. You can close the window. The app then ends when Phoenix does.

**Do all Vencord plugins work on Phoenix?**
No. Phoenix is a different program without JavaScript, so each plugin has to be written again. [What works](PHOENIX.md)

**Are my own plugins uploaded anywhere?**
No. They are built into Vencord on your computer.

**What does BLOCKED mean in the test results?**
The plugin loads and its patches fit, but checking its feature needs a signed-in Discord account. It says nothing about whether the feature works.

**Does it work on macOS, Linux or in a browser?**
In Chrome, Edge, Brave and Opera, yes, on every system: [Discord in the browser](BROWSER.md). Not in Firefox yet. The Discord app on macOS and Linux is not supported, use [official Vencord](https://vencord.dev/download/) there.

**Does it collect anything?**
No. See [Privacy](PRIVACY.md).
