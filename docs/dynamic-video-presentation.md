# Dynamic video presentation

This feature is an artistic presentation layer for the fictional game world. It does not simulate real communications, hardware or range. The projected map spawn is a fixed per-session reference. Coarse scene masking, relative position and pose select the artistic quality preset; motion only affects encoding presentation. Values are deliberately uncalibrated game tuning.

Set `video.linkMode` in presentation.json to `dynamic` (default shipped configuration), `fixed` (previous fixed effects), or `off` (raw view). Older configurations without this field retain fixed mode. The existing blocks/burst/heal values remain unchanged as base settings. No changes to flight physics or multiplayer state.

Rollback baseline: 53e6368496bae996f51c8f63cb24c8799794d7ab. To revert the merged feature use git revert on the squash commit; or switch linkMode to fixed for a quick behavior comparison.
