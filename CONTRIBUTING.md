# Contributing

Thank you for helping. Rules for people and coding agents are in [AGENTS.md](AGENTS.md). The most important one: **no personal information is ever committed**.

## Send an object

The site has no upload yet. Send an object with a pull request:

1. Make it, for example on the page "Make an object" (`npm run dev`), and unpack its zip.
2. Fork this repository and put the folder into `objects/`, so that you have `objects/<id>/object.json` and `objects/<id>/model.glb`. The name of the folder is the `id`. You can also do this on the website of GitHub ("Add file", "Upload files").
3. If you work on your computer, run `git submodule update --init`, `npm ci` and `npm run objects -- check <id>`. To see its page, run `npm run dev` and open `/objects/<id>/`.
4. Open the pull request. GitHub checks the folder and writes a comment with how to correct each problem. Push the correction into the same pull request.

One object or one change of an object per pull request is easiest to review. No issue is needed for it. A maintainer looks at it and approves it (see [the workflow](docs/WORKFLOW.md)).

## What else you can do now

You can:

- say in an issue what was difficult when you made an object;
- pick a task from the [board](https://github.com/users/firepol-ai/projects/3) (view "Ready to start") and write a comment on it that you work on it;
- read [how objects will be reviewed](docs/WORKFLOW.md) and say in an issue what you would change;
- help with the engine and the maps in [your-map-your-rules](https://github.com/firepol-ai/your-map-your-rules).

## Licences

- **Code and texts** that you contribute are released under the [MIT licence](LICENSE).
- **Objects** keep the open licence that you name in their `object.json`: CC0 or CC BY 4.0 for new work. An object made from open work of others follows the licence of that work and names its authors.
- **Where an object stands** is map data under the [ODbL](https://github.com/firepol-ai/your-map-your-rules/blob/main/LICENSE-DATA.md).

## What you confirm

- The work is your own, or its open licence allows this use, and you name the source.
- Nothing comes from Google Street View, Google Photorealistic 3D Tiles or another source that forbids it, also not as a drawing made from it.
- It shows no private house, no person and no number plate.

## Pull requests

- One task per pull request, with `Closes #<n>` (objects need no issue). Say what changed and how you tested it.
- `npm run check` and `npm run build` must pass. GitHub runs both on every pull request.
- Conventional Commits with an all-lowercase subject.
- Your commits show the name and e-mail address of your git configuration. Use your GitHub no-reply address if you want to keep yours private.
