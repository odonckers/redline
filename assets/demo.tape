# Records assets/demo.gif with VHS (https://github.com/charmbracelet/vhs).
# Run it against the dev Redmine so the demo shows seeded, public data:
#
#   docker compose -f dev/redmine/compose.yaml up -d && dev/redmine/seed.sh
#   npm run build:native
#   PATH="$PWD/bin:$PATH" REDLINE_URL=http://localhost:3000 REDLINE_TOKEN=<seed key> \
#     XDG_CACHE_HOME="$(mktemp -d)" vhs assets/demo.tape

Output assets/demo.gif

Set Shell "bash"
Set FontFamily "JetBrains Mono"
Set FontSize 15
Set Width 1360
Set Height 720
Set Padding 18
Set TypingSpeed 90ms
Set Theme { "name": "Redline", "background": "#1a1312", "foreground": "#f4efee", "cursor": "#e5484d", "selection": "#4a2c2a", "black": "#1a1312", "red": "#e5484d", "green": "#46a758", "yellow": "#e2a336", "blue": "#5b8def", "magenta": "#c278e0", "cyan": "#4cb8c4", "white": "#d8cfcd", "brightBlack": "#8a7d7a", "brightRed": "#ff6b6f", "brightGreen": "#5cc06f", "brightYellow": "#f0b84f", "brightBlue": "#7aa4ff", "brightMagenta": "#d596ef", "brightCyan": "#6fd0db", "brightWhite": "#ffffff" }

Hide
Type "export PS1='$ ' && clear"
Enter
Show

Type "redline"
Sleep 400ms
Enter
Sleep 2.5s

# Move down the list and open an item.
Type "jj"
Sleep 600ms
Enter
Sleep 2s
Screenshot assets/screenshots/item-dark.png
Type "jjjjjj"
Sleep 1s
Escape
Sleep 600ms

# Ask the tracker with the query bar.
Type "s"
Sleep 400ms
Ctrl+U
Type "kind:bug status:any sort:-updated"
Sleep 500ms
Enter
Sleep 2s
Screenshot assets/screenshots/query-dark.png

# Filter what's loaded, with no requests.
Type "/"
Type "card"
Sleep 1.2s
Enter
Sleep 800ms
Escape
Sleep 500ms

# Pick a project from the sidebar.
Type "h"
Sleep 400ms
Type "G"
Sleep 600ms
Enter
Sleep 2s

# The keys, then quit.
Type "?"
Sleep 2.5s
Screenshot assets/screenshots/keys-dark.png
Escape
Sleep 500ms
Type "q"
Sleep 500ms
