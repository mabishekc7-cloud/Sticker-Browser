# Sticker Browser

Offline sticker library for iPad, used side by side with Goodnotes.
Search or browse nested folders, tap **Copy image**, then paste in Goodnotes.

* Only the app code is in this repository. Stickers are imported on the iPad
  from pack files (`.zip`) and stay in the iPad's local storage. Nothing is uploaded.
* Packs are made on the PC with `tools/pack.py` (Python 3 + Pillow).
* Works offline once opened and added to the Home Screen.
