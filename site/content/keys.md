---
title: Keys
order: 4
description: Every key binding and command in Redline. Vim keys and arrow keys both work everywhere.
---

# Keys

Keys work the same in every pane. Vim keys and arrow keys both work everywhere. Press `?` in Redline to see them all.

## Move

| Key | Does |
| --- | --- |
| `j` `k` / `↓` `↑` | Move down and up. A count repeats: `5j` |
| `h` `l` / `←` `→` | Move between the sidebar, the list and the item |
| `Tab` `Shift+Tab` | Same as `l` and `h` |
| `gg` `G` / `Home` `End` | First and last |
| `Ctrl+d` `Ctrl+u` / `PgDn` `PgUp` | Half a page down and up |
| `Enter` | Open the item or view under the cursor |
| `Esc` | Close what's open, or go back a pane |

## Find

| Key | Does |
| --- | --- |
| `/` | Filter the loaded list as you type. No requests |
| `n` `N` | Next and previous filter match |
| `s` | Query the tracker in the query bar |
| `:` | Open the command line |
| `r` | Reload what's on screen from the tracker |

## Act on an item

| Key | Does |
| --- | --- |
| `c` | Comment on the item |
| `t` | Change the item's status |
| `a` | Assign the item to you |
| `o` | Open the item in the browser |
| `y` | Copy the item's link |

## Other

| Key | Does |
| --- | --- |
| `?` | Help |
| `q` | Quit |

## Commands

Press `:` to open the command line, type a command, and press `Enter`.

| Command | Does |
| --- | --- |
| `:q` | Quit |
| `:view <name>` | Open a saved view |
| `:provider <name>` | Switch to a provider |
| `:open <id>` | Open an item by its id |
| `:reload` | Reload what's on screen |
| `:cache clear` | Empty the cache |
| `:help` | Help |

## Typing

You type in four places: the filter, the query bar, the command line, and the comment box. Each one shows `INSERT` in the status line while it has the keys. `Esc` leaves it. Everywhere else, every key is a command.
