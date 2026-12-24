# How the fork is updated

**If you use Vencord:** once releases are published, updates appear in Discord under Vencord Settings > Updater, as in official Vencord. Vencord Manager shows them under **Updates**, where you can also go back to an older build.

![The Updates page](images/manager-updates.png)

The rest of this page is for maintainers.

The two tracks are updated separately. Neither waits for the other.

## Classic: official Vencord

```powershell
node ecosystem/sync-vencord.ts
```

This fetches Vencord, creates an `update/vencord-...` branch, merges the official changes with their history, raises the fork's revision, runs Vencord's checks and rebuilds. Your current branch is not touched. If both sides changed the same lines, it undoes the merge and lists the files.

Before merging the branch, run `node ecosystem/campaign.ts --workers 8` on Windows and review new failures. The `Classic track` workflow does the same merge daily and opens a pull request. It cannot run the Discord tests. The job that runs the merged code has no write access; a second job, which runs none of it, opens the pull request. GitHub does not let workflows push changes to workflow files, so if Vencord changed one of those, run the script yourself.

To undo a merged update, use `git revert -m 1 <merge commit>`.

## Phoenix: PhoeCord

```powershell
node ecosystem/sync-phoecord.ts
node ecosystem/catalog.ts
node ecosystem/report.ts
```

This records which plugins the latest PhoeCord release supports. The `Phoenix track` workflow does it daily. PhoeCord itself updates on users' computers through its own updater.

## Release

Start the `Release` workflow. It builds the installer and `vencord-build.json` and creates a draft release. After you publish it, the installer and the in-app updater offer it.
