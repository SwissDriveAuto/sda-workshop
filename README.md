# ymyr-workshop

The workshop of [Your Map, Your Rules](https://github.com/firepol-ai/your-map-your-rules): the place where people share 3D objects for the map, review them and improve each other's work. A fountain, a bench, a church tower: made with Blender, with a coding agent, or with only a chat AI.

**State: planning.** There is no site yet. The work is in the [milestones](https://github.com/firepol-ai/ymyr-workshop/milestones), on the [board](https://github.com/users/firepol-ai/projects/3) and in the [issues](https://github.com/firepol-ai/ymyr-workshop/issues). How to help is in [CONTRIBUTING.md](CONTRIBUTING.md).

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

## Licences

- **Code and texts:** [MIT](LICENSE).
- **Objects:** each object names its own open licence in its `object.json`. New work is CC0 or CC BY 4.0. The MIT licence does not cover the objects.
- **Where an object stands** (its place on the map) is community map data under the [ODbL](https://github.com/firepol-ai/your-map-your-rules/blob/main/LICENSE-DATA.md).
