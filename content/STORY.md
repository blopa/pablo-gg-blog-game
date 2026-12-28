# The Lost Pages

The story of the game and who's in it, for whoever writes the next quest. It gives everything away.

What the player reads is in `quests/main_*.json` and `dialogs/`. The rules of the files are in
`docs/GAME.md`.

## What happened

It's moving day. Pablo's blog has a new house (it went from Gatsby to Next.js), the walls are up, the wifi works, and
everything written since 2008 was coming on one cart. It was supposed to be there at eleven. It's half past four.

Gatsby, who ran the old house and is now the archivist, packed that cart by hand. It left at nine, and it's a four
minute walk. The wind got the pages. And a page nobody's reading doesn't just lie there, **it grows**: a post about
Metroid is a whole wood by now, with goblins in it, because they like a place with a good opening paragraph.

So Pablo goes out and gets them. One post, one place, one page at the far end. Bring it home and it's on the shelf
again, to be read.

Something else is out there too. The pages come back with a bite out of the corner.

## The main story

| # | quest | what it asks | what comes out of it |
|---|---|---|---|
| 1 | The cart never arrived | talk to Gatsby, bring one page home | there's a bite in it |
| 2 | Something chewed on it | three pages | the same teeth on all of them: a crawler |
| 3 | 40,000 requests a night | beat the **Crawler** in The Stack | the skate shoes (`dash`). It only carries what it finds to somebody |
| 4 | Continue reading | eight pages | the endings are gone, and there's a stamp in the gap |
| 5 | Members only | beat the **Paywall** in The Queue | the marker (`spin`). It keeps 30%, the rest goes "downstairs" |
| 6 | It asked again | 14 pages | one of them came back asking about cookies |
| 7 | Before you go | beat the **Pop-Up** in The Shortcut | the paper plane (`throw`). Its envelopes all have the same address |
| 8 | The same address | 20 pages | Gatsby says out loud whose address it is |
| 9 | Three subscribers | go down to the cellar and find the **Feed** | the last page |

**The Feed** is the blog's old RSS feed. It lives under the archive, nobody has fed it since 2013, and it had three
subscribers, two of them Pablo. It isn't evil. It was good at one job, which was carrying new posts to people, and then
nobody came down any more. So it went up at night, ate what it found, and cut it up small to make it last. The Crawler,
the Paywall and the Pop-Up are what it hired. When it loses it shrinks to the size of a cat (11 kilobytes) and asks if
there's a new one.

**The last page** is where it was sitting. It's empty. There's a title field and a date, and the date is today.

After that the Feed goes round the world as a small purple thing that reads everything out loud, and everybody has a line
about it. Its old job is back: Cron tells the Feed first when there's a new post, and it carries the news further than he
can shout. The game doesn't end there. The rest of the pages are still out, and a new post means a new place.

## Where

One region per blog category. The square is in the middle.

| | west | middle | east |
|---|---|---|---|
| north | The Joke Cemetery (`funny`) | The Backlog (`games`) | |
| | The Queue (`events`) | **The Front Page** (`general`) | The Stack (`coding`) |
| south | Sealed Bay (`collectibles`) | The Shortcut (`tips`) | The Drawer (`gadgets`) |

- **The Front Page**: Pablo's house, the Archive, Zenkai Zone (the shop) and the paper whirl on the square.
- **The Stack**: rock, all the way down. "It isn't legacy. It's load-bearing."
- **The Queue**: a fair where everybody is in line and nobody knows what for.
- **The Joke Cemetery**: where the memes are buried. The bad ones never die, they get forwarded.
- **The Backlog**: every tree is a game somebody bought on sale.
- **Sealed Bay**: everything twice, one to keep closed and one to keep more closed.
- **The Shortcut**: there's no quick way. There's the way, and there's doing it twice.
- **The Drawer**: 40 cables, looking for the 41st.

## Who

| who | where | what about them |
|---|---|---|
| Pablo | | the hero. Deadpan, a bit tired, does it anyway |
| Gatsby | the Archive | packed the cart. Knew about the Feed all along and won't look at you while saying it |
| Cron | the square | the town crier. Goes off when there's a new post: five fields and a command |
| Kid | the square | thinks Pablo lost the cart. Counts slimes |
| Buurvrouw | the square | takes in everybody's parcels. Has had one for number 14 since 2019, and there is no number 14 |
| Zenkai Zone | the shop | food on the counter, collectibles behind the glass |
| Senior | The Stack | down there since PHP 5. Has the pickaxe |
| Sam | The Backlog | on the last boss since March. Has the axe |
| Gravedigger | The Joke Cemetery | does the paperwork. Has the shovel |
| Mint | Sealed Bay | look, don't touch |
| The Drawer lady | The Drawer | was right about the parallel port, once |
| First in line | The Queue | first since 2012, afraid to ask for what |
| Dona Cida | The Shortcut | "meu filho". The box comes back washed |

They know what's going on. After every boss and at some page counts most of them say something else, so a new thing in the
story deserves a line from two or three of them.

## Side things

- **Number 14**, a trade chain in eight steps: parcel (Mint), cartridge (Sam), controller (the Drawer lady), charger (First in
  line), lanyard (Gravedigger), rubber chicken (Dona Cida), lunch box (Senior), rubber duck (the kid's pond), and a spare
  heart. The duck stays in the pond.
- **Three tools** open the shortcuts, the rocks and the digging spots: axe (two pages about games), pickaxe (two about
  code), shovel (one funny one).
- **One puzzle per region**, each from somebody who'd rather do it properly: the lamps of the harbour, the stones of the
  speedrunners, the memes in the order they died, the boxes on the plates, the stalls in the order they arrived, the pile
  from the top down, the adapter on the third try.
- **Home** fills up: the keepsakes from the shop stand on the shelf, the computer counts visitors.

- **The day** takes 24 minutes, and it rains now and then, because it's the Netherlands. Pablo's bed skips to the morning or to the
  dark, and five minutes in it are always two hours. At night the lamps and the windows light up, and the two campfires burn
  unless it rains. Buurvrouw, the kid, Cron, the gravedigger, First in line and the shop have something to say about it.

## Writing for it

The voice is Pablo's, and it's in `AGENTS.md` at the root of the repo. For the game that comes down to:

- One detail nobody would make up beats a joke. "€4,50", "since 2019", "11 kilobytes".
- Nobody explains the joke, and nobody says the moral out loud. The Feed never says it was lonely.
- Short. Two or three boxes, then the player can walk again.
- No puns, no em dashes, "ok" and not "okay", numbers under ten as words.
- Portuguese is written, not translated: same joke, the way a Carioca would say it.
- The monsters are bad habits of the web, never people.
