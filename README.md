# Sticker Browser

Offline sticker library for iPad, used side by side with Goodnotes.
Search or browse nested folders, tap **Copy image**, then paste in Goodnotes.

* Only the app code is in this repository. Stickers are imported on the iPad
  from pack files (`.zip`) and stay in the iPad's local storage. Nothing is uploaded.
* Packs are made on the PC with `tools/pack.py` (Python 3 + Pillow).
* Works offline once opened and added to the Home Screen.

## Sets and live link (v0.4.0)

- **Sets tab**: import a private `Sticker sets.json` (made by `tools/sets.py` from the fact DB and the sticker indexes) through ⚙ → Choose pack…. Type the entity you are studying; its stickers are listed in card order, each with the card line that mentions it. The sets file stays on the device; it is not part of this repository.
- **Live link**: ⚙ → Live link. Tap *New code* on one device, type the same code on the other. Tapping 📲 on a sticker or a set opens it on the other device, ready for *Copy image*. Only the sticker code (for example `LOC-022`) or a set number is sent, through two free public MQTT relays (broker.emqx.io and broker.hivemq.com) on a topic named after the private code. (ntfy.sh was tried first, but it refuses messages sent from web pages.)
