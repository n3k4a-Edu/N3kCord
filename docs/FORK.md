# What this fork adds

This is Vencord: the same name, code, architecture, plugin system, features and Git history. It keeps merging [official Vencord](https://github.com/Vencord/Vencord) updates. It is a fork, not a new project or a replacement.

| | Discord Classic | Discord Phoenix |
|---|---|---|
| Based on | Official Vencord source | [PhoeCord](https://github.com/Nanda070/phoecord), because Phoenix is a native client that Vencord cannot run on |
| Plugins | All 174 official plugins, plus any in `src/forkplugins` | PhoeCord's own ports of many Vencord plugins |
| Updates | Official changes, merged through review | PhoeCord's releases, on their own schedule |
| Installing | Vencord's own installer, pointed at this fork | The optional Vencord Manager gets PhoeCord and copies your plugins |

On top of the official code there are:

- A test record for every official plugin, from a real Discord client. All 166 that apply to Discord Classic load and patch it cleanly. Only one plugin's feature has been verified so far. See the [summary](PLUGIN_TEST_SUMMARY.md), [matrix](PLUGIN_TEST_MATRIX.md) and [testing guide](TESTING_GUIDE.md).
- Vencord Manager, an optional Windows app for plugins, backups, versions and Phoenix.
- Scripts and workflows that follow official Vencord and PhoeCord separately.

No release has been published yet. Client mods break Discord's Terms of Service, and Discord may act against accounts that use them.

## More

[Installation](INSTALLATION.md) · [User guide](USER_GUIDE.md) · [Architecture](ARCHITECTURE.md) · [Updating](UPDATE_GUIDE.md) · [Phoenix](PHOENIX_SUPPORT.md) · [Security and privacy](SECURITY.md) · [Credits](UPSTREAM_CREDITS.md) · [Changelog](CHANGELOG.md)
