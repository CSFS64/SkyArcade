# Stock Rascal 110 model

Source: https://github.com/ThunderFly-aerospace/FlightGear-Rascal/tree/add3958a81a7e9676f83859b8bf564377ecbbe03

The three XML files are unchanged from the upstream revision, with paths arranged for standalone JSBSim loading. The upstream LICENSE is included. The upstream aircraft is a lightweight recreational model aircraft, not a 330 kg aircraft. Its mass, aerodynamic definitions and propulsion data have not been rescaled. No real-world cruise-speed target is asserted. The air-start setting in the game worker is a recreational default and is not a cruise-performance guarantee.

This candidate must pass the existing JSBSim startup and integration tests before release. Review GPL-3.0 distribution obligations before distributing the model.

## Fictional SkyArcade game profile

`game-flight-profile.mjs` defines the fictional 330 kg nominal game mass and 140–180 km/h game cruise pacing. It adjusts only virtual horizontal displacement, and leaves the stock JSBSim mass, propulsion, aerodynamic data, raw CAS, altitude, and attitude unchanged. This is an arcade representation, not a physically consistent 330 kg flight model. Full throttle caps game-space pace at 180 km/h until a separate game top speed is designed. HUD displays game speed separately from stock CAS. Game speed is per simulated elapsed time, not a wall-clock guarantee. The actual Rascal start and integration tests still require a local JSBSim installation.
