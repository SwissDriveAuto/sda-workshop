# Contributing

Thank you for helping. Rules for people and coding agents are in [AGENTS.md](AGENTS.md). The most important one: **no personal information is ever committed**.

The [code of conduct](CODE_OF_CONDUCT.md) applies to everybody.

## Send an object

The site has no upload yet, and it is not online yet. Objects come in on GitHub, in one of two ways: [with an issue](#send-an-object-without-git) (no Git needed) or [with a pull request](#send-an-object-with-a-pull-request).

## Wish for an object, or say what needs work

You need no file and no knowledge of 3D. Open the form [Wish for a missing object](https://github.com/SwissDriveAuto/sda-workshop/issues/new?template=wish.yml) or [An object needs work](https://github.com/SwissDriveAuto/sda-workshop/issues/new?template=needs-work.yml). Choose a public object that everybody can see, never a private house, and name open sources. A maintainer looks at each one first. After that it shows on the page "Needs work" of the site, when the site is built the next time.

**To help with one,** pick it on that page. The [issues](https://github.com/SwissDriveAuto/sda-workshop/issues?q=is%3Aissue%20is%3Aopen%20label%3Awish%2Cimprove) also hold those that nobody has looked at yet. Then write a comment that you work on it, and make it as below. A maintainer assigns you, and the page then says that somebody works on it.

A maintainer hides an entry by removing its label `shown` or by closing its issue.

## Send an object without Git

This part is for you if you never used GitHub.

**Words to know.** An *issue* is a page where you tell the project something or send it something. Everybody can read it and answer. A *pull request* is a proposal to change the files of the project. For your object, a maintainer makes it from your issue.

**Your account.** You need a free account: [sign up at GitHub](https://github.com/signup). Your account name is public: it shows on your issue and everything you write there. It does not need to be your real name. The name for the credits can be another one, and it is public too.

**1. Make the object.** You get a zip file.

- The page "Make an object" writes the prompt for your AI and checks the zip. While the site is not online, it runs only on your own computer (`npm run dev`, see the [README](README.md#run-it)).
- Without the page, give your AI the [standard for objects](https://github.com/SwissDriveAuto/swiss-drive-auto/blob/main/docs/make-an-object.md) and ask for a zip with `object.json` and `model.glb` in one folder. (The [guide for AIs](guide/object-guide.md) is complete only on the site: the build fills in its numbers.)

**2. Send it.** Open the form [New object](https://github.com/SwissDriveAuto/sda-workshop/issues/new?template=new-object.yml), or [Better version of an object](https://github.com/SwissDriveAuto/sda-workshop/issues/new?template=better-object.yml). Drag your zip file into the field "Zip of the object", fill in the other fields and press "Create". GitHub takes at most 25 MB.

**3. What happens then.**

- A maintainer runs the check on your zip. This does not happen by itself, so it can take some days.
- When something must be corrected, the maintainer writes it in your issue. You can copy that text into your AI.
- **To send a corrected zip:** edit the first text of your issue (the "…" menu, "Edit"). Remove the old zip link and drag the new zip there. A zip in a comment is not read. Keep the headings of the form.
- When it is right, the maintainer makes a pull request with your object and looks at it. The maintainer decides (see [the workflow](docs/WORKFLOW.md)). When it is merged, your issue closes and the object is in the gallery, with your name for the credits.

**An AI agent can help.** A coding agent on your computer (for example Claude Code or Codex) can make the object, check it and show it to you. The page "Make an object" has a prompt for it (the texts are also in [src/i18n/en.ts](src/i18n/en.ts), the keys that start with `prompt`). You attach the zip and press "Create" yourself. An agent must ask you before it sends anything.

## Send an object with a pull request

For people who know Git, or who want to learn it.

1. Make it, for example on the page "Make an object" (`npm run dev`), and unpack its zip.
2. Fork this repository and put the folder into `objects/`, so that you have `objects/<id>/object.json` and `objects/<id>/model.glb`. The name of the folder is the `id`. You can also do this on the website of GitHub ("Add file", "Upload files").
3. If you work on your computer, run `git submodule update --init`, `npm ci` and `npm run objects -- check <id>`. To see its page, run `npm run dev` and open `/objects/<id>/`.
4. Open the pull request. GitHub checks the folder and writes a comment with how to correct each problem. Push the correction into the same pull request.

One object or one change of an object per pull request is easiest to review. No issue is needed for it. A maintainer looks at it and approves it (see [the workflow](docs/WORKFLOW.md)).

## What else you can do now

You can:

- wish for an object or say that one needs work (see above);
- say in an issue what was difficult when you made an object;
- pick a task from the [board](https://github.com/orgs/SwissDriveAuto/projects/2) (view "Ready to start") and write a comment on it that you work on it;
- read [how objects will be reviewed](docs/WORKFLOW.md) and say in an issue what you would change;
- help with the engine and the maps in [swiss-drive-auto](https://github.com/SwissDriveAuto/swiss-drive-auto).

## Licences

- **Code and texts** that you contribute are released under the [MIT licence](LICENSE).
- **Objects** keep the open licence that you name in their `object.json`: CC0 or CC BY 4.0 for new work. An object made from open work of others follows the licence of that work and names its authors.
- **Where an object stands** is map data under the [ODbL](https://github.com/SwissDriveAuto/swiss-drive-auto/blob/main/LICENSE-DATA.md).

## What you confirm

- The work is your own, or its open licence allows this use, and you name the source.
- Nothing comes from Google Maps, Street View, Google Earth, Google Photorealistic 3D Tiles or another source that forbids it, also not measured there or drawn after it.
- It shows no private house, no person, no face, no number plate and no brand that one can read.
- You know that your account name and what you send are public.

## Pull requests

- One task per pull request, with `Closes #<n>` (objects need no issue). Say what changed and how you tested it.
- `npm run check` and `npm run build` must pass. GitHub runs both on every pull request.
- Conventional Commits with an all-lowercase subject.
- Your commits show the name and e-mail address of your git configuration. Use your GitHub no-reply address if you want to keep yours private.
