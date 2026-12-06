# Changelog

Every release of Redline, from its commits.

## Unreleased

### Features

- **loading:** ask Redmine for what's on screen instead of syncing every issue (#84)
- rebuild redline as a terminal app on the tui library

### Docs

- **site:** add the redline website

## 0.1.2 (2026-11-09)

### Features

- **sync:** load progressively and pace requests to rate-limited servers (#82)

## 0.1.1 (2026-11-09)

### Features

- username and custom headers for servers behind a proxy (#77)
- **list:** jump with Home, End, Page Up and Page Down (#80)

### Fixes

- **sync:** notice when Redmine stops accepting the API key (#73)
- **palette:** rank issue results so the closest match comes first (#74)
- **issue:** show a new comment or change in the activity right away (#76)
- **sync:** read teams and cycles again when you press Sync now (#78)
- **relations:** start the issue search empty and focused (#79)

### Performance

- work out each project's team once per project list (#71)
- **sync:** read the first sync's pages in parallel and show issues as they land (#72)
- **list:** look up picked issues in a Set (#75)

## 0.1.0 (2026-11-09)

### Features

- **shell:** scaffold the Tauri 2 app with a React UI (#22)
- **sync:** add a Redmine client, local cache and pull sync (#24)
- **ui:** sign in, browse and edit Redmine issues in a Linear-style app (#27)
- **ui:** native window materials, Display menu and accessibility pass (#29)
- **ui:** board (Kanban) view with a list/board switcher (#51)
- related issues: sub-issues, relations and mentions (#52)
- timeline view with draggable dates and dependency arrows (#53)
- calendar view with drag to reschedule (#54)
- subscribers and open in Redmine (#55)
- attachments with previews, upload and save (#56)
- time tracking (#57)
- cycles editing and roadmap (#58)
- edit every standard issue field, with categories (#59)
- edit custom fields (#60)
- edit and delete comments, duplicate and delete issues (#61)
- select several issues and change them at once (#62)
- saved views and Redmine search (#63)
- team overview and person cards (#64)
- create, edit, close and delete teams (#65)
- team wikis: read, write, history and delete pages (#66)
- team news and files (#67)
- team activity, documents, forums and Open in Redmine everywhere (#69)

### Docs

- record the architecture and front-end decisions (#23)
- support Redmine 6.1 and later, and test against 6.1 and 7 in CI (#30)
- map every Redmine area to its place in Redline (#50)

