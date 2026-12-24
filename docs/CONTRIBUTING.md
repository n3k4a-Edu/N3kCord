# Contributing to N3kCord

Improvements that belong in Vencord itself, such as a plugin fix, should go to the [official project](https://github.com/Vencord/Vencord) under its own [rules](../CONTRIBUTING.md). They then arrive here with the next update.

Contributions to what this fork adds are welcome here.

## Where things go

- A Vencord plugin that comes with N3kCord: `src/forkplugins`
- The Phoenix engine and its plugins: `phoenix`
- The app, tests and update scripts: `ecosystem`
- Documentation: `docs`

Leave official files unchanged where possible, so that Vencord's updates keep merging.

## The most useful contribution

More plugins for [Discord Phoenix](PHOENIX.md#write-a-plugin). After that, 166 of Vencord's plugins still need a [functional test](TESTING_GUIDE.md#adding-a-functional-test), with a dedicated account and a private server. Never test on other people's servers.

## Before you open a pull request

```powershell
pnpm install --frozen-lockfile
pnpm --dir ecosystem/desktop install --frozen-lockfile --ignore-scripts
pnpm test:ts
pnpm lint
pnpm exec tsc -p ecosystem
node --test ecosystem/*.test.ts phoenix/**/*.test.ts
node ecosystem/catalog.ts --check
node ecosystem/report.ts --check
```

Results in `testing` must come from real runs. Do not edit them by hand.
