# sda-workshop

The workshop of [Swiss Drive Auto](https://github.com/SwissDriveAuto/swiss-drive-auto): the place where people share 3D objects for the map, review them and improve each other's work. A fountain, a bench, a church tower: made with Blender, with a coding agent, or with only a chat AI.

**State: planning.** The site has a start page, a gallery with a page for each object, the page "Make an object" and the page "Needs work". It is not online yet. Objects are in the folder `objects/` and come in by pull request, or with an issue form that a maintainer turns into one. The work is in the [milestones](https://github.com/SwissDriveAuto/sda-workshop/milestones), on the [board](https://github.com/orgs/SwissDriveAuto/projects/2) and in the [issues](https://github.com/SwissDriveAuto/sda-workshop/issues). How to help is in [CONTRIBUTING.md](CONTRIBUTING.md).

## What it will do

1. **Gallery** (no account, no database): see the objects in 3D, find what needs work, copy a prompt for your AI, contribute through GitHub.
2. **Upload and review**: accounts, upload on the site, comments, approval by the community.
3. **Connected to the games**: see your object in your own map before it is approved.

How an object gets from an idea into the map is in [docs/WORKFLOW.md](docs/WORKFLOW.md).

## How it fits together

| Project | Job |
|---|---|
| [swiss-drive-auto](https://github.com/SwissDriveAuto/swiss-drive-auto) | The engine and the map tools. Also the object standard and the check that decides if a file is valid |
| sda-workshop (here) | The site, the objects and their review. Makes [object releases](#object-releases) of the approved objects |
| Any game or app built on the engine | Takes an object release and decides for itself what goes live |

## Run it

With Node 24.2 or newer:

```sh
git submodule update --init   # the engine, in upstream/
npm ci
npm run dev      # the site, for work on it
npm run check    # types and tests
npm run build    # the built site, in dist/
```

The build reads the list of the page ["Needs work"](#needs-work) from GitHub; without network it passes with a warning. The tests of the accounts need a [database](#accounts); without it they are skipped on your computer, but never on GitHub. The tests build the example of the guide with `python3`. Without Python they skip it on your computer, but never on GitHub.

## Header, look and pictures

`src/frame.ts` writes what all pages share: the header with the main ways and the mark on the current page, and the footer. `src/style.css` has the look of the game: dark only, with its colours as variables at the top. With `GAME_URL` (see [See a draft in a game](#see-a-draft-in-a-game)) the header has a way back to the game.

**Logo and background.** The logo of the game is not in this repository, because it is not under its licence. Two settings of the build name the addresses of the pictures. Both are optional:

| Setting | Example | What is taken |
|---|---|---|
| `SITE_LOGO_URL` | `https://www.example.org/logo.svg` | SVG, PNG or WebP, at most 100 kB. Bright on a transparent ground, because the pages are dark |
| `SITE_BACKGROUND_URL` | `https://www.example.org/background.avif` | AVIF, WebP or JPEG, at most 1 MB. Dark, because text stands on it on the start page |

- **The build fetches them and gives them out as own files** (`tools/look/pictures.ts`, `assets/site-logo-<hash>.svg`). The browser of a visitor asks no other site, and the security policy stays as it is. A new picture shows after the next build.
- An address needs `https://` (`http://` only for this computer), and may not lead to another one. The build waits 10 seconds at most.
- **Without a setting, or when a file cannot be used, the build goes on:** a warning says why, and the site shows its name as text and a plain dark ground.
- A logo is only ever in an `<img>`, so a script in an SVG does not run in a page.

## Make an object with an AI

| Address | What it is |
|---|---|
| `/make-an-object.html` | For people: writes the prompt for a chat AI or a coding agent, and checks the finished zip. The file never leaves the browser |
| `/object-guide.md` | For AIs: the whole standard, a script that builds a model, and the sources. Enough on its own |
| `/llms.txt` | The short list of links for AIs ([llmstxt.org](https://llmstxt.org)). It also says if one can send an object on the site |

The guide is written in `guide/`: `object-guide.md` is the text and `make.py` the example in it. The build fills the places in `{{ }}` with the numbers, kinds and licences of the engine's standard (`src/guide.ts`). Never write such a number by hand.

## The gallery

| Address | What it is |
|---|---|
| `/objects/` | All objects, with search and filters |
| `/objects/<id>/` | One object: 3D view beside a car and a person, facts, sources, download |

The build writes both as whole pages (`src/gallery-page.ts`), so they work without JavaScript. Scripts add the search, the filters and the 3D view.

- **Words from an `object.json` are data of a stranger.** They go into a page only through `foreignHtml`, `foreign`, `foreignLink` or `escapeHtml` (`src/html.ts`, `src/gallery-page.ts`).
- **Country:** `object.json` has no such field. Only a real object with a place on the map `lv95` has one: Switzerland. A filter shows only when there are two choices or more; "No country" is one.
- **Pictures:** the build draws two for each object, `picture.png` (the object alone, for the list) and `size.png` (with the car and the person, as the 3D view starts). `tools/pictures/` does it with the processor alone, because the hosting has no graphics card and no browser. It shows PNG and JPEG images of a model. For WebP and rare sorts of PNG it takes a plain grey times the colour of the material.
- **3D view:** three.js is in one file (`preview-*.js`) that loads only on the page of an object, after the page, and only when WebGL works. Else the picture stays. The view draws only when something changes.
- **Images in a model:** the loader of three.js reads them through `blob:` addresses, which the security policy blocks. `src/model.ts` decodes them with `createImageBitmap` instead. Do not open the policy for them.
- **Scrolling:** the mouse wheel zooms only with Ctrl. One finger turns the object to the sides and scrolls the page up and down. Two fingers zoom and tilt.

## Needs work

The page `/needs-work.html` lists what is wanted: the **open issues** with the label `wish` (an object that is missing) or `improve` (an object that needs work) **and** the label `shown`. People add one with the form "Wish for a missing object" or "An object needs work" (`.github/ISSUE_TEMPLATE/`). The second one sends no file: a better version comes with "Better version of an object". The three labels `wish`, `improve` and `shown` must exist on GitHub. The forms set `wish` or `improve`, never `shown`.

- **To show an entry,** a maintainer reads its text: a public object, no private house, no spam. Then set the label `shown`. A later change of the text shows too, so remove the label when it is no longer right.
- **A shown wish appears after the next build.** The build reads the issues (`tools/needs/issues.ts`), never the browser of a visitor. No token is needed. When `GITHUB_TOKEN` or `GH_TOKEN` is set, it is used, for a higher request limit.
- **To hide an entry,** remove the label `shown` or close the issue. It is gone after the next build.
- **Without GitHub:** `WORKSHOP_ISSUES=none npm run build` asks nothing, and the page says that the list could not be read. `WORKSHOP_ISSUES=<file> npm run build` reads a JSON file with the list as the [GitHub API](https://docs.github.com/en/rest/issues/issues#list-repository-issues) gives it. `test/fixtures/issues.json` is an example. Both work for `npm run dev` too, which reads GitHub only once until you start it again.
- When GitHub cannot be read (no network, the request limit, an error), the build passes with a warning.
- **The texts of an issue are data of a stranger.** The page shows them as short plain text, never as HTML or Markdown. Only the known kinds, levels and countries are taken, else "not given". Only https addresses become links, at most five, shown by their host name. From an issue whose text is not that of the form, only the title is shown. Who is assigned is not shown.

## Accounts

The sign-in: the server part in `server/`, and the page `/account.html` (`src/account-page.ts`, `src/account.ts`). **It is switched off by default.** Off means: the page and the link to it are not built, every address under `/api/` answers 404, and no database is opened. It stays off until the rules and the privacy notice are decided.

A person types an e-mail address, gets a code of 6 digits, and chooses a public name. [Better Auth](https://www.better-auth.com) keeps the codes and sessions; its own addresses are not served.

| Address | What it does |
|---|---|
| `POST /api/sign-in/code` | `{ email }`. Sends a code. The answer is the same for a new, a known and a blocked address |
| `POST /api/sign-in` | `{ email, code }`. Signs in, and makes the account at the first time |
| `POST /api/sign-out` | Ends this session |
| `GET /api/me` | Own address, name and role |
| `PUT /api/me/name` | `{ name }`. Chooses or changes the public name |
| `DELETE /api/me` | Deletes the account. The sign-in must not be older than 10 minutes |

A refusal is `{ "problem": "<word>" }` (`Problem` in `server/app.ts`). A request that changes something must be JSON and come from the own site.

**Settings:** copy `.env.example` to `.env`. Then `npm run accounts -- migrate` makes the tables, and `npm run dev` has the sign-in. `SITE_ORIGIN` must be the address in the browser. The cookie needs https; Chrome and Firefox also take it on `localhost`. A migration (`server/migrations/`) only adds: write a new file, never change one that is there.

**Roles:** contributor (every new account), reviewer, maintainer. The first maintainer signs in once; then the person who runs the site uses the command. It asks before it changes something.

```sh
npm run accounts -- role <address> maintainer
npm run accounts -- block <address>      # and unblock, also after the account was deleted
npm run accounts -- delete <address>     # for a person who asks for it
```

**Limits** are all in `server/limits.ts`: for one address 5 codes in an hour and 10 in a day, whoever asks (what stands behind a + does not count: it is the same inbox), and of these 1 in a minute, 3 in an hour and 5 in a day for one network (the /48 of an IPv6 address); for one network 10 codes and 30 tries in an hour; 5 tries for a code. A network is an IPv4 address, or the /64 of an IPv6 address. The /48 around it is counted too, with four times each limit, because one connection can have all networks in it. All mails of a day have a limit too: `MAILS_PER_DAY`, or 500. 40% of it are kept for people with an account, so that nobody can lock them out with invented addresses. When that part is all that is left, a new address gets no mail, and the page cannot say so: it would tell who has an account.

**A code belongs to the browser that asked for it.** With the answer, this browser gets a random text in a cookie, and the code is stored under the address and this text together (`server/auth.ts`). So each browser has a code of its own with 5 tries of its own: a stranger who knows an address can neither use up the tries of the person nor replace the code. A try without the cookie is compared with nothing.

- **Guessing has an end for each address:** 10 codes in a day with 5 tries are 50 guesses against one address in a day, however many browsers and networks somebody has. There are a million codes. (The day of a counter begins with its first code, so 24 hours around the change of two days can have 100.)
- **What stays possible:** a stranger with two or more networks can use up the 10 codes of an address for a day. The person then gets no new code until the next day. More codes would mean more mails that a stranger can send to somebody, and more guesses. Who is signed in stays signed in.

**Mails:** on your own computer they go to the console or to a folder. Real ones need `MAIL=resend`, `RESEND_API_KEY` and `MAIL_FROM` (`.env.example`). A mail is sent once and has 10 seconds. When it fails, the log has only the kind of the error (`mail-http-403`, `mail-timeout`), never the address, the code or the answer of the service. The day of `MAILS_PER_DAY` starts with its first mail, and the day of a mail service often at midnight UTC, so more than one limit can fall into one of its days. To add another service, write its request into `MAIL_SERVICES` in `server/mail.ts`.

**What is stored**

- The e-mail address is in the table `users` only. The public name and the role are in `profiles`.
- Codes, the addresses of codes and the keys of the counters are hashes with the secret of the server. A hash without a key would not help: there are only a million codes.
- No session holds an IP address or the name of a browser.
- No log holds an address: an error is written without its message.
- Two cookies, only for the sign-in: the session for 30 days, and the random text of the browser that asked for a code, for 10 minutes.
- A [connected game](#connect-a-game): its id, the day and the last use, and a hash of its key, until the person or the game ends it, or for 180 days without use. A yes that the game has not taken yet is there for a minute, and goes with the next cleaning.
- A deleted account is gone at once, with its sessions, name, role and connections.
- **Only of a blocked account** that is deleted, a hash of the address stays for one year, so that the person cannot come back at once. A block counts for the whole inbox: `a+1@` and `a@` are one, but an account that is there already has a block of its own. Nobody can read the address from it. A blocked person cannot sign in, so the person who runs the site deletes the account with the command.

**The IP address** is used for the limits only. Without a setting, the address of the connection counts. `CLIENT_IP_HEADER` names a header to trust instead. **Set it only when the hosting writes this header itself and removes one that a visitor sends,** and when nobody can reach the server around the hosting. Else a visitor can choose the address and has no limit. Without the header, with more than one address in it, or with something that is no address, a request shares one counter with all others like it: that is strict, never open. So do not name a header that lists several addresses, such as `X-Forwarded-For` behind two proxies: then all visitors together have the limits of one.

**To prove that the hosting replaces the header:** send one request to a test site, `GET /api/preview` with this header and an address from the documentation range (`192.0.2.77`). The answer is 404. Then look into the table `limits`: there must be no row for that address. Its key is `keyed(ACCOUNTS_SECRET, 'limit', 'previews 192.0.2.77')` (`server/keyed.ts`) with `:3600` behind it. A row for your own address must be there instead (for an IPv6 address two: `previews 2001:db8:1:2::/64` and `previews 2001:db8:1::/48`), and none for `unknown`.

**The hosting:** with the accounts on, `npm run build` also writes `.vercel/output` (`tools/hosting/output.ts`): the site, the headers of `vercel.json`, and the whole server part as one function. With the accounts off, the site stays static, and nothing is written there. A wrong setting stops the build. Set the same settings for the build and for the function.

## Uploads

A signed-in person sends the zip of an object, and it becomes a draft that only they can see. **It is switched off by default,** with a switch of its own (`UPLOADS=on`) that needs the accounts.

**The page** is `my-objects.html`: the own drafts with the space that they use, one draft (`#<id>`) with its 3D view, its versions, a new version and deleting, and the field for a zip. The browser checks the zip first (`src/zip-check.ts`, the same check as on "Make an object"), then the person confirms the points of `server/confirmation.ts`, then it is sent. **The place of a real object:** the author pastes the position that the copy icon of the game gives, with the direction of the front, or the two LV95 numbers that map.geo.admin.ch shows after a right click, and then chooses one of 8 directions. The page reads it (`src/position.ts`), writes `place` and `"real": true` into a copy of the files, and sends that copy as a new version, with the same check and the same confirmation as any zip. **A new zip without a place** takes over the whole place of the newest version, in the same way and before the check; the page says so. A place that does not fit to the new object is left out. With a bucket, the build lets the pages of the site talk to the address of the bucket too (`connect-src`), and to no other.

| Address | What it does |
|---|---|
| `POST /api/uploads` | `{ bytes, sha256, confirmation, object? }`. Gives an address for this one file, for 10 minutes. `object`: a new version of this draft. `confirmation`: the number of the wording that the person confirmed (`server/confirmation.ts`) |
| `POST /api/uploads/check` | `{ id }`. Checks the file that was sent. The answer has the report, and the draft when it is good |
| `GET /api/drafts` | The own drafts, the space that they use, and the limits |
| `GET /api/draft?id=…&version=…` | One version (without `version`: the newest) with an address for each file, for 10 minutes |
| `DELETE /api/draft` | `{ id }`. Deletes the draft with all versions |

**The way of a file.** The browser sends the zip to the storage, never through the server. The server asks for the size before it reads, stops at the size that was announced, and compares the hash. A process of its own then unpacks and checks the zip with the check of the engine, with a limit for time and memory, without the settings of the server, without the right to write, and with the right to read its own code only (`server/inspect.ts`). A good one is written to `drafts/<object>/<version>/`, and the zip is deleted. A version never changes.

**What cannot happen**

- Nobody sees a draft of somebody else, except with [a link](#see-a-draft-in-a-game) that the author or a moderator switched on: the answer is the same as for one that does not exist.
- The server chooses the names in the storage, and stores three types of a stranger only: JSON, the model, and "some bytes". The pictures of the gallery are its own. So no file of a stranger becomes a page. The storage must be at another address than the site.
- Requests at the same moment cannot pass a limit together, and zips on their way count.
- No file is forgotten: each one in the storage is in the table `files` or in `removals`, and it is in `removals` before it is written. What the storage does not delete is tried again.
- A slow storage does not stop the site: each request to it has a time limit (20 seconds), and nothing keeps a connection of the database while it waits for one.

**Limits** (`server/limits.ts`): 10 uploads in an hour and 30 in a day for one person, 20 drafts, 200 MB, and 300 uploads a day for all together. An upload can be checked 5 times. When the unpacked files do not fit into the 200 MB, the upload is refused before anything is written.

**All drafts together** have 20 GB (`ALL_DRAFTS`). It counts like the 200 MB of one person: every version that is not approved, also of a blocked account, and each zip that was announced, until it is checked or its time is over. So many people at the same moment cannot pass it together. Then nobody can send an object, and the page says that the workshop is full. Approved versions do not count: a moderator has looked at each, and their authors cannot delete them, so a workshop with many good objects would stop itself. **From 80 % on, the log has a line** (`[uploads] all drafts together use 83 % of 20 GB`), at most once a day, and one more on a day on which an upload was refused. Nothing is deleted by itself: look for accounts that misuse the site, or make the number larger when the storage has the room.

**Known limits**

- Who deletes the account and signs up again starts the count of uploads at 0. The limit for all together still holds. To close this, something of a deleted person would have to stay.
- **Open, before the uploads are switched on:** a bucket may not send `X-Content-Type-Options: nosniff` with its files. The folder on your own computer does. A browser makes no page of the three types, also without this header, and the site is at another address. A second lock would be `response-content-disposition=attachment` in the signed addresses, which the storage code of the engine cannot write yet.

**Cleaning:** each upload also deletes a few files that are over. The rest needs a cleaning every day: with `CRON_SECRET` set, the build tells the hosting to ask `GET /api/clean` once a day with this secret (production only). The address stops before the time limit of the function, and goes on the next day. Without a timer, or for another deployment, run `npm run accounts -- clean`: the same code, with the settings of `.env` (`node --env-file=<file> tools/accounts/main.ts clean` for those of another file). **Go on with it after you switch the uploads off,** and keep the settings of the storage: it also deletes the files of deleted accounts. The command looks into the storage too, and deletes what lies under `waiting/` for more than a day: an upload that arrives very late, after the last deletion of its zip, is in no table. Without a list from the storage it says so and ends with an error.

**The storage** is a folder on your own computer, or a private bucket of its own (`UPLOADS_S3_…` in `.env.example`). Do not use the bucket of the releases: that one is public. The bucket needs a CORS rule for `PUT` and `GET` from the address of the site, with the headers `content-type` and `x-amz-checksum-sha256`. A game that shows drafts needs [one more](#see-a-draft-in-a-game). Its key needs the right to read, write, delete and list, in this bucket only. The daily cleaning also needs the right to list the bucket. A rule of the bucket that deletes everything under `waiting/` after one day is a good extra, but not necessary.

**The database** needs all migrations also while the uploads are off: the page of the account looks into the tables of the objects and the reviews. Run `npm run accounts -- migrate` before you put a new version online.

**A deleted account** takes its drafts and their files with it. Approved versions stay, with a profile without its user. The person chooses: the credits stay as they are, or the author becomes "Anonymous contributor" from the next release on, in `object.json` and in `LICENSE.txt` (`server/anonymous.ts`). For own work the server writes a new `LICENSE.txt` with the short notice of the licence. In a model made from others the file stays byte for byte, except a copyright line whose whole holder is exactly the `author`. So the name can stay there: in another form, in another line, when an author of a source has the same name, or when the text would get longer than a release takes. A name inside of a model stays, too. Releases that exist do not change.

**Tests** of the accounts and the uploads need an empty local Postgres with "test" in its name. They use a schema of their own and delete it.

```sh
TEST_DATABASE_URL=postgresql://localhost/workshop_test npm run check
```

## Review

One moderator decides about a version: a reviewer or a maintainer. **It is switched on and off together with the uploads.**

| State of a version | How it gets there |
|---|---|
| Draft | An upload, or the author takes it back from the review |
| In review | The author sends the newest version. Only one version of an object waits at a time |
| Needs changes, Refused | A moderator, with a text for the author |
| Approved | A moderator. The next object release has it |

- **A decision is for one version and never changes.** It belongs to the hash of all its files (`versionHash` in `server/reviews.ts`), which the moderator's page sends back. A corrected object is a new version with a review of its own; the approved one before stays in the releases until then.
- **Nobody decides about an own object.** One exception: a maintainer, while there is no other maintainer who could.
- Two moderators at the same time: the first one counts, and the second one reads that somebody has decided already.
- The first approval keeps the `id` of the object: later versions must have the same one, and no other object gets it. The page also warns when an object in `objects/` has it.
- The author gets a mail in plain text, as long as the mails of the day last (`mailsToNew` in `server/limits.ts`, so that enough stay for the sign-in). The page "My objects" shows the same.
- **A moderator can get a mail** when somebody sends a version. It is off until the person switches it on, on the page "Your account": "2 objects wait for a review", with a link and without a name. It is one mail in 20 hours at most for each of them, not one for each object. What comes after that mail is not forgotten: the daily cleaning (`/api/clean`) sends the same mail while something waits. When the last mail is less than 20 hours old, it does so on the next day. Without this timer, only the next version that somebody sends brings a mail. A mail counts only what the person may decide, so not the own objects. Who sent the version and who is blocked get none. These mails count in `mailsToNew` too.
- **When a version is in a release,** "My objects" says since when, and the author gets one mail: see [What the authors hear](#what-the-authors-hear).
- Approved versions take no space of the author, and the author cannot delete them. To take one out, see [Withdraw an object](#withdraw-an-object).
- One person can send 10 versions a day.
- **Block the author:** a maintainer can do it on the page of a review, after a second question. It does the same as `npm run accounts -- block`: the person is signed out and cannot sign in, and everything of the person leaves the list of what waits. No decision is written: the state of the versions stays, so they wait again when the account is let in. Under the list of what waits, a maintainer sees the blocked accounts and can let one in again. An account is shown by its public name and the names of objects that were sent for review, never by its address. Contributors and reviewers can be blocked, not a maintainer and not the own account: only the command does that. See also [Reports](#reports).

| Address | What it does |
|---|---|
| `POST /api/draft/review` | `{ id, version }`. Sends the newest version of an own draft |
| `DELETE /api/draft/review` | `{ id }`. Takes it back, as long as nobody has decided |
| `GET /api/reviews` | For moderators: what waits, the oldest first. For a maintainer also the blocked accounts (at most 200). For all others the next ones answer 404, too |
| `GET`, `PUT /api/reviews/mails` | `{ on }`. For moderators: whether they get a mail when an object waits |
| `GET /api/review?id=…` | One version with its files, its report and the decisions about earlier versions. For a maintainer also `block`: the account of the author, for `POST /api/block` |
| `POST /api/review` | `{ id, hash, decision, reason }`. `decision`: `approved`, `needs-changes` or `refused` |

**Not there yet:** a second reviewer, comments and the report of an agent.

### Approved objects in the gallery

With the uploads on, the gallery also shows the approved objects of the accounts, and each has the page `shared-object.html#<id>`. They come from the server when somebody opens the page, so no new build is necessary.

- **The gallery shows what the next `release --accounts` takes** (`server/gallery.ts`): the newest approved version of each object, not the hidden ones, and "Anonymous contributor" where the person wanted it. When `objects/` has the same id, the page shows that one. Only `--without`, withdrawn models and blocked accounts are not known here.
- **Drafts cannot be reached here:** an object is asked by the id that its approval gave it, and the answer has the approved version only. A hidden object answers 404, except to a maintainer, who must be able to look at it.
- **Files:** the model and the text of its licence, as in a release, through addresses that work for 10 minutes. The other files of the author (`source/`) and the `object.json` as it was sent stay private: they can hold a name that the person took back.
- **The picture** (`server/pictures.ts`): the server draws it after the approval, with the code of the build, from the model that was approved. No browser sends one. It runs in a process of its own, like the check of a zip, with 10 seconds and little memory, and the server keeps the result only when it is a PNG of the right size. The largest object of the standard needs about 1 second and 175 MB. The approval does not wait for it: without a picture the card has a text. The daily cleaning tries up to 3 missing ones again while the uploads are on, and `npm run accounts -- pictures` all of them. A hidden object gives no address of its picture; one that a browser got before works for 10 minutes at most, like those of the files.

| Address | What it does |
|---|---|
| `GET /api/objects` | For everybody: what a card of the gallery needs, for at most 1000 objects. A server gives the same list for 5 seconds |
| `GET /api/object?id=…` | For everybody: one object with its fields and the addresses of its files |
| `GET /api/object/licence?id=…` | For everybody: the text of its licence without the name, only of an author who deleted the account and did not want the name to stay |

## See a draft in a game

A private link with which a game shows one version at its real place, before it is approved. **It is switched on and off together with the uploads.** A game can read it: [what a game does](#what-a-game-does).

**On the site:** "See it in the game" is on the page of an own object and on the page of a review. The author switches the link on, copies it, and switches it off. A moderator does the same with the version in review. There is one link for one version: both see the same one, and when one of them switches it off, it is off for all. An object without a place gets none: the page says so.

**The link** is `<site>/api/preview#<key>`. With `GAME_URL` set (an address with https, without a part behind #), the page also has "Open the game", which goes to `<GAME_URL>#preview=<the link, percent-encoded>`.

**The key**

- It has 256 bits and opens this one version, not the other versions and nothing else of the person.
- The database has only a hash of it, and a random text. The server makes the key from this text and `ACCOUNTS_SECRET`, so the page can show the same link again, and a copy of the database opens nothing. With a new `ACCOUNTS_SECRET` all links are over.
- It ends after 14 days (`PREVIEW_SECONDS` in `server/limits.ts`), when somebody switches it off, when the draft or the account is deleted, while the account is blocked or the object is [hidden](#reports), and when the version was refused. The daily cleaning deletes what is over. A link that was not cleaned yet works again when a block or a hiding ends.
- It is behind the #, a part that a browser sends to nobody: it is in no log of a server or proxy and in no `Referer`. The game sends it in the header `Authorization`, never in an address.

### What a game does

1. Take the link from `#preview=` of the own address, or from a field in which the player pastes it. Remove it from the address bar at once (`history.replaceState`). Take only links of workshops that the game knows: the address in it can be anything.
2. Ask `GET <site>/api/preview` with `Authorization: Bearer <key>`, without cookies. The key is the part behind the #.
3. Read the answer. Refuse another `format` or `version`; ignore fields that you do not know.
4. Load `model.glb`, stop at `size`, and compare the size and the SHA-256. Then run the check of the standard. The answer and the files are data of a stranger: show names as text, never as HTML.
5. Show it at `object.place`, marked as a preview. In a game with the engine, that is an [extra object](https://github.com/SwissDriveAuto/swiss-drive-auto/blob/main/viewer/ENGINE.md#extra-objects) with `state: 'preview'` and an `id` of its own.
6. Keep nothing: ask again the next time. The addresses of the files work for `seconds`; after that, ask for new ones.

```json
{
  "format": "ymyr-object-preview",
  "version": 1,
  "state": "in-review",
  "object": { "format": "yourmap-object", "id": "made-up-bench", "place": { "map": "lv95", "at": [2650000, 1200000], "heading": 90 }, "…": "…" },
  "files": {
    "model.glb": { "sha256": "…", "size": 12345, "url": "https://…" },
    "LICENSE.txt": { "sha256": "…", "size": 1070, "url": "https://…" }
  },
  "seconds": 600
}
```

`state` is `draft`, `in-review`, `needs-changes` or `approved`. `object` is the whole `object.json`. `LICENSE.txt` is there only when the object has one; files of `source/` are never there.

| Answer | Meaning |
|---|---|
| 404 | Nothing to show. It is the same for an unknown key, one that is over and one that was switched off |
| 429 | Too many requests. `Retry-After` has the seconds to wait. The limits are 60 an hour for one network (240 for the /48 around an IPv6 one), and with a good key 300 a day for all links of one author and 3000 a day for all together |
| Anything else, or no answer that the page may read | Try again later |

**What the operator sets**

- `GAME_URL`, when there is a game that reads the link. The header of all pages then has a way back to this address, so build the site with it too.
- A CORS rule of the private bucket: `GET` from the address of the game, beside the rule for the site. Name the address of the game, not `*`. The answer of the site itself may be read by every page; no other address of the server allows that.
- In the game: its security policy must allow requests to the site and to the bucket (`connect-src`).

**Known limits:** after the link is switched off, the addresses of files that a game has already still work, for 10 minutes at most. With a folder as storage (on your own computer), a game at another address can read the answer but not the files: the folder sends no CORS headers.

| Address | What it does |
|---|---|
| `GET /api/preview-link?object=…&version=…` | `{ on, link, endsAt, game }`: the link of an own version. A moderator asks with `?review=…` |
| `POST /api/preview-link` | `{ object, version }` or `{ review }`. Switches it on; one that is on stays the same |
| `DELETE /api/preview-link` | The same fields. Switches it off |
| `GET /api/preview` | The public answer |

## Connect a game

A person connects a game with the account once. Then the server of the game can read all own objects of this person, also drafts, and show them to this person on the map. **It is switched off by default,** and it needs the uploads. The contract for people who make games is in [docs/connect-a-game.md](docs/connect-a-game.md).

**What the person sees:** the page `/connect` (`connect.html`, `src/connect.ts`) names the game and the account, says what the game can read, and needs a click each time. "Your account" lists the connected games with the day and the last use, and ends each of them.

**Register a game:** `CONNECT_GAMES` is a JSON list on one line, with at most 20 games. There is no page for it. Build the site again after a change, and set it for the function too.

```json
[{ "id": "example-game", "name": "Example Game", "redirect": "https://game.example.org/workshop/back", "secretHash": "<SHA-256 of the secret, hex>", "enabled": true }]
```

- `redirect` is the one address to which people come back, with https (http only for `localhost`). It must be the same letter by letter in each request.
- `secretHash`: the game makes the secret and gives only its hash (`printf %s '<secret>' | sha256sum`).
- `"enabled": false` stops the game at once: its keys, its secret and its page. The connections stay in the database, and work again when it is switched on. **To end all keys of a game for ever,** for example after a theft at the game, give it another `id`: then everybody connects again.
- The bucket of the uploads needs a CORS rule for `GET` from the address of the game, when the browser of the player loads the files.

**What is built, and why not a library:** `server/connections.ts` (codes and keys), `server/own-objects.ts` (the list) and `server/connect-routes.ts`. It is one way of OAuth 2 and no identity service: there is no address that says who the person is, none that registers games, and none that lists what is possible.

- A code and a key have 256 bits each and are in the database only as hashes with the secret of the server. With a new `ACCOUNTS_SECRET` all connections are over.
- A code works once, for 60 seconds, and only with the game, the address and the proof (PKCE) of its request. A code that comes twice ends the key that came from it.
- There is one key for a person and a game. It reads and can do nothing else. A block and a deletion of the account delete it. Who is let in again connects again.
- A key that nobody uses for 180 days ends. The last use is written once a day only.
- When nothing changed, the answer to a game is a 304 from the database, without the storage. The place of an object is in the table `versions` for that; for an upload from before, the file is read once.
- **The game never gets** the e-mail address, the public name, or the author, sources and licence text of an object, which hold names.
- No log has a code, a key, a secret or an address of a file.

| Address | What it does |
|---|---|
| `GET /api/connect?…` | For the page: `{ game, cancel, person }`, for the request in the address |
| `POST /api/connect` | The fields of the request and `person`, the account that the page showed. The yes: `{ address }`, where the person goes back to |
| `GET /api/connections` | The connected games of the person |
| `DELETE /api/connections` | `{ id }`. Ends one |
| `POST /api/connect/token`, `POST /api/connect/revoke`, `GET /api/connect/objects` | For the server of a game |

**Known limits:** addresses of files that a game has already work on for 10 minutes at most after the end of a connection.

## Reports

Everybody can report an object, also without an account. A maintainer reads the reports on the page `reports.html`, and can hide the object, show it again, and block its author. **It is switched on and off together with the uploads.**

**What "hide" does, and what it does not do**

| | Hide | [Withdraw](#withdraw-an-object) |
|---|---|---|
| Gallery and page of the object | Gone at once, in the browser. The cards of the objects of accounts go within 5 seconds | Gone after the next build without its folder |
| Next release (`publish`, `release --accounts`) | Without it | Without it |
| Releases that exist | Still have it | Its model is deleted |
| A game that has the object already | Does not show it after its next look at `hidden.json`, which the next `publish` writes | Takes it out, because `withdrawn.json` names the model |
| Can be undone | Yes, at once here, and with the next `publish` in the games | No |

So hide first, then look. When nobody may ever get the file again, withdraw it.

- **An object of `objects/`** is a file of the built site. While it is hidden, its page shows nothing, but somebody who knows the address of a file can still load it. Take its folder out with a pull request to end that.
- **`release` without `--accounts`** does not ask the database, so it does not know what is hidden. Once the reports are on, always use `--accounts`.
- Reports alone hide nothing, however many they are: each one waits on the page for a maintainer. Objects that exist come first there (of accounts, and of `objects/` in the build), so reports about invented ids do not push them out of the list.
- **Nothing is deleted.** The tables `reports`, `hidings` and `block_changes` keep every step with its time and who did it. An object that somebody has looked at stays on the page, so it can be hidden again.
- **Block:** the author is signed out and cannot sign in. The approved objects of the person stay in the gallery and in the games that have them, but no new release takes them. Hide them when they must go. When a blocked account is deleted, its approved objects are in the releases again: hide them first. A maintainer cannot be blocked on the page, only with the command.
- **Of a visitor, only the reason and the text are stored.** Who is signed in is stored with the report, until the account is deleted. The network is counted as for the sign-in: a hash with the key of the server, for a day at most.
- Limits: 5 reports in an hour and 10 in a day for one network (four times as many for the /48 around an IPv6 one), and 500 a day for all together. 200 of these are kept for people who are signed in: after 300 without an account, the page asks a visitor to sign in or to come back tomorrow.

| Address | What it does |
|---|---|
| `POST /api/report` | `{ object, reason, words }`, for everybody. `object`: its id. `reason`: a word of `REPORT_REASONS` in `server/reports.ts`; `other` needs words |
| `GET /api/hidden` | For everybody: the ids of the hidden objects. The gallery and the page of an object ask it |
| `GET /api/reports` | For maintainers: each object that was reported or hidden, with its reports. For all others this one and the next two answer 404 |
| `POST /api/reports` | `{ object, action, newest }`. `action`: `hide`, `show` or `close`. `newest`: the last report that the maintainer saw; a later one stays open |
| `POST /api/block` | `{ account, blocked }`. Blocks the author of an object, or lets the person in again |

**Not there yet:** hiding by itself after three reports, a mail to the maintainers, and reports about comments.

## Objects

Each object is a folder `objects/<id>/`. The name of the folder is the `id` in its `object.json`, so no two objects have the same id.

| File | Contents |
|---|---|
| `object.json` | The fields of the [object standard](https://github.com/SwissDriveAuto/swiss-drive-auto/blob/main/docs/make-an-object.md) |
| `model.glb` | The model |
| `LICENSE.txt` | Only when the licence asks for its text |
| `source/` | What made the model. Never run |

Nothing else is in `objects/`. Links are not allowed.

```sh
npm run objects -- check               # all folders
npm run objects -- check park-bench    # one folder; exit code 1 on problems
```

`--json` prints the result as JSON and `--result <file>` writes it. The standard is checked by the engine alone (`tools/objects/check.ts` calls it); this repository adds that everything in `objects/` is a folder with the name of its id, and the few rules of `src/own-rules.ts`.

**The rules of the workshop** (`src/own-rules.ts`) are the same in the browser, for an upload, for a zip from an issue and for `objects/`. An object is refused when its `LICENSE.txt` has more than 64 kB, when the fields of its `object.json` take more than 128 kB in the index of a release (lists in lists grow there), or when its name or author has an e-mail address. It gets a note when its model holds hidden texts with an address, a folder of a computer or the name of an author, or an image with the data of a photo, which can name a place: everybody who loads the model can read them. The note does not stop it, so a moderator must look at it.

`npm run build` checks all folders, stops at a problem, and writes `dist/objects/index.json`, and for each object its page, its pictures, its `model.glb`, `object.json` and `LICENSE.txt`, and `<id>.zip` with the whole folder. The index is never written by hand and never committed. It has `format` `ymyr-object-index`, `version` 1 and the objects sorted by id: `id`, `kind`, `name`, `size`, `author`, `licence`, `sources`, `real`, `place` (when there is one), `files` (bytes of each) and `sha256` (of `model.glb`). `npm run dev` makes the same pages and files anew for each request.

`objects/park-bench/` is the example of the guide, as its script makes it; a test keeps them equal. When the script or the standard changes, run the script of the built `object-guide.md` and unpack its zip into `objects/`.

The models are in Git for now. **When `objects/` passes 500 MB, they move to object storage.** The check and the build say so from 400 MB on.

## Object releases

A release is all approved objects at one moment, as plain files. Everything in `objects/` on `main` is approved, so make a release there. Approved here does not mean live in a game: each game decides what it takes. There is no public release yet.

```sh
npm run objects -- release <folder>              # write a release of objects/ into the folder, after those in it
npm run objects -- release <folder> --accounts   # the same with the approved objects of the accounts
npm run objects -- publish                       # the releases in the object storage: see "Publish the releases"
npm run objects -- compare <from>                # what is new, changed and removed in the newest one
npm run objects -- compare <from> <older> <newer>
npm run objects -- download <from> <folder>      # the newest one, checked; again: only what changed
npm run objects -- download <from> <folder> --country ch --kind bench --object park-bench
npm run objects -- download <from> <folder> --list my-list.json
npm run objects -- download <from> <folder> --release <id>
```

`<from>` is a folder or an address (`https://…`). None of these commands sends anything, except `publish --yes`. No key and no account is needed for a download.

| File | Contents |
|---|---|
| `releases.json` | `ymyr-object-releases`: the releases, oldest first, each with its `id` and the ids of the `new`, `changed` and `removed` objects since the one before. A new release changes it |
| `withdrawn.json` | `ymyr-object-withdrawn`: the models that no release gives any more (see [Withdraw an object](#withdraw-an-object)). Only when there is one |
| `hidden.json` | `ymyr-object-hidden`: the ids of the objects that are [hidden](#reports) at the moment. It changes in both directions. `publish` and `release --accounts` write it |
| `releases/<id>.json` | `ymyr-object-release`: the index. `credits`, `places` (when an object has a place) and `objects`, sorted by id: the fields of their `object.json` without the place, and `files` with `sha256` and `size` of `model.glb` and `LICENSE.txt` |
| `files/<aa>/<sha256>.<ext>` | Every other file, named by its hash: `.glb` a model, `.txt` a licence text or the credits, `.json` the places |
| `.meta/` | Content type and cache time of each file, for the storage code of the engine. A web server does not need it |

- **The id of a release is the SHA-256 of its index**, and the index has the hash of every other file. So a game that keeps the full id can trust what it gets. The same objects always give the same bytes and the same id: no time and no path is in a release.
- **Objects of accounts:** with `--accounts`, the release takes the newest approved version of each object from the database and the storage of `.env`, and puts it beside those of `objects/`. It compares every file with the hash of the approval and runs the check of the standard again; when something is wrong, it writes nothing. It only reads there. The same `id` in `objects/` and in an account is an error, and `--without <id>` leaves out the one of the account. Objects that are [hidden](#reports) are left out, also those of `objects/`, and so are those of an account that is blocked.
- **Old releases stay.** `release` never removes a file, and an index never changes. Only a withdrawn model goes, also from old releases. To stay on a release, or to go back, use `--release <id>`; the folder then ends with that one.
- **Two licences.** `ymyr-object-places` is map data under the ODbL (`id`, `country` when it is known, `place`). The models keep their own licences. So they are separate files.
- **The credits** are plain text to show to players, in UTF-8. The names in it are words of strangers: show it as text, never as HTML.
- **A choice** becomes a release of its own in the folder, with its own credits and places.
- **Nothing is trusted** in a download: every size and hash is compared, and the engine checks each object again. When something is wrong, the command says what, and the folder still ends with the release that it had. An address must be `https://` (`http://` only for this computer) and may not lead to another one.
- `source/` is not in a release.

### Publish the releases

One command brings the releases in the object storage up to what is approved, hidden and withdrawn at this moment. It is made for a timer.

```sh
npm run objects -- publish --test                  # shows what it would do, with the settings of .env.test
npm run objects -- publish --test --yes            # does it
npm run objects -- publish --test --yes --quiet    # for a timer: no word when nothing changed
npm run objects -- publish --production --yes      # with the settings of .env
```

- **It always takes the objects of the accounts,** like `release --accounts`, and leaves out what is hidden, what is withdrawn (also without `--without`) and what is of a blocked account. A note names the last two.
- **A new release only when something changed.** To find that out it asks the database, and reads the three lists of the storage and `objects/`. It reads the files of the approved objects only when something is new, also without `--yes`.
- **First what takes away:** `hidden.json` is written before the release, so it counts also when the release fails. It also writes an empty `withdrawn.json` when there is none: many storages answer 403 and not 404 for a file that does not exist, and a game that cannot read the list takes nothing.
- **Safe to repeat, and safe when two run at once:** the second one changes nothing and ends with 1. The list of the releases is written last. When somebody withdraws an object in the middle of a run, the run stops, and the model does not come back.
- **One bad object of an account does not stop the others.** It is left out when one of its files is missing or is not the approved one, when it does not pass the check any more, or when its id is in `objects/` too (then the one of `objects/` goes on). The release is made without it, and the command names it and ends with 1. See [An object that was left out](#an-object-that-was-left-out). A bad object of `objects/` still stops everything: the check of a pull request finds it first.
- **A storage or a database that does not work stops everything,** and the last release stays: an answer that does not come, an error for a single file, or a private storage that has not one of the files (a wrong or an empty bucket). So no object goes out of the games because the storage was down for a moment.
- **Exit code:** 0 it is done, also when nothing changed; 1 it stopped, or it left out a bad object; 2 the settings are wrong. It is also 1 when the database did not note what is in the release (see below). A timer must tell a person when the code is not 0. Without a change and without a bad object, `--quiet` prints nothing.
- **Settings:** those of the accounts and of the storage of the uploads, which it only reads (in the database it writes the notes for the authors), and the storage of the releases with `S3_ENDPOINT`, `S3_BUCKET`, `S3_PUBLISH_…` (`.env.example`). That one must give single files to everybody without a key, so never use the one of the uploads: the command refuses it. `STORAGE=local` with `LOCAL_STORAGE_DIR` takes a folder on this computer.
- A list has at most 1000 releases. From 900 on, a note says so.

#### What the authors hear

- **After a release is saved,** the command notes in the database, for each version of an account that is in it, the start of the id of the release and the time (`release` and `released_at` in the table `reviews`). Only the first release counts. "My objects" then says "In the objects for the games since" that day.
- **When this fails,** the release stays as it is. The command says so and ends with 1, and the next run notes what is missing. It does so for the releases from before this existed too; their day is then the day of that run.
- **The mail to the author** comes from the server, with the next daily cleaning (`/api/clean`), because the command has no settings for mails. Without this timer there is no mail; the page says the same. Each version gets one, without another try. Versions that were sent and approved before this existed get none.
- The page does not know a [withdrawal](#withdraw-an-object): hide the object too, then its author reads that.

#### An object that was left out

It is not in the new release, so the games lose it when they had it. It does not come back by itself, and nobody but you hears of it. **Each run names it again and ends with 1, until you do one of these:**

| What the command says | What you do |
|---|---|
| A file is not the approved one, or it is missing | Put the file back into the private storage. The table `files` has its name (`key`) and its `sha256`. A model and a text of a licence are also in the storage of the releases, under their hash (`files/<aa>/<sha256>.glb`), when an older release had the object. Without a copy, ask the author to send the object again as a new version, and approve it |
| It does not pass the check any more | The standard has changed. Ask the author for a new version, or make one, and approve it |
| The same id is in `objects/` too | Decide which one stays. Take the folder out of `objects/` with a pull request, or use `--without <id>` for the one of the account. Do not hide it: that counts for the id, so for both |
| Its files are not the version that was approved | Somebody or something changed the database. Look at what happened first, then as for a missing file |

The next run takes a corrected object back by itself. When it must stay out, say so: hide it on the page of the reports, or give `--without <id>` to the timer. Then the code is 0 again. While a bad object waits for you, each run reads the files of all approved objects again, so it takes longer than usual.

### Withdraw an object

Sometimes an object must go, also from old releases. This deletes its `model.glb` for ever and puts the hash on the public list `withdrawn.json`.

```sh
npm run objects -- withdraw <folder> <object id>          # shows what would go, changes nothing
npm run objects -- withdraw <folder> <object id> --yes    # does it
npm run objects -- withdraw <folder> <object id> --file <hash>    # only this version (at least the first 8 signs)
npm run objects -- withdraw --storage <object id>         # in the object storage
```

```json
{ "format": "ymyr-object-withdrawn", "version": 1, "files": [{ "sha256": "…", "objects": ["park-bench"], "date": "2026-01-31", "reason": "removed on request" }] }
```

- `--reason` is `"removed on request"` (default), `"breaks a rule of the workshop"` or `"faulty file"`. The command writes no other text, so that no personal data gets into the list. A reader accepts any text of one line with at most 200 signs, because a later version can have other reasons. Never show it as HTML.
- `--storage` takes the storage and its keys from the environment variables of the [storage code of the engine](https://github.com/SwissDriveAuto/swiss-drive-auto/blob/main/tools/storage/README.md) (`S3_ENDPOINT`, `S3_BUCKET`, `S3_PUBLISH_…`). The command reads no `.env` file. The keys must be allowed to read, write, delete and list: without the right to list, many storages answer 403 and not 404 for a missing file, and the command then stops.
- When two objects have the same model, both lose it. The command names them first.

**What stays.** A release never changes, so the name of the object, its credits, its place and the text of its licence stay readable in old releases. Git history and the copies of others stay too.

**For maintainers, in this order:**

1. Run the command without `--yes` and read what it shows.
2. Run it with `--yes` for every place that has the releases: the folder in which you make them, and the storage. Do not make or upload a release at the same time. Never replace a `withdrawn.json` by a shorter one.
3. Take the object out of `objects/` with a pull request, and build the site again. [Hide](#reports) one of an account, because the gallery does not know what is withdrawn. `publish` leaves it out by itself; for `release --accounts` use `--without <id>`, else it refuses the object. Both know only the exact file: a changed model has another hash.
4. Empty the cache in front of the files, if there is one. The files are sent as `immutable` for a year, so a cache can give a deleted file for a long time.
5. If the storage keeps old versions of files, delete those too. Until then it still has the file.

The command reads all releases, writes the list, reads it back, and only then deletes the files and looks if they are gone. **When it breaks,** it names each file that can still be there and ends with exit code 1. Run the same command again: it finishes, and earlier dates and reasons stay. When a release or the list cannot be read, it changes nothing.

**What a game must do:**

1. Read `withdrawn.json` before it takes a release, also when it stays on an old one. "Not found" (404) means that nothing is withdrawn. After any other error, or when the list is not valid, take nothing new and try again later.
2. Leave out each object whose `model.glb` is on the list, by its `sha256`, not by its id: a new version of the object can be fine.
3. Delete the withdrawn models that it already has, and do not show them. Never keep one as "the version from before".
4. Remember the list and only add to it. Use it only to take away, never to add or replace something: it has no signature.
5. Read `hidden.json` too, and do not show the objects that it names, by their id, also when the release still has them. When an id is not in it any more, the object may be shown again. "Not found" says nothing about any object: leave everything as it is.

`download` does the same: it takes over the list into the folder, deletes the withdrawn models there and says what it left out. Without them the result is a release of its own, as with a choice. The server of the files must answer 404 for a file that does not exist.

### The list file

A choice can be in a file, for the command and later for a game:

```json
{ "format": "ymyr-object-list", "version": 1, "objects": ["park-bench"], "countries": ["ch"], "kinds": ["fountain"] }
```

- An object is taken when one of the three names it. Leave out what you do not need. `"objects": "all"` takes everything and stands alone.
- `countries` has two small letters each. Only a real object with a place has a country (see "The gallery").
- An id that the release does not have is only a note: objects can be removed later.
- At most 1 MB and 10,000 entries for each field. Any other field is an error. **It never holds an address:** where the objects come from is set in the game, or written in the command.
- `src/object-list.ts` reads it (`parseList`) and has no Node imports, so a page or a game can use the same code.

## Objects from an issue

People who do not use Git send a zip with the form "New object" or "Better version of an object" (`.github/ISSUE_TEMPLATE/`). A maintainer takes it over. It needs `git` and `gh`, signed in.

```sh
npm run objects -- from-issue 12          # get, check and prepare; nothing is sent
npm run objects -- from-issue 12 --open   # also push the branch and open the pull request
```

- It reads the open issue, downloads the zip (only a file attached on GitHub), checks it with the engine and compares the form with `object.json`. It never corrects a difference: it warns.
- It makes the branch `object/<id>-<number>` with one commit on the newest `origin/main`. Your checkout stays as it is: no file is written into it.
- Without `--open` it shows what is inside, the warnings and the pull request text. `--open` sends exactly that commit. When the issue, the zip or the object on `main` changed since, it stops and leaves the branch: look, delete the branch yourself and run again.
- When the object does not pass, it prints an answer to paste into the issue.
- Hidden files and names that git or a coding agent obeys (`.gitattributes`, `CLAUDE.md` and so on) are refused, also in `source/`.
- To look at the object: `git worktree add .worktrees/<id> object/<id>-<number>`, then in that folder `git submodule update --init`, `npm ci` and `npm run dev`.

A better version replaces the whole folder: a file that the new zip does not have is removed there (the history keeps it), and the command says which.

## The check of a pull request

| Workflow | When and with what | What it does |
|---|---|---|
| `objects.yml` | On the pull request, also from a fork. No secret, can only read | Takes the code of the base branch and only `objects/` of the pull request, checks the new and changed folders, fails on a problem and keeps the result as a file |
| `objects-comment.yml` | After it, with the code of `main` only. Can write comments | Reads the result file as data of a stranger and writes one comment on the pull request, with how to correct each problem. It updates this comment later |

The comment workflow works only when it is on `main`. A pull request can change `.github/` and so change what its own check says. The comment then warns: look at those changes before you merge. A green check never replaces the look of a person.

**The owner has nothing to set.** The workflows name their own rights and use no secret. GitHub may ask you to approve the first run of a new contributor.

To stop a pull request with a failed check from being merged, add a rule for `main` on GitHub that requires the status check `check` (its build also checks all objects).

## The engine package

The object standard and its check come from [swiss-drive-auto](https://github.com/SwissDriveAuto/swiss-drive-auto), a git submodule in `upstream/` at a fixed commit, installed as the package `your-map-your-rules` (`file:upstream`).

- **After a clone:** `git submodule update --init`, then `npm ci`. The hosting must fetch submodules too.
- **Take a newer engine:** check out the wanted commit of its `main` in `upstream/`, run `npm install`, `npm run check` and `npm run build`, and commit `upstream` with `package-lock.json`. A new kind needs its words in `src/kinds.ts`; the type check says so.
- **Load only what a page needs.** The page "Make an object" loads the check (`your-map-your-rules/tools/object-check`) in a worker, and not the engine or three.js. A test looks at this.
- **three.js** is a package of this repository too, in the version range of the engine. A test compares them: change both together.
- npm installs all packages of the engine too, but only the used parts get into the site.

## Licences

- **Code and texts:** [MIT](LICENSE).
- **Objects:** each object names its own open licence in its `object.json`. New work is CC0 or CC BY 4.0. The MIT licence does not cover the objects.
- **Where an object stands** (its place on the map) is community map data under the [ODbL](https://github.com/SwissDriveAuto/swiss-drive-auto/blob/main/LICENSE-DATA.md).
