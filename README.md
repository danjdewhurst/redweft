# Redweft

**An agent-first web framework for [Blood](https://github.com/anomalyco/blood).**

Give a coding agent a small issue tracker and ask it to add a filter for closed issues. Can it find the route, see which inputs it accepts, change the handler and prove the behaviour without starting a server? Can you review the result in a small diff?

That is the first test for Redweft.

**Status** — Planning. There is no installable package or CLI yet. The first prototype will target Blood 0.0.25.

## Two ways to use Redweft

1. **Build an application.** A developer or coding agent can inspect routes, trace a failure to its source and run requests against local fixtures. The framework should work offline with no model or account.
2. **Use an application.** Later, an application owner can choose which actions an agent may discover and call. Each action runs with the caller's permissions.

The first application will be an issue tracker. We'll use it to decide which parts of the workflow belong in the framework and which Blood already handles well.

Read the [roadmap](ROADMAP.md) for the experiments and release criteria. See [AGENTS.md](AGENTS.md) for how to work here.

## Licence

[MIT](LICENSE) © 2026 Daniel Dewhurst
