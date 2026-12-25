# From an idea to the map

## Three ways to contribute

| Way | For whom | How |
|---|---|---|
| **Chat AI** | You have ChatGPT, Claude or similar, and nothing installed | Copy a prompt from the site. The AI makes a zip. Send it |
| **Own model** | You use Blender or similar | Follow the object standard and send the GLB |
| **Public tools** | You have Swiss Drive Auto installed | Make the object, run the check, send it |

All ways end in the same place, with the same check.

## States

| State | Who sees it | How it gets there |
|---|---|---|
| Draft | The author, and people with the preview link | Upload |
| In review | Everybody who is signed in, marked "not reviewed" | The automatic check passed, and the author asked for a review |
| Approved | Everybody, and it is in the next object release | Two reviewers said yes, or one maintainer |
| Needs changes | As before, with the comments | A reviewer asked for a change |
| Hidden | The author and maintainers | A maintainer, for example after a report |

**What the site can do so far** (switched off by default): one moderator, a reviewer or a maintainer, decides. Only the author and the moderators see an object in review, and who has its [private link](../README.md#see-a-draft-in-a-game) for a game. See [Review](../README.md#review). Everybody can report an object, also without an account (a part of the reports of a day is kept for people who have one), and only a maintainer hides one: reports alone do not hide it, however many they are. See [Reports](../README.md#reports).

A draft stays until its author deletes it. The space for drafts has a limit, for one person and for all together; approved objects do not count. See [Uploads](../README.md#uploads).

In the first stage there are no accounts. A GitHub issue or pull request takes the place of "In review", and a maintainer approves. An object comes in as a pull request with its folder, or with an issue form and its zip, which a maintainer turns into a pull request (see [CONTRIBUTING.md](../CONTRIBUTING.md)).

## Roles

- **Contributor:** everybody with a confirmed e-mail address. Uploads, comments, suggests a new version of any object.
- **Reviewer:** named by a maintainer after about five approved objects. Approves objects of others, never their own.
- **Maintainer:** can overrule, hide, block an account and name reviewers. Blocking a contributor or a reviewer is possible on the page of a review and on the page of the reports, and can be undone. What a blocked person sent does not wait any more.

## Checks

1. **By machine, in seconds:** format, size, triangles, textures, licence. A problem comes with the way to fix it, written so that you can paste it into a chat AI.
2. **By an agent:** pictures from four sides, size and place compared with open data, a look for brands and copies of known models. It writes a report. It advises and does not vote.
3. **By people:** does it look right, and does it belong there?

## Rules for objects

- Only real things that everybody can see from a public place. Invented objects stay in your own map.
- No private houses, no people, no number plates.
- Your own work, or work with an open licence. Nothing from Google Maps, Street View, Google Earth or Google 3D Tiles, also not measured or traced there.
- "Improve this object" makes a new version. All authors stay in the credits.

## After the approval

- The object is in the next [object release](../README.md#object-releases), with its author in the credits. A timer can make it: see [Publish the releases](../README.md#publish-the-releases). An object that is broken by then is left out, and the person who runs the site is told [what to do](../README.md#an-object-that-was-left-out). Each game decides for itself what it takes over, and can stay on an older release.
- For a real object you get an invitation, never a duty: add it to OpenStreetMap if it is missing there, and share the model in the [3D Model Repository](https://3dmr.eu). You do this with your own account. The workshop never uploads for you.
