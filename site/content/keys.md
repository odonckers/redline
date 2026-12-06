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

Redline has two modes, and the status line always shows which. It reads `NORMAL` when every key is a command. It reads `INSERT` while a text field has the keys.

You type in four places: the filter, the query bar, the command line, and the comment box. `Esc` leaves a text field.

### The comment box

Press `c` on an item to open it.

| Key | Does |
| --- | --- |
| `Ctrl+S` | Send the comment |
| `Enter` | Add a line |
| `Esc` | Close the box and keep your draft. Press `c` to go back to it |

### The status picker

Press `t` on an item to pick a new status.

| Key | Does |
| --- | --- |
| `j` `k` / `↓` `↑` | Move through the statuses |
| `Enter` | Set the status |
| `Esc` | Close without changing it |
