<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
  <img src="assets/logo-light.svg" alt="Redline" width="112" height="112">
</picture>

# Redline

Your issue trackers, in the terminal, at the speed of Vim.

[![CI](https://img.shields.io/github/actions/workflow/status/odonckers/redline/ci.yml?branch=main&style=flat-square&label=ci)](https://github.com/odonckers/redline/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/odonckers/redline?style=flat-square)](https://github.com/odonckers/redline/releases)
[![npm](https://img.shields.io/npm/v/redline-tui?style=flat-square)](https://www.npmjs.com/package/redline-tui)
[![License](https://img.shields.io/github/license/odonckers/redline?style=flat-square)](LICENSE)

[Website](https://odonckers.github.io/redline/) · [Install](#install) · [Docs](https://odonckers.github.io/redline/getting-started/) · [Contributing](CONTRIBUTING.md)

<img src="assets/demo.gif" alt="Redline in a terminal: moving down a list of Redmine issues with j, opening one to read it, running a query for bugs, filtering the list, and opening the keys help" width="800">

</div>

## Why Redline exists

Issue trackers live in browser tabs that are slow to open, slow to search and
built for the mouse. If your day already happens in a terminal, every trip to
the tracker breaks your flow. Worse, the quick tools people script around
trackers tend to hammer the API until the server rate-limits everyone.
Redline puts your work in the terminal, behind keys you already know, and it
asks the tracker for as little as it can.

**Goals**

- Fast to open and fast to move around, with Vim keys and arrow keys alike.
- Quiet on the network: it never syncs a whole tracker, and it paces every
  request.
- One way to ask for work, whichever tracker holds it.
- Config in plain files where you expect them, and secrets only in your
  environment.

**Not for you if**

- You want to administer a tracker: projects, roles, workflows. Use its web
  app for that.
- You need boards, Gantt charts or time reports. Redline is for finding,
  reading and moving work along.
- Your tracker isn't Redmine yet. Others are planned; see
  [docs/providers.md](docs/providers.md).

## Features

- **Several trackers at once.** A work Redmine and a personal one side by
  side, and one "My work" list across them.
- **One query language.** `assignee:me status:open kind:bug updated:>-7d`
  runs on the server wherever the tracker allows it. Anything it can't run is
  applied to the loaded pages and marked `≈`.
- **Vim keys, without the modes to remember.** `j` `k` `gg` `G` `Ctrl+d`,
  counts like `5j`, `/` to filter, `:` for commands. You only type in text
  fields, and the status line always shows `NORMAL` or `INSERT`.
- **Quiet on the network.** A shared cache and pacer per tracker, `429`
  backoff that honours `Retry-After`, and the request budget in the status
  line when the server reports one.
- **Read and act.** Read descriptions and activity, comment, change status,
  assign to yourself, open in the browser or copy the link.
- **Fast native binary.** Built with [scriptc](https://scriptc.dev): it
  starts in milliseconds and needs no runtime.

## Status

Beta. CI tests every change against Redmine 6.1 and 7. Expect the config and
keys to change before 1.0; the changelog will say when they do.

## Install

With Homebrew, on macOS or Linux:

```sh
brew tap odonckers/redline https://github.com/odonckers/redline
brew install redline
```

With npm (needs Node.js 24 or later):

```sh
npm install -g redline-tui
```

Or download a binary for macOS or Linux from the
[releases](https://github.com/odonckers/redline/releases), unpack it and put
`redline` on your `PATH`.

## Quick start

```sh
echo 'export REDLINE_WORK_TOKEN=<your Redmine API key>' >> ~/.zshrc && source ~/.zshrc
redline config init      # then set url in ~/.config/redline/config.toml
redline
```

Your API key is under **My account > API access key** in Redmine. To try it
without a config file, set `REDLINE_URL` and `REDLINE_TOKEN` and run
`redline`.

Press `?` in Redline for every key.

## Configuration

Redline reads `$XDG_CONFIG_HOME/redline/config.toml`
(`~/.config/redline/config.toml` by default, on macOS too):

```toml
[providers.work]
kind = "redmine"
url = "https://redmine.example.com"   # its token comes from REDLINE_WORK_TOKEN

[providers.home]
url = "${HOME_REDMINE_URL}"           # any string can read an env variable
token_env = "HOME_REDMINE_KEY"

[[views]]
name = "Bugs this week"
query = "kind:bug updated:>-7d status:open"
```

`redline config check` signs in to each provider and tells you what's wrong.
The [configuration reference](https://odonckers.github.io/redline/configuration/)
covers headers for gateways, request limits, and mapping your trackers and
statuses.

## Docs

The [website](https://odonckers.github.io/redline/) has the getting started
guide, the query language, every key and how Redline paces requests.
[docs/design.md](docs/design.md) explains how it's built, and
[docs/releasing.md](docs/releasing.md) how a release ships.

## Contributing

Bug reports, docs fixes and pull requests are welcome. Open an issue before
building a feature, so we can agree on it first. [CONTRIBUTING.md](CONTRIBUTING.md)
covers setup, the test Redmine in Docker and how to send a change.

## Credits

Built on Vercel Labs' [tui](https://tui-sdk.dev) and
[scriptc](https://scriptc.dev). Inspired by [lazygit](https://github.com/jesseduffield/lazygit),
[helix](https://github.com/helix-editor/helix) and
[Linear](https://linear.app)'s keyboard-first design.

## License

[Apache-2.0](LICENSE)
