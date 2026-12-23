# ymyr-workshop

The workshop of [Your Map, Your Rules](https://github.com/firepol-ai/your-map-your-rules): the place where people share 3D objects for the map, review them and improve each other's work. A fountain, a bench, a church tower: made with Blender, with a coding agent, or with only a chat AI.

**State: planning.** The site has a start page and the page "Make an object", and it is not online yet. Objects are in the folder `objects/` and come in by pull request. The work is in the [milestones](https://github.com/firepol-ai/ymyr-workshop/milestones), on the [board](https://github.com/users/firepol-ai/projects/3) and in the [issues](https://github.com/firepol-ai/ymyr-workshop/issues). How to help is in [CONTRIBUTING.md](CONTRIBUTING.md).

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

## Objects

Each object is a folder `objects/<id>/`. The name of the folder is the `id` in its `object.json`, so no two objects have the same id.

| File | Contents |
|---|---|
| `object.json` | The fields of the [object standard](https://github.com/firepol-ai/your-map-your-rules/blob/main/docs/make-an-object.md) |
| `model.glb` | The model |
| `LICENSE.txt` | Only when the licence asks for its text |
| `source/` | What made the model. Never run |

Nothing else is in `objects/`. Links are not allowed.

```sh
npm run objects -- check               # all folders
npm run objects -- check park-bench    # one folder; exit code 1 on problems
```

`--json` prints the result as JSON and `--result <file>` writes it. The standard is checked by the engine alone (`tools/objects/check.ts` calls it); this repository only adds that everything in `objects/` is a folder with the name of its id.

`npm run build` checks all folders, stops at a problem, and writes `dist/objects/index.json` with `model.glb`, `object.json` and `LICENSE.txt` of each object. The index is never written by hand and never committed. It has `format` `ymyr-object-index`, `version` 1 and the objects sorted by id: `id`, `kind`, `name`, `size`, `author`, `licence`, `sources`, `real`, `place` (when there is one), `files` (bytes of each) and `sha256` (of `model.glb`). `npm run dev` does not serve these files.

`objects/park-bench/` is the example of the guide, as its script makes it; a test keeps them equal. When the script or the standard changes, run the script of the built `object-guide.md` and unpack its zip into `objects/`.

The models are in Git for now. **When `objects/` passes 500 MB, they move to object storage.** The check and the build say so from 400 MB on.

## The check of a pull request

| Workflow | When and with what | What it does |
|---|---|---|
| `objects.yml` | On the pull request, also from a fork. No secret, can only read | Takes the code of the base branch and only `objects/` of the pull request, checks the new and changed folders, fails on a problem and keeps the result as a file |
| `objects-comment.yml` | After it, with the code of `main` only. Can write comments | Reads the result file as data of a stranger and writes one comment on the pull request, with how to correct each problem. It updates this comment later |

The comment workflow works only when it is on `main`. A pull request can change `.github/` and so change what its own check says. The comment then warns: look at those changes before you merge. A green check never replaces the look of a person.

**The owner has nothing to set.** The workflows name their own rights and use no secret. GitHub may ask you to approve the first run of a new contributor.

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

To stop a pull request with a failed check from being merged, add a rule for `main` on GitHub that requires the status check `check` (its build also checks all objects).

## Licences

- **Code and texts:** [MIT](LICENSE).
- **Objects:** each object names its own open licence in its `object.json`. New work is CC0 or CC BY 4.0. The MIT licence does not cover the objects.
- **Where an object stands** (its place on the map) is community map data under the [ODbL](https://github.com/firepol-ai/your-map-your-rules/blob/main/LICENSE-DATA.md).
