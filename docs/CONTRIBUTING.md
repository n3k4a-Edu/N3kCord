# Contributing to this fork

Improvements that belong in Vencord itself, such as a plugin fix, should go to the [official project](https://github.com/Vencord/Vencord) under its own [rules](../CONTRIBUTING.md). They then arrive here with the next update.

Contributions to what this fork adds are welcome here.

## Where things go

- A new plugin: `src/forkplugins`
- The app, tests and update scripts: `ecosystem`
- Documentation: `docs`

Leave official files unchanged where possible, so that Vencord's updates keep merging.

## The most useful contribution

165 plugins still need a functional test. [Add one](TESTING_GUIDE.md#adding-a-functional-test) with a dedicated test account and a private server. Never test on other people's servers.

## Before you open a pull request

```powershell
pnpm install --frozen-lockfile
pnpm --dir ecosystem/desktop install --frozen-lockfile --ignore-scripts
pnpm test:ts
pnpm lint
pnpm exec tsc -p ecosystem
node --test ecosystem/*.test.ts
node ecosystem/catalog.ts --check
node ecosystem/report.ts --check
```

Results in `testing` must come from real runs. Do not edit them by hand.
