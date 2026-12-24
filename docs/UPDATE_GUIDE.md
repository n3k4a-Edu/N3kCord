# Updates

N3kCord has two separate update tracks. Both are on the **Updates** page. Nothing updates by itself: choose **Check now** to look for updates.

![The Updates page](images/manager-updates.png)

|             | Comes from                                                                      | What happens                                                                                                                      |
| ----------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **Vencord** | The [official Vencord repository](https://github.com/Vencord/Vencord), directly | The app shows what the Vencord team changed, downloads that source, and builds it on your computer together with your own plugins |
| **N3kCord** | [This repository's releases](https://github.com/n3k4a-Edu/N3kCord/releases)     | The app downloads the new setup, checks it against the SHA-256 on GitHub, and opens it                                            |

So you normally do not wait for N3kCord to get a Vencord fix. The exception is when Vencord starts to use a new package. Then the build fails, your current one stays, and you need a new N3kCord first.

## Go back

Every version stays on your computer. If an update causes trouble, choose **Use this version** next to an older one and restart Discord. Adding or removing your own plugins replaces the build of the current version, so if a new plugin causes trouble, remove it.

If a Vencord download or build fails, nothing changes. If your own plugins do not build after an N3kCord update, the new version runs without them, and the **Logs** page says why.

## For maintainers

`node ecosystem/sync-vencord.ts` merges official Vencord into a branch of this repository. A daily workflow runs it and opens a pull request, so that new releases start from recent Vencord source. If the merge conflicts, nothing is kept and the conflicting files are listed.

The scripts need the official repository as a remote named `upstream`.

To publish, start the **Release** workflow. The merge already sets `revision` in `ecosystem/product.json`. Raise it yourself only for a release without new Vencord changes. It creates a draft release to check and publish.
