# ymyr-workshop

The workshop of [Your Map, Your Rules](https://github.com/firepol-ai/your-map-your-rules): the place where people share 3D objects for the map, review them and improve each other's work. A fountain, a bench, a church tower: made with Blender, with a coding agent, or with only a chat AI.

**State: planning.** The site has a start page and the page "Make an object", and it is not online yet. The work is in the [milestones](https://github.com/firepol-ai/ymyr-workshop/milestones), on the [board](https://github.com/users/firepol-ai/projects/3) and in the [issues](https://github.com/firepol-ai/ymyr-workshop/issues). How to help is in [CONTRIBUTING.md](CONTRIBUTING.md).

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
git submodule update --init   # the engine, in upstream/
npm ci
npm run dev      # the site, for work on it
npm run check    # types and tests
npm run build    # the built site, in dist/
```

The tests build the example of the guide with `python3`. Without Python they skip it on your computer, but never on GitHub.

## Make an object with an AI

| Address | What it is |
|---|---|
| `/make-an-object.html` | For people: writes the prompt for a chat AI or a coding agent, and checks the finished zip. The file never leaves the browser |
| `/object-guide.md` | For AIs: the whole standard, a script that builds a model, and the sources. Enough on its own |
| `/llms.txt` | The short list of links for AIs ([llmstxt.org](https://llmstxt.org)) |

The guide is written in `guide/`: `object-guide.md` is the text and `make.py` the example in it. The build fills the places in `{{ }}` with the numbers, kinds and licences of the engine's standard (`src/guide.ts`). Never write such a number by hand.

## The engine package

The object standard and its check come from [your-map-your-rules](https://github.com/firepol-ai/your-map-your-rules), a git submodule in `upstream/` at a fixed commit, installed as the package `your-map-your-rules` (`file:upstream`).

- **After a clone:** `git submodule update --init`, then `npm ci`. The hosting must fetch submodules too.
- **Take a newer engine:** check out the wanted commit of its `main` in `upstream/`, run `npm install`, `npm run check` and `npm run build`, and commit `upstream` with `package-lock.json`. A new kind needs its words in `src/kinds.ts`; the type check says so.
- **Load only what a page needs.** The page "Make an object" loads the check (`your-map-your-rules/tools/object-check`) in a worker, and not the engine or three.js. A test looks at this.
- npm installs all packages of the engine too, but only the used parts get into the site.

## Hosting (for the owner)

The repository is ready for Vercel. Nothing is deployed and no account is connected.

1. In Vercel, add a new project and import this repository. Make it its own project, not a part of another one.
2. Keep the settings from `vercel.json`: install `npm ci`, build `npm run build`, output folder `dist`. Set the Node.js version to 24.x. No environment variables are needed.
3. Choose the address: the free `*.vercel.app` name of the project, or an own domain (Settings, Domains).
4. After the first deployment, open the page and look at the response headers: the security policy must be there. Check a zip on the page "Make an object", and open `/object-guide.md`.
5. Check the terms of the plan: a free plan may forbid commercial use. The site has no ads and sells nothing.

To stop a pull request with a failed check from being merged, add a rule for `main` on GitHub that requires the status check `check`.

## Licences

- **Code and texts:** [MIT](LICENSE).
- **Objects:** each object names its own open licence in its `object.json`. New work is CC0 or CC BY 4.0. The MIT licence does not cover the objects.
- **Where an object stands** (its place on the map) is community map data under the [ODbL](https://github.com/firepol-ai/your-map-your-rules/blob/main/LICENSE-DATA.md).
