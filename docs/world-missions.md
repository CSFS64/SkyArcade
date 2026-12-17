# Scenic check-ins and accounts
Run npm start, then open localhost:5180 and localhost:5181. Register or log in at the flight menu; existing idle guest data can be upgraded by registration. Guests can fly but cannot score. Registered display names are fixed to usernames. Passwords use salted scrypt, and login/register are rate limited. Login rotates the game token and ends any prior flight for the same account. Logout is available on the saved-account page and flight preparation/pause menu. It revokes the game session and ground station grants, stops the current flight, and preserves the account and score. No email/password recovery is included. Use HTTPS before public deployment.
## Nearby scenic check-ins

The server selects existing fictional buildings as map landmarks for ordinary waypoints near active flights. One building can host only one live check-in; if there aren't enough suitable buildings, the board shows fewer rather than adding empty-ground points. Your flight still only has to pass through the usual airborne check-in area, not contact the building. Newly placed waypoints use the 2–3, 4–8, 9–13, and over 13–16 km bands; the board tries to offer a mix and serves pilots with fewer nearby choices first. A game-only 16 km radius from this flight's starting point avoids placing markers far beyond the same trip. This allocation doesn't read or change the radio/graphics model. If a distance band is unavailable at a map edge, the scheduler uses another band; it doesn't create distant fillers. An empty server doesn't seed new waypoints.

Shared waypoints replenish independently. Pair the Ground Station with the game, then open **任务** after takeoff. It shows the closest options, straight-line distance, time remaining, and clickable coordinates. Difficulty is not shown. Check in within 60 m horizontally at 20–250 m above the waypoint ground. The server checks its own flight poses. The first registered player to check in gets 100 points; guests can view and fly the route without scoring. Check-ins and scores persist in SQLite, and old scores are retained. When upgrading from free-floating waypoints, unclaimed older points are retired rather than shown alongside building waypoints. Rankings still sort by score and username.

Edit `mission-rules.json` and restart the server after changes. Set `SKY_MISSIONS_CONFIG` to use a separate local file instead of editing the tracked example.

| Setting | Default | Accepted range |
| --- | ---: | ---: |
| `nearbyCount` | 4 | 1–8 |
| `maxActive` | 64 | 1–256 (at least `nearbyCount`) |
| `refreshSeconds` | 12 | 5–120 |
| `lifetimeMinutes` | 24 | 8–90 |
| `orphanSeconds` | 90 | 30–600 |

`nearbyCount` is a display limit and replenishment goal, not a guarantee on a full board. The server retires waypoints that have been outside all active players' reachable areas for `orphanSeconds` while the server is occupied; recent locations are avoided on replenishment. The standalone map continues to show its existing fictional settlement names; neither the labels nor the mission icons change.

## Task wording

Edit `mission-presentation.json`. The in-game notice uses `speaker`, `message`, `avatar`, and `durationMs`; set `message` to an empty string to disable it. A notice is shown only for a fresh publication of waypoints relevant to the current flight, once per batch. Moving past an existing waypoint, polling a list, or refreshing the browser does not itself publish tasks.

The ground-station task panel uses the text under `board`. For example, `title` is the heading, `checkin` describes check-in, and `waypoint`, `remaining`, and `coordinates` format each row. Keep brace placeholders such as `{distance}`, `{minutes}`, and `{x}` wherever their values should appear. Edits to the JSON are picked up on the next poll; use `SKY_MISSION_PRESENTATION` to use your own file instead of modifying the tracked example. Default avatar: `public/mission-avatar.svg`. You can put `mission-avatar.png` or `mission-avatar.jpg` in `public` and point `avatar` at it.

Entry order: click start → separate account login/registration (or explicit guest choice) → scene initialization and performance test → flight menu. Saved account sessions require only Continue; explicit logout is available on the account page and flight menu. Logging out after admission reloads the welcome screen; logging out before admission returns to the login form. The flight menu no longer embeds the credential form. The ranking is an unboxed text overlay on the original menu background.
