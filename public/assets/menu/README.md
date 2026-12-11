# Menu media
Place your own authorized media in this folder, with the exact names:
- MenuPage_Background.mp4
- Closer [LvUsP58IkWU].mp3

The server exposes these files under /menu-media/background.mp4 and /menu-media/music.mp3 with byte range support. Files are optional and ignored by Git. If missing, the menu still works with a dark background and no music. The video is muted; the music is controlled independently. Browsers may require a user gesture before playing sound. Menu media pauses during the codec benchmark and during gameplay.
