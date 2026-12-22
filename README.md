# spillcheck

[![Tests](https://github.com/Anvyy05/spillcheck/actions/workflows/ci.yml/badge.svg)](https://github.com/Anvyy05/spillcheck/actions/workflows/ci.yml)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)

**Finds personal data inside the databases, spreadsheets and exports in your Git repository, including files you already deleted.**

Most scanners search text for leaked passwords and API keys. A committed `users.db` or `customers.xlsx` is not text, so many of them skip it or only notice its name. spillcheck opens the file and tells you which tables and columns hold emails, phone numbers, names and more.

```console
$ spillcheck
Personal data still in your Git history

  backup/live.db (commit 3f9c2ab), 1,204 rows
    high   users.email: email addresses (1,198)
    high   users.phone: phone numbers (1,150)
    medium users.last_ip: public IP addresses (1,031)
```

- **Looks inside files:** SQLite, Excel, CSV, TSV, JSON, JSON Lines and SQL dumps.
- **Checks history:** every branch, tag and stash, because deleting a file doesn't remove it from past commits.
- **Stays on your computer:** no uploads, no account, and no dependencies to install.
- **Never prints the data:** you see column names and counts, not values.
- **Tells you what it couldn't check,** such as encrypted or unsupported files.

## Use it

You need Git and [Node.js 22.16 or newer](https://nodejs.org). In your project folder, run:

```bash
npx github:Anvyy05/spillcheck
```

Do this **before** you make a repository public.

| Option | What it does |
| --- | --- |
| `--no-history` | Checks current files only, which is faster |
| `--fail-on high` | Fails only on high findings. Also `medium` (default) or `never` |
| `--json` | Prints the results as JSON |
| `--max-rows 50000` | Checks more rows per table (default 10,000) |
| `--max-file-mb 500` | Checks bigger files (default 100 MB) |

Exit codes: `0` nothing found, `1` personal data found, `2` the check could not run.

### On every push, with GitHub Actions

```yaml
name: spillcheck
on: [push, pull_request]
permissions:
  contents: read
jobs:
  spillcheck:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
        with:
          fetch-depth: 0 # include history
      - uses: Anvyy05/spillcheck@v0.1.0
```

On a public repository this runs after the push, so the data is already out by then. Use the pre-commit hook as well to stop it earlier.

### Before every commit, with pre-commit

```yaml
repos:
  - repo: https://github.com/Anvyy05/spillcheck
    rev: v0.1.0
    hooks:
      - id: spillcheck
```

## What it finds

| Level | Findings |
| --- | --- |
| **High** | Emails, phone numbers, passwords and hashes, access tokens, payment cards, bank accounts (IBAN), government IDs, dates of birth, addresses, health details, `.env` secrets, private keys |
| **Medium** | People's names, public IP addresses, chat or social account IDs and usernames |

Some data is recognised by its pattern, such as emails. Some also needs a matching column name, because `55123456` could be a phone number or a price. Reserved test values, such as `jane@example.com` and `192.168.0.1`, are ignored.

## Test data and false alarms

Add paths to `.spillcheckignore`, using patterns like those in `.gitignore`:

```
test/fixtures/
seed-*.csv
```

## If it finds something

1. If the repository is public, **make it private now**. Assume the data has been copied.
2. Reset any exposed passwords and tokens.
3. Remove the file from history with GitHub's guide to [removing sensitive data](https://docs.github.com/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository).
4. Consider whether you need to tell the people affected. The law may require it.

## What it doesn't do

- It isn't a full secret scanner. Use it alongside [Gitleaks](https://github.com/gitleaks/gitleaks) or GitHub secret scanning.
- It doesn't look for personal data in free-text notes, source code, images or PDFs.
- Column names are matched in English only for now.
- In history, it finds data files by their file extension.
- It can miss things. A clean result is a good sign, not proof.

Help with any of these is welcome.

## Why it exists

I published a Discord bot and accidentally included its live database, with players' usernames and IDs inside. I didn't notice for five months. spillcheck is the check I wish I'd run first.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). New file types, languages and false alarm reports are especially useful.

## Licence

[MIT](LICENSE)
