# Scenic check-ins and accounts
Run npm start, then open localhost:5180 and localhost:5181. Register or log in at the flight menu; existing idle guest data can be upgraded by registration. Guests can fly but cannot score. Registered display names are fixed to usernames. Passwords use salted scrypt, and login/register are rate limited. Login rotates the game token and ends any prior flight for the same account. Logout is available on the saved-account page and flight preparation/pause menu. It revokes the game session and ground station grants, stops the current flight, and preserves the account and score. No email/password recovery is included. Use HTTPS before public deployment.
## Nearby scenic check-ins

The server selects existing fictional buildings as map landmarks. There is never more than one live check-in at a building; the marker is just a recognizable map position. Passing through the existing airborne check-in area is sufficient: 60 m horizontally and 20–250 m above the waypoint ground. No contact is needed. The server evaluates its own game position. These settings do not read or modify simulated communications.

New destinations and points are based on **ground-station** distance, not current aircraft position. An active member uses their own station for the current flight. An idle teammate's selected start becomes their planned station; if none is planned, the last saved station in the same room is used. A squad's new waypoints must fit a distance band for each member's station. If a teammate hasn't selected a station or the joint area has no suitable buildings, fewer or no new tasks are issued rather than taking out existing tasks. The scorer keeps each person's distance and awarded value from assignment; moving, taking off again, or a host change does not reprice a task. Point values default to **100, 150, 225 and 325** for 2–3, 4–8, 9–13 and over 13–16 km, respectively. The group keeps identical markers; payoff can differ when its members have different station distances. A guest can check in but does not score.

Boards belong to a player or a persistent team, not to an aircraft or to its current host. Check-in is per pilot: one teammate checking in doesn't remove the marker from the others. On a team board, completing it once for every eligible member closes it. The board is written to SQLite and there is no flight-time deadline. Polling and the routine refresh only fill vacancies. Leaving a team explicitly releases your participation, and disbanding closes its board. An unexpectedly absent player who rejoins the same surviving team within ten minutes can resume unfinished assignments for that team. The board keeps eligible tasks while anybody is active; by default an inactive board is reclaimed after six hours. Existing leaderboard totals are carried over; older global tasks had no player or team ownership and will not be imported into the new boards.

Pair the Ground Station with the game, then open **任务**. It shows the assigned ground-station distance, your fixed points, group progress, and clickable coordinates. Difficulty names aren't shown. Rankings still sort by score and username.

Edit `mission-rules.json` and restart after changes, or set `SKY_MISSIONS_CONFIG` to use a separate local file.

| Setting | Default | Accepted range |
| --- | ---: | ---: |
| `nearbyCount` | 4 | 1–8 |
| `maxActive` | 64 | 1–256 (at least `nearbyCount`) |
| `refreshSeconds` | 12 | 5–120 |
| `inactiveHours` | 6 | 1–168 |
| `pointsByBand` | `[100,150,225,325]` | Four strictly increasing positive integers, each at most 10000 |

The server won't evict incomplete tasks to make space if the global cap is reached. The old `lifetimeMinutes` and `orphanSeconds` settings no longer retire tasks midflight.

## Task wording

Edit `mission-presentation.json`. The in-game notice uses `speaker`, `message`, `avatar`, and `durationMs`; set `message` to an empty string to disable it. A notice is shown only for a fresh publication of waypoints relevant to the current flight, once per batch. Moving past an existing waypoint, polling a list, or refreshing the browser does not itself publish tasks.

The ground-station task panel uses the text under `board`. For example, `title` is the heading, `checkin` describes check-in, and `waypoint`, `remaining`, and `coordinates` format each row. Keep brace placeholders such as `{distance}`, `{minutes}`, and `{x}` wherever their values should appear. Edits to the JSON are picked up on the next poll; use `SKY_MISSION_PRESENTATION` to use your own file instead of modifying the tracked example. Default avatar: `public/mission-avatar.svg`. You can put `mission-avatar.png` or `mission-avatar.jpg` in `public` and point `avatar` at it.

Entry order: click start → separate account login/registration (or explicit guest choice) → scene initialization and performance test → flight menu. Saved account sessions require only Continue; explicit logout is available on the account page and flight menu. Logging out after admission reloads the welcome screen; logging out before admission returns to the login form. The flight menu no longer embeds the credential form. The ranking is an unboxed text overlay on the original menu background.
