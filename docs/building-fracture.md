# Dynamic village-house fracture preview

This branch adds damage to existing single-body village houses in the Blender village kit. No alternate building assets, imported apartment fracture, or global building replacement are included. Compound and veranda variants retain their existing rendering and collision.

- Start with `npm run start:visit` and use the existing `B` preview while looking at a single-body village house exterior. Use `R` to find another existing settlement if needed. For walk-through, aim just above the foundation and work two overlapping points around the opening. Use separated points across the front eave side to release its roof; damaging both sides releases the remaining support. Normal flight contact uses the same fracture pipeline.
- The server tracks only affected houses and shares the cuts, current revision, and roof trajectory with flight, spectator, and visitor clients. The untouched houses stay batched. Damaged geometry is generated from existing source art at both scenery LODs.
- Major debris uses the original upper shell and a simplified cross-section rigid-body solver with a hinge, gravity, and inelastic ground contacts. Aircraft collide with the transformed source triangles; pedestrian checks approximate the shell by its cross section. This is neither a general structural solver nor support for arbitrary imported meshes.
- Repair becomes eligible ten minutes after new damage and waits while an active aircraft or visitor overlaps the building. Server restart resets these transient states.
- Focused test: `node --test tests/building-damage.test.mjs`. Browser material/screenshot, final gap shape, multi-client timing, real flight and runtime performance still require in-game verification.
