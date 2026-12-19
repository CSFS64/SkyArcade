# Browser resource releases

## Program-only releases

Keep `public/preload/catalog.js`, `public/preload/parts.js` and the external ZIP list unchanged. The compiled program revision is announced in the launcher once; nothing is downloaded or reimported. The bottom-right label shows the program actually loaded and the verified resource version in use, not the server's newest version.

## Resource releases: build off-server, distribute externally

1. Save a copy of the catalog of **every still-supported published version**, named with that version. Do this before rebuilding, so a player on A can receive A→C even after skipping B. Do not reuse an old ZIP URL for the target.
2. In the source project that has all actual assets and dependencies, build the new target and its full ZIPs:

   ```bash
   python3 scripts/build-browser-pack.py /outside/the/project/SkyArcade.pak
   python3 scripts/split-browser-pack.py /outside/the/project/SkyArcade.pak
   ```

3. Build the direct upgrade ZIPs against every old catalog:

   ```bash
   python3 scripts/build-client-delta.py /old/catalog-A.js /old/catalog-B.js \
     --pack /outside/the/project/SkyArcade.pak --output /outside/the/project/release-C
   ```

   The generator verifies the target bytes, writes one cumulative ZIP per old version with changed or added bytes, and creates `resource-release.json`. Removed paths do not require a download; they disappear from the target catalog. If no bytes changed from a source, no delta ZIP is generated.

4. Upload the target's full ZIPs and each direct delta ZIP to **your external distribution host**, not the SkyArcade VM. Set `full.url` to the page for the target's full ZIPs. Each `deltas[oldVersion].url` should open only that old version's target-`C` ZIP (one distinct item-specific link per source). Set the public download code if the host uses one. Keep `target`, `paths`, and `archive` generated fields intact. Test the links anonymously, including the exact archive contents. If your host has a per-file size cap, choose an external host that supports the generated archive; the game server will not host it or offer a staged upgrade through intermediate versions.
5. On the VM, stage **only** three text files in one folder: copies of the new `public/preload/catalog.js`, `public/preload/parts.js`, and the populated `resource-release.json`. Run the complete pinned publisher with `--apply --resources ~/skyarcade-next-resource` (or `--check --resources …` first). It compiles the matching client, protects the previous metadata, and rolls back if the new code/catalog/index do not agree. Do not upload any ZIP or PAK to the game machine. Check `curl -fsS http://127.0.0.1:5180/preload/release.json` after publishing.

The server only sends a no-store target/catalog and external link index, never resource archive bytes. A player installed on A sees an A→C link if the ZIP covers their missing files. Known, matching local files are reused by hash. An unknown installation or an installation missing an unchanged file is shown the target's full repair ZIPs; it imports only missing entries. Nothing is fetched from the external site automatically. Wrong ZIPs are rejected while the old browser cache remains in place. Only the original specifically pinned legacy catalog may use the pre-existing unversioned `public/preload/share.json` as a compatibility bridge.

## Maintenance

- Start: `touch ~/skyarcade-test/maintenance.flag`.
- Cancel/reopen: `rm -f -- ~/skyarcade-test/maintenance.flag`.
- Read the authoritative status: `curl -fsS http://127.0.0.1:5180/api/server-status`.

The server starts one five-minute grace period, immediately blocks new admission and takeoff, and allows existing players to save and exit. Logged-in players see the ordinary task banner once for the current 5/4/3/2/1-minute bucket, without replaying missed minutes. At the deadline the server closes existing flight links and revokes those session and ground-station grants. Removing the flag before the deadline cancels this, while repeated `touch` or restarting the service does not reset the same observed maintenance window. Once a player has been kicked, reopening does not restore their previous session. This does not restart the VM or hide its public IP.
