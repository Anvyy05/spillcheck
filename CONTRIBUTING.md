# Contributing

Thanks for helping. Fixes can go straight to a pull request. For a new feature, please open an issue first.

**Never include real personal data** in an issue, test or pull request. Invent it.

```bash
npm install
npm test
npm run lint
```

## Where things are

| File | Purpose |
| --- | --- |
| `src/detect.js` | Rules that recognise personal data |
| `src/files.js` | Decides which files to open and how |
| `src/readers/` | One reader per file format |
| `src/git.js` | Reads files from Git history |
| `src/index.js` | Runs a scan and builds the report |
| `src/cli.js` | Command line options and output |
| `web/` | The website. It runs the same rules and readers in the browser |

To try the website, run `npm run build:web` and serve the `web/dist` folder, for example with `npx serve web/dist`.

## Adding a rule

Add it to `RULES` in `src/detect.js`, with one test that it should match and one it should not. False alarms make people ignore the tool, so prefer missing an unclear case to flagging a common harmless one.

## Adding a file format

A reader takes a file's bytes and returns tables: `{ name, columns, rows, total }`. Please don't add a dependency without discussing it first. Having none is a feature.
