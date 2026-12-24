# Updates

N3kCord has two separate update tracks. Both are on the **Updates** page.

![The Updates page](images/manager-updates.png)

| | Comes from | What happens |
|---|---|---|
| **Vencord** | The [official Vencord repository](https://github.com/Vencord/Vencord), directly | The app shows what the Vencord team changed, downloads that source, and builds it on your computer together with your own plugins |
| **N3kCord** | [This repository's releases](https://github.com/n3k4a-Edu/N3kCord/releases) | The app downloads the new setup, checks it against the SHA-256 on GitHub, and opens it |

So you never wait for N3kCord to get a Vencord fix.

## Go back

Every build stays on your computer. If an update causes trouble, choose **Use this version** next to an older one and restart Discord.

If a download or build fails, nothing changes.

## For maintainers

`node ecosystem/sync-vencord.ts` merges official Vencord into a branch of this repository. A daily workflow runs it and opens a pull request, so that new releases start from recent Vencord source. If the merge conflicts, nothing is kept and the conflicting files are listed.

To publish, raise `revision` in `ecosystem/product.json` and start the **Release** workflow. It creates a draft release to check and publish.
