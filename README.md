# bg-agents-ui

> Inspired by [savvy-progress](https://github.com/johnnyvizz/claude-kit/tree/main/plugins/savvy-progress) by [johnnyvizz](https://github.com/johnnyvizz): this mod brings its progress band, agents panel and pixel crabs to Claude Code's default subagents.

A Claude Code mod that gives the default subagents and background tasks (Explore, Plan, general-purpose, forks, workflow agents...) a live, animated UI.

<img src="docs/band.gif" alt="The band above the prompt as four background agents run: walking crabs and a twinkling dithered bar go from 4 running · 0/4 to a green Done" width="760">

<img src="docs/panel.gif" alt="The Subagents panel as four background agents run and finish: each row has its own walking pixel crab, model, context, tokens and time" width="262" align="right">

- **Band above the prompt**: one pixel crab per agent, walking while it works, and a twinkling dithered progress bar ("2 running · 1/3"). It turns green with "Done" when the batch finishes. `×N` opens the panel, `✕` hides the band. With nothing running, it shrinks to a small `🦀 Subagents` button.
- **Subagents panel**: one row per run with type, model, a background or workflow tag, context fill, tokens and run time. Running rows pulse; finished ones get a check.
- **Random crabs**: each run rolls its own costume (21 of them, each with its own animated prop), accent color and shell color.
- **Session rail rows**: in the desktop app's Background tasks, each subagent shows as `🦀<prop> description  type · ▰▰▱▱▱ tokens · time`.

`savvy-*` agents are left to [savvy-progress](https://github.com/johnnyvizz/claude-kit/tree/main/plugins/savvy-progress), so nothing is drawn twice.

## Opening the panel

- `/bg-agents` opens or closes it.
- `/bg-agents widget` asks the app to open it minimized as a widget (desktop apps that support widgets only).
- The `🦀 Subagents` button above the prompt, or `🦀 Open Subagents panel` in the desktop app's right-click menu.

<br clear="right">

## The crabs

<img src="docs/crab-sheet.svg" alt="All 21 crab costumes walking: astronaut, detective, engineer, chef, racer, pirate, wizard, ninja, robot, painter, DJ, knight, samurai, viking, cowboy, space marine, miner, vampire, alchemist, ghost buddy and plain, with the shell and accent palettes">

Astronaut, detective, engineer, chef, racer, pirate, wizard, ninja, robot, painter, DJ, knight, samurai, viking, cowboy, space marine, miner, vampire, alchemist, ghost buddy and plain. `/bg-agents crabs` opens this sheet in Claude Code; `/bg-agents crabs export` saves it as `crab-sheet.svg` in the session's folder.

## Install

At the prompt of a terminal session:

```
/plugin install bg-agents-ui --marketplace TerryKhok/bg-agents-ui
```

Answer `y` to add the marketplace, then pick a scope.

From a shell:

```
claude plugin install bg-agents-ui --marketplace TerryKhok/bg-agents-ui
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins, Add marketplace with `TerryKhok/bg-agents-ui`, then Add plugin.

## Credits

The pixel crab sprites and the drawing style are adapted from [savvy-progress](https://github.com/johnnyvizz/claude-kit/tree/main/plugins/savvy-progress) by [johnnyvizz](https://github.com/johnnyvizz) (MIT), part of [claude-kit](https://github.com/johnnyvizz/claude-kit). See [LICENSE](LICENSE).
