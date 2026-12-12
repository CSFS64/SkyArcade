# Menu media
Place your own authorized media in this folder, with the exact names:
- MenuPage_Background.mp4
- Closer [LvUsP58IkWU].mp3
- Takeoff.mp4

The server exposes these files under /menu-media/background.mp4 and /menu-media/music.mp3 with byte range support. Files are optional and ignored by Git. If missing, the menu still works with a dark background and no music. The video is muted; the music is controlled independently. Browsers may require a user gesture before playing sound. Menu media begins loading independently of the game renderer and continues during the codec benchmark. The video is autoplay-muted; music attempts autoplay at the default 100% volume (or saved preference), and retries on a user gesture if blocked. The video is displayed without a tint or dimming overlay. Both keep playing during the performance test; the music fades out during launch, and media pauses during gameplay. The launch curtain waits for the first displayed video frame.

Takeoff.mp4 is optional and served at /menu-media/takeoff.mp4. It should contain at least 7 seconds of footage, ideally about twelve seconds. A new flight or a restart plays it once, with its original audio level; preparation starts near 6.25s, and the live scene is revealed only after a displayed frame is ready and at least 7 seconds of actual video playback. The cinematic fills the viewport using centered cover scaling, cropping edges rather than adding black bars. A short two-source fragmented digital transition is followed by the remaining clip audio fading to silence by its end. A paused flight resumes without replaying the cinematic. If the asset is missing or playback cannot start, the standard loader is used; if playback starts and then fails before 7 seconds, the menu reports an error.

Audible autoplay is subject to the browser's site permissions; the menu retries when focus returns or the page becomes visible, and displays a hint when playback is denied. The saved mute/volume settings still take precedence.
