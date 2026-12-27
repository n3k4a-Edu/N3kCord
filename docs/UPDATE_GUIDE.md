# Updates

N3kCord has separate update tracks, all on the **Updates** page. Nothing updates by itself: choose **Check now** to look for updates.

![The Updates page](images/manager-updates.png)

|             | Comes from                                                                      | What happens                                                                                                                      |
| ----------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **Vencord** | The [official Vencord repository](https://github.com/Vencord/Vencord), directly | The app shows what the Vencord team changed, downloads that source, and builds it on your computer together with your own plugins |
| **Vencord Arabic**, if you installed it | [Its repository](https://github.com/viciouscal/Vencord) | New Arabic text is downloaded, checked against its Git checksum, and built in. For new plugin code the app only says that there is some. [Why](VENCORD_ARABIC.md#updates) |
| **N3kCord** | [This repository's releases](https://github.com/n3k4a-Edu/N3kCord/releases)     | The app downloads the new setup, checks it against the SHA-256 on GitHub, and opens it                                            |

So you normally do not wait for N3kCord to get a Vencord fix. The exception is when Vencord starts to use a new package. Then the build fails, your current one stays, and you need a new N3kCord first.

If you prepared [the extension for browsers](BROWSER.md#updates), each of these also updates its folder. Reload the extension afterwards.

## Go back

Every version stays on your computer. If an update causes trouble, choose **Use this version** next to an older one and restart Discord. Adding or removing your own plugins replaces the build of the current version, so if a new plugin causes trouble, remove it.

Going back changes the Discord app, not [the extension for browsers](BROWSER.md#updates).

If a Vencord download or build fails, nothing changes. If your own plugins do not build after an N3kCord update, the new version runs without them, and the **Logs** page says why.

## For maintainers

`node ecosystem/sync-vencord.ts` merges official Vencord into a branch of this repository. A daily workflow runs it, so that new releases start from recent Vencord source. When there is something new, it pushes a branch and opens an issue with a link that opens the pull request. If the merge conflicts or a check fails, nothing is pushed, and an issue says so.

`node ecosystem/check-arabic.ts` says what changed in Vencord Arabic since it was last read, and a daily workflow opens an issue about it. Read the changes, bring over what is safe, then run it with `--seen` and the commit that you read.

The scripts need the official repository as a remote named `upstream`.

To publish, start the **Release** workflow. The merge already sets `revision` in `ecosystem/product.json`. Raise it yourself only for a release without new Vencord changes. It creates a draft release to check and publish.
