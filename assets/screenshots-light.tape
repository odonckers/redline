# Still screenshots in a light terminal theme, for places a GIF can't go.
# Run it the same way as demo.tape.

Output "/tmp/redline-light.gif"

Set Shell "bash"
Set FontFamily "JetBrains Mono"
Set FontSize 15
Set Width 1360
Set Height 720
Set Padding 18
Set Theme { "name": "Redline Light", "background": "#fbf8f7", "foreground": "#1a1312", "cursor": "#d93036", "selection": "#f3d6d4", "black": "#1a1312", "red": "#d93036", "green": "#2f8a43", "yellow": "#a8700f", "blue": "#2f62c9", "magenta": "#9a4bbd", "cyan": "#1c8a96", "white": "#6b605e", "brightBlack": "#8a7d7a", "brightRed": "#e5484d", "brightGreen": "#46a758", "brightYellow": "#c88a1e", "brightBlue": "#5b8def", "brightMagenta": "#b46bd6", "brightCyan": "#2aa3b0", "brightWhite": "#fbf8f7" }

Hide
Type "export PS1='$ ' && clear"
Enter
Show

Type "redline"
Enter
Sleep 2.5s
Type "jj"
Enter
Sleep 2s
Screenshot assets/screenshots/item-light.png
Escape
Type "s"
Ctrl+U
Type "kind:bug status:any sort:-updated"
Enter
Sleep 2s
Screenshot assets/screenshots/query-light.png
Type "q"
