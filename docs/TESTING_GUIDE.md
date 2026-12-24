# Testing guide

You need Windows with Discord Classic, Git, Node 22.18 or newer, pnpm, and a current Rust with the MSVC toolchain.

```powershell
git remote add upstream https://github.com/Vencord/Vencord
git fetch --no-tags upstream main
pnpm install --frozen-lockfile
cargo build --release --locked --manifest-path phoenix/Cargo.toml
node ecosystem/stage.ts
node ecosystem/catalog.ts
node ecosystem/campaign.ts --workers 8
node ecosystem/report.ts
```

Use `--only MessageLogger,ViewIcons` for chosen plugins and `--retry-failed` for failures.

You can also start tests from the **Tests** page of N3kCord:

![Testing a plugin from N3kCord](images/testing.gif)

## What a test does

The campaign copies the installed client into `.testenv/` and starts that copy with its own Discord profile and Vencord settings. Your own client can stay open. Each worker then takes one plugin at a time:

1. Turn every other optional plugin off, turn this one on, and reload the client.
2. Check that it is enabled and that the setting was written to disk.
3. Run its functional test, if there is one and its conditions are met, and save a screenshot. Screenshots stay on your machine, because they can show account data.
4. Stop it and start it again.
5. Load Discord's modules until every patch has matched one, or until none are left.
6. On the next plugin's load, check that this one stayed off.

Failures are repeated once. A crash or hang is recorded for that plugin, and the worker continues with a fresh client.

`ConsoleShortcuts` stays on during tests because the harness uses its module loader. Vencord's required plugins and the plugin's own dependencies are also active. Each report lists them.

To confirm that broken patches are still detected, run `node ecosystem/control.ts`. It adds two bad patches to a live client and fails unless both are caught.

`node ecosystem/conflicts.ts` turns on every desktop plugin together and writes what fails only in combination to `testing/conflicts.json`. `node ecosystem/e2e.ts` drives the Windows app against a separate copy of Discord.

## Statuses

| Status         | Meaning                                                                        |
| -------------- | ------------------------------------------------------------------------------ |
| PASS           | The plugin's actual feature was observed working                               |
| PARTIAL        | Part of the feature was observed working                                       |
| FAIL           | A problem was reproduced twice                                                 |
| BLOCKED        | The feature needs something the environment lacks, such as a signed-in account |
| NOT APPLICABLE | The plugin is not built for this client                                        |
| NOT TESTED     | Nobody has exercised the feature                                               |

Loading without errors is recorded as a separate **load check** and never counts as PASS. The report generator refuses a PASS that has no observed feature.

While signed out, Vencord does not start most plugins, so the harness starts them itself and records `startedBy: "harness"`.

## Adding a functional test

Add an entry to `ecosystem/functional.ts`. It must drive the real client and return what was expected and what was seen.

## Rules for test accounts

Use a dedicated account and a private server you own. Run `node ecosystem/sign-in.ts`, sign in by hand in the window it opens, then test with `--signed-in --only` and at most five plugins. Every test reloads Discord, so the account connects again each time, with 30 seconds between. Without `--signed-in` a signed-in copy is not used. Never put a password or token in a file, a command or a report.
