# Your data

## Where it is

You pick this when you install Bento, and can change it in **Settings › Hosting**.

- **On this PC.** Everything is in `Documents\Bento`, or a folder you pick. No account, no internet.
- **On my own server.** Another PC with Bento, or [a server you set up](own-server.md). Your devices show that data and keep a copy for when they are offline.

There is no server of ours. Bento asks GitHub whether there is a new version, and sends nothing about you with it. It asks Google or Garmin only when you connected them.

| In the folder | |
| --- | --- |
| `bento.db` | Everything but the pictures (SQLite) |
| `media` | The pictures |
| `backups` | A copy of `bento.db` for each of the last 30 nights, and one before an update changes the data |

Removing Bento from Windows leaves this folder where it is.

## Go back to a copy

If `bento.db` cannot be read, Bento offers the last copy at its start. To go back by yourself: quit Bento, move `bento.db` out of the folder, copy a file of `backups` there and name it `bento.db`.

## Move it

Pick the other place in **Settings › Hosting**, then **Take my data along**. If something has a PIN, Bento asks for it first. What was at the new place stays there too, and the old place keeps everything until you delete it.

**Settings › Data › Export everything** gives you all of it as one file, whenever you want.

## Without a connection

You can work as always. The dot next to Settings shows what is not synced yet, and your changes go out when the server is back.

If two devices changed the same thing, each field keeps the later change. In a text, the lines of both stay. If both changed the same card of the weekly notes, you get both cards.

The journal, Health and locked canvases are not kept on a device for this, so they cannot be read offline. You can still write in the journal and mark a day.

## PINs

A PIN stops someone at your open Bento, not someone who has your files: the data itself is not encrypted. Forgot it? On a PC, Windows Hello lets you set a new one. On a server you sign in again.

## Updates

**Settings › About** has two switches.

| Enable automatic updates | Receive immediate updates | |
| --- | --- | --- |
| On | Off | A new version once a week, on Thursday |
| On | On | Every version as soon as it is out |
| Off | | Only when you click **Check for updates** |

Every version is built by GitHub as soon as it is made. The weekly one has been out for at least a day before you get it.
