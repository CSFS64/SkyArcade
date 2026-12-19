# Browser resource releases

## Program-only releases

Keep catalog, parts and the external ZIP list unchanged. Don't rebuild a resource ZIP for a server-only or frontend-only change. The launcher only announces a changed program build and the bottom-right label shows the program/resources actually in use.

## Resource releases: one offline build

Use the full local SkyArcade source with installed npm dependencies and the original local assets (the GitHub backup intentionally doesn't contain them all). Python 3.11+ uses only the standard library. Do not copy resources into GitHub just to run the tool.

From your local project in Windows PowerShell:

```powershell
py -3.11 scripts/build-resource-release.py build --out D:\SkyArcade-Releases\Next
```

Use a new directory outside the project. If source assets are in a separate complete public directory, add --asset-root with the path to that directory (containing assets/ and fdm/). Use --project if the launcher/tool checkout and the complete game's source/dependencies are separate. The default catalog history is deploy/resource-history/; --history chooses an alternate registry. Only a genuinely new project without prior players uses --first-release.

The build creates:

- zip/: all full SkyArcade-NN.zip parts and one SkyArcade-<source>-to-<target>.zip for each supported old version that is missing target bytes. Each is a direct upgrade, never a chain.
- deploy/: exactly catalog.js, parts.js and resource-release.json. The last one must be configured before staging.
- links.json: the only file you initially edit. provenance/ preserves the precise history the build validated; neither goes on the server.

The tool refuses missing npm inputs, a missing/duplicate historical catalog, and unapproved removals from the current published catalog. If you really removed an old asset, pass --allow-remove with its exact asset URL (repeat for each). If the bytes are identical to the current release, it generates nothing. Removal-only upgrades don't need an empty ZIP; the target catalog determines which paths remain.

### Point the launcher at the ZIPs

1. Upload zip/ to your real external host, in a new folder per target version. Do not upload archives to Hong Kong. Keep the generated ZIP contents intact. Use a distinct link per direct delta, not the full-pack page or the previous version's link.
2. In links.json fill only url and optional code for the full download page and each generated old-version item. Leave target and the version keys as generated. Test the external URLs as a player without your upload-account session and confirm they download the intended files. The local checker doesn't open links or send any bytes; a link can be syntactically correct but still point to the wrong item or require a login.
3. Apply and verify the links when the ZIPs are ready:

```powershell
py -3.11 scripts/build-resource-release.py configure D:\SkyArcade-Releases\Next
py -3.11 scripts/build-resource-release.py check D:\SkyArcade-Releases\Next
```

Copy only the three files inside deploy/ to ~/skyarcade-next-resource on skyarcade-hk. Do not copy links.json or provenance/. A blank or wrong-target index is rejected before the server restarts.

### Publish on the existing Hong Kong SSH

If others are online, start maintenance and allow all five minutes before applying. The publisher is pinned to the program from the commit below, stages the compiled client, backs up replaced files, and restores the previous release if post-start checks fail. It never replaces account data, model assets or the VM configuration. Reuse the newest program publisher when a later program update is introduced.

```bash
p=$(mktemp) && curl --proto '=https' --connect-timeout 10 --max-time 60 -fsS 'https://raw.githubusercontent.com/CSFS64/SkyArcade/25c330eb5387e58b89acca3f33342c6103626c7d/deploy/publish-hk-launcher.py' -o "$p" && python3 "$p" --apply --resources "$HOME/skyarcade-next-resource"
```

Use --check instead of --apply to validate and build without stopping the game. For code-only updates, remove the --resources argument. After applying, read http://127.0.0.1:5180/preload/release.json from the VM to confirm configured:true and the expected target ID. Do not declare the release published until this and the publisher's checks succeed.

### Keep future upgrades working

**Only after** verifying the live target, copy the generated deploy/catalog.js to deploy/resource-history/<target>.js. In that directory's versions.json add the target to supported (keep every existing supported version) and set current to the new target. Commit this metadata, not the ZIPs. If deliberately ending support for an old source, move its catalog to resource-history/archive/ and remove it from supported; don't erase the historical catalog. Keep published archives and links available for as long as they are used.

The server sends only a no-store catalog and index, never resource ZIP bytes. Players on supported verified versions see the relevant direct ZIP if it contains everything they are missing. Unrecognized or damaged installations get the target full ZIPs; unchanged verified resources are reused by hash. The launcher never fetches external ZIPs automatically. Wrong bytes are rejected before replacing the old cache. Only the fixed legacy version can use the original unversioned share link.

## Maintenance

- Start: `touch ~/skyarcade-test/maintenance.flag`.
- Cancel/reopen: `rm -f -- ~/skyarcade-test/maintenance.flag`.
- Read the authoritative status: `curl -fsS http://127.0.0.1:5180/api/server-status`.

The server starts one five-minute grace period, immediately blocks new admission and takeoff, and allows existing players to save and exit. Logged-in players see the ordinary task banner once for the current 5/4/3/2/1-minute bucket, without replaying missed minutes. At the deadline the server closes existing flight links and revokes those session and ground-station grants. Removing the flag before the deadline cancels this, while repeated `touch` or restarting the service does not reset the same observed maintenance window. Once a player has been kicked, reopening does not restore their previous session. This does not restart the VM or hide its public IP.
