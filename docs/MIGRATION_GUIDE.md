# Migration guide

## From official Vencord to this fork

Install this fork over it. Both use the same settings, so your plugins, themes and QuickCSS stay. To go back, run the official installer.

Plugins you built yourself in `src/userplugins` are part of your own build. Copy that folder into this source and build again, or they will not be there.

## From Discord Classic to Phoenix

Vencord cannot run on Phoenix, and its plugins cannot be converted automatically. [PhoeCord](https://github.com/Nanda070/phoecord) is a separate project with its own versions of many of them.

![Which of your plugins exist on Phoenix](images/manager-phoenix.png)

1. In Vencord Manager, open **Phoenix**. The list shows what each of your plugins becomes.
2. On **Home**, choose **Get PhoeCord**. The app downloads its installer from GitHub, checks it against the published checksum and opens it. Its setup may ask you to trust a certificate, which PhoeCord explains on its site.
3. Back on **Phoenix**, choose **Copy my plugins to PhoeCord**.
4. On **Home**, choose **Open Phoenix**.

Your Vencord settings are not changed.

> Steps 2 to 4 use PhoeCord's own installer and commands. This fork has not tested them from start to finish yet.

| In the list | Meaning |
|---|---|
| Ported | PhoeCord has its own version |
| Partial | Some of it works |
| Native | Phoenix or PhoeCord already does this |
| Unsupported | There is no version for Phoenix |
| Not Applicable | Only makes sense in Vencord |
| Not an official plugin | One of your own. It has to be rewritten for PhoeCord |
