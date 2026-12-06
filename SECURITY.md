# Security policy

Redline reads API tokens from your environment and shows your trackers'
private data, so security reports matter.

## Supported versions

Only the latest release gets security fixes.

## Reporting a problem

Don't report security problems in public issues, discussions or pull
requests. Report them privately on GitHub:

1. Open the repository's **Security** tab.
2. Choose **Report a vulnerability**.
3. Describe the problem, how to reproduce it, the Redline and tracker
   versions, and what an attacker could do with it.

Don't include real API tokens or anyone else's data.

## What to expect

You'll get a reply within a week. Once a fix ships, the advisory credits you
unless you'd rather it didn't.

## How Redline handles tokens

- Tokens come only from environment variables, never from the config file.
- Redline sends a provider's token and headers only to that provider's
  server, and never follows a redirect to another host.
- The cache in `$XDG_CACHE_HOME/redline` holds tracker replies, not tokens.
  `redline cache clear` deletes it.
