# Connect a game with the workshop

For people who make a game that shows objects of the workshop. A player connects the game with their workshop account once. After that, the server of the game can read all own objects of this person, also drafts, so that the author sees them at their places on the map. Nobody else may see them.

It is the usual way of "sign in with another site": the authorization code flow of OAuth 2 ([RFC 6749](https://www.rfc-editor.org/rfc/rfc6749)) with PKCE S256 ([RFC 7636](https://www.rfc-editor.org/rfc/rfc7636)), and only what is below. There is no sign-in with it: the game does not learn who the person is.

For one version, without an account, there is [a link to a draft](../README.md#see-a-draft-in-a-game). For approved objects there are the [object releases](../README.md#object-releases).

In the examples the workshop is `https://workshop.example.org` and the game `https://game.example.org`.

## Before you start

The person who runs the workshop registers the game. Give them:

- an id (`a` to `z`, `0` to `9` and `-`), and the name that players read
- **one** address to come back to, with https. For work on your own computer, `http://localhost:<port>/…` is possible. It must be the same letter by letter each time
- the SHA-256 of the secret of your server, never the secret itself. Make one of random letters and digits, so that nothing in it needs an encoding:

```sh
openssl rand -hex 32                       # the secret: keep it on your server
printf %s '<the secret>' | sha256sum       # what you give
```

## 1. Send the player to the workshop

Your server makes two random texts for the signed-in player and keeps them in the session of this player: `state`, and `code_verifier` (43 to 128 of `A-Z a-z 0-9 - . _ ~`, for example 32 random bytes as base64url). Then open, in the whole window and not in a frame:

```text
https://workshop.example.org/connect
  ?response_type=code
  &client_id=example-game
  &redirect_uri=https%3A%2F%2Fgame.example.org%2Fworkshop%2Fback
  &state=<state>
  &code_challenge=<base64url(sha256(code_verifier)), without =>
  &code_challenge_method=S256
```

`state` has at most 512 characters. The person signs in when necessary, reads what the game gets, and clicks. A click is needed each time, also when the game is connected already.

| The player comes back with | Meaning |
|---|---|
| `?code=…&state=…` | Yes. The code works once, for 60 seconds |
| `?error=access_denied&state=…` | The person clicked "Cancel" |
| (nobody comes back) | The request was not right: unknown game, another address, a missing or wrong field. The workshop shows that on its page and sends nobody to an address |

**Compare `state` first,** with the one in the session of the player who is signed in now. When it is another one or missing, stop: else somebody could connect their account with the game of a stranger. The workshop gives it back as it came, and none when none came. Show and send the code nowhere.

## 2. Change the code into a key

From server to server, at once:

```http
POST /api/connect/token
Authorization: Basic base64(<client_id>:<secret>)
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code&code=…&code_verifier=…&redirect_uri=https%3A%2F%2Fgame.example.org%2Fworkshop%2Fback
```

```json
{ "access_token": "…", "token_type": "Bearer", "scope": "objects:read", "connection": "3b241101-e2bb-4255-8caf-4136c566a962" }
```

`access_token` is the key. `connection` is a random id of this connection, for your logs: it opens nothing and means nothing anywhere else. Nothing about the person is in the answer.

- **Do not send a code twice,** also not after an answer that did not arrive: the second time ends the key that came from it. Let the player start again.
- Keep the key on your server only, encrypted. Never send it to the browser of the player, and never write it into a log.
- There is one key for a person and a game. A new connection ends the key before it.

## 3. Read the objects

```http
GET /api/connect/objects
Authorization: Bearer <key>
If-None-Match: <the ETag of the last answer>
```

`304` without a body: nothing changed. Else:

```json
{
  "format": "ymyr-own-objects",
  "version": 1,
  "objects": [
    {
      "id": "7d444840-9dc0-41d1-b245-5ffdce74fad2",
      "slug": "made-up-bench",
      "version": 3,
      "hash": "…",
      "state": "draft",
      "name": "Made-up bench",
      "kind": "bench",
      "size": { "width": 1.8, "length": 0.6, "height": 0.9 },
      "place": { "map": "lv95", "at": [2650000, 1200000], "heading": 90 },
      "files": { "model.glb": { "sha256": "…", "size": 12345, "url": "https://…" } }
    }
  ],
  "withoutPlace": 2,
  "seconds": 600
}
```

| Field | Meaning |
|---|---|
| `objects` | The newest version of each own object that has a place, the newest first, at most 20. Refused versions, hidden objects and vehicles are not there. When the newest version was refused, the one before it is there |
| `id` | Of the object in the workshop, the same for all its versions |
| `slug` | The `id` in its `object.json`. An approved object has this id in the releases |
| `version`, `hash` | The number of the version, and one hash for all its files. A version never changes |
| `state` | `draft`, `in-review`, `needs-changes` or `approved` |
| `name`, `kind`, `size`, `place` | As in [`object.json`](https://github.com/SwissDriveAuto/swiss-drive-auto/blob/main/docs/make-an-object.md#objectjson). `place` can also have `height`, `replaces` and `clears` |
| `files` | The model, with its SHA-256 (hex), its size in bytes and an address that works without the key |
| `withoutPlace` | How many own objects have no place yet, so that you can tell the author |
| `seconds` | How long the addresses of the files work |

Refuse another `format` or `version`, and ignore fields that you do not know.

- **The author, the sources and the text of the licence are not in the answer:** they hold names of people. An [extra object](https://github.com/SwissDriveAuto/swiss-drive-auto/blob/main/viewer/ENGINE.md#extra-objects) of the engine needs such fields: put neutral ones there. Its `collision` is `"replaced"` when `place` has `replaces`, else `"none"`: a preview stops nobody.
- **When to ask:** when the game comes back to the front, then every 10 seconds for two minutes, then once a minute. Not when nobody looks at the game. Always send the `ETag`: it changes with a new version, a new place, a new state, and an object that comes or goes, not with new addresses of the files.
- **The addresses of the files** end after `seconds`. A 304 brings no new ones: when you need a file again later, ask once without `If-None-Match`. Never keep them or write them into a log.
- **All of it is data of a stranger,** as for [the link to a draft](../README.md#what-a-game-does): stop at `size`, compare the SHA-256, run the check of the standard, and show names as text, never as HTML. Show the objects to this player alone, marked as a preview.
- When the browser of the player loads the files, the storage of the workshop must allow the address of the game (CORS). The person who runs the workshop sets it.

## 4. End it

When the player disconnects in the game, or deletes the account there, give the key back ([RFC 7009](https://www.rfc-editor.org/rfc/rfc7009)):

```http
POST /api/connect/revoke
Authorization: Basic base64(<client_id>:<secret>)
Content-Type: application/x-www-form-urlencoded

token=<key>
```

The answer is `200 {}`, also when the key was over already. When the workshop does not answer, end it on your side at once and tell the workshop later.

The key also ends when the person disconnects the game on the page "Your account", when the account is deleted or blocked (a person who is let in again must connect again), when the game is switched off, and after 180 days without use. Then `GET /api/connect/objects` answers 401: forget the key and the objects, and let the player connect again.

## Errors

The body is `{ "error": "<name>" }`.

| Status | `error` | Where | What to do |
|---|---|---|---|
| 400 | `invalid_request` | token, revoke | A field is missing or there twice, or the body is no form |
| 400 | `unsupported_grant_type` | token | Only `authorization_code` |
| 400 | `invalid_grant` | token | The code is wrong, over or used, or the proof or the address does not fit. The player starts again |
| 401 | `invalid_client` | token, revoke | Wrong id or secret, or the game is switched off |
| 401 | `invalid_token` | objects | The key is over. Forget it |
| 429 | `temporarily_unavailable` | all | Wait for the seconds in `Retry-After` |
| 500 | `server_error` | all | Try again later. Keep the key |
| 404 | (another body) | all | This workshop has no connections with games |

**Limits:** a key can read 60 times in a minute and 1200 times in an hour. A network can ask `token` and `revoke` 600 times in an hour together, with 20 wrong secrets, and try 600 keys that open nothing.
