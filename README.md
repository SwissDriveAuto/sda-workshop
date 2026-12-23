# ymyr-workshop

The workshop of [Your Map, Your Rules](https://github.com/firepol-ai/your-map-your-rules): the place where people share 3D objects for the map, review them and improve each other's work. A fountain, a bench, a church tower: made with Blender, with a coding agent, or with only a chat AI.

**State: planning.** The site is only a start page and it is not online yet. The work is in the [milestones](https://github.com/firepol-ai/ymyr-workshop/milestones), on the [board](https://github.com/users/firepol-ai/projects/3) and in the [issues](https://github.com/firepol-ai/ymyr-workshop/issues). How to help is in [CONTRIBUTING.md](CONTRIBUTING.md).

## What it will do

1. **Gallery** (no account, no database): see the objects in 3D, find what needs work, copy a prompt for your AI, contribute through GitHub.
2. **Upload and review**: accounts, upload on the site, comments, approval by the community.
3. **Connected to the games**: see your object in your own map before it is approved.

How an object gets from an idea into the map is in [docs/WORKFLOW.md](docs/WORKFLOW.md).

## How it fits together

| Project | Job |
|---|---|
| [your-map-your-rules](https://github.com/firepol-ai/your-map-your-rules) | The engine and the map tools. Also the object standard and the check that decides if a file is valid |
| ymyr-workshop (here) | The site, the objects and their review. Publishes approved objects as an object release |
| Any game or app built on the engine | Takes an object release and decides for itself what goes live |

## Run it

With Node 24.2 or newer:

```sh
npm ci
npm run dev      # the site, for work on it
npm run check    # types and tests
npm run build    # the built site, in dist/
```

## The engine package

The site does not use the engine yet, so it is not part of this repository yet. The first task that needs it ([#5](https://github.com/firepol-ai/ymyr-workshop/issues/5)) adds it as other hosts do, as a git submodule at a fixed commit:

1. `git submodule add https://github.com/firepol-ai/your-map-your-rules upstream`, then check out the wanted commit in `upstream/` and commit that.
2. Add it to the dependencies in `package.json`: `"your-map-your-rules": "file:upstream"`.
3. Add `submodules: true` to the checkout step in `.github/workflows/check.yml`, and make sure that the hosting fetches submodules too.
4. Load only the parts that a page needs. The start page does not load the whole engine.

## Hosting (for the owner)

The repository is ready for Vercel. Nothing is deployed and no account is connected.

1. In Vercel, add a new project and import this repository. Make it its own project, not a part of another one.
2. Keep the settings from `vercel.json`: install `npm ci`, build `npm run build`, output folder `dist`. Set the Node.js version to 24.x. No environment variables are needed.
3. Choose the address: the free `*.vercel.app` name of the project, or an own domain (Settings, Domains).
4. After the first deployment, open the page and look at the response headers: the security policy must be there.
5. Check the terms of the plan: a free plan may forbid commercial use. The site has no ads and sells nothing.

To stop a pull request with a failed check from being merged, add a rule for `main` on GitHub that requires the status check `check`.

## Licences

- **Code and texts:** [MIT](LICENSE).
- **Objects:** each object names its own open licence in its `object.json`. New work is CC0 or CC BY 4.0. The MIT licence does not cover the objects.
- **Where an object stands** (its place on the map) is community map data under the [ODbL](https://github.com/firepol-ai/your-map-your-rules/blob/main/LICENSE-DATA.md).
