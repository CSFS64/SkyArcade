# Menu media
Place your own authorized media in this folder, with the exact names:
- MenuPage_Background.mp4
- Closer [LvUsP58IkWU].mp3

The server exposes these files under /menu-media/background.mp4 and /menu-media/music.mp3 with byte range support. Files are optional and ignored by Git. If missing, the menu still works with a dark background and no music. The video is muted; the music is controlled independently. Browsers may require a user gesture before playing sound. Menu media begins loading independently of the game renderer and continues during the codec benchmark. The video is autoplay-muted; music attempts autoplay at the default 100% volume (or saved preference), and retries on a user gesture if blocked. The video is displayed without a tint or dimming overlay. Both keep playing during the performance test; the music fades out during launch, and media pauses during gameplay. The launch curtain waits for the first displayed video frame.
