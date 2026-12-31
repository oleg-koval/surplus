# Surplus

[![npm version](https://img.shields.io/npm/v/surplus-cli)](https://www.npmjs.com/package/surplus-cli)
[![CI](https://img.shields.io/github/actions/workflow/status/oleg-koval/surplus/ci.yml?branch=main&label=CI)](https://github.com/oleg-koval/surplus/actions/workflows/ci.yml)
[![npm downloads](https://img.shields.io/npm/dm/surplus-cli)](https://www.npmjs.com/package/surplus-cli)
[![node](https://img.shields.io/node/v/surplus-cli)](https://nodejs.org)
[![license](https://img.shields.io/github/license/oleg-koval/surplus)](LICENSE)

Surplus watches the included usage windows exposed by Claude Code and Codex CLI. When your usage pace says part of the weekly allowance would otherwise go unused, it can start a new interactive session with a model or reasoning level you choose. It also supports Hermes Agent and Pi when configured for a Claude or Codex subscription.

![Terminal output of surplus demo: a premium decision for Opus with 40% weekly remaining and the reason, on pace to leave about 25% unused at reset](docs/surplus-demo.png)

`surplus demo` prints sample data and never queries your account. `surplus status` prints the same decision and reason for your real usage.

## Install

Requires POSIX Node.js 22.21+ or 24.10+, plus at least one supported CLI. POSIX wrappers use stable `process.execve` for provider launches, preserving the provider PID, terminal signals, and job control. Automatic model selection remains limited to fully interactive terminals. Windows integration is unsupported; shell installation supports zsh and bash.

Codex usage and model discovery were verified with Codex CLI 0.160.1 and 0.162.0 and their app-server protocol. Older Codex clients that do not expose the required protocol fields keep their normal settings.

```sh
npm install --global surplus-cli
surplus install
```

To install from source instead, build a package and install that. Do not use `npm install --global github:oleg-koval/surplus`: npm runs a git dependency's `prepare` step in global mode without dev dependencies, so the build fails with `tsup: command not found`.

```sh
git clone https://github.com/oleg-koval/surplus.git
cd surplus
npm ci
npm install --global "./$(npm pack --silent | tail -n 1)"
surplus install
```

Open a new terminal. Then use `claude`, `codex`, `hermes`, or `pi` as usual. Surplus installs small managed wrappers ahead of the original commands. It also chains Claude Code's existing command statusline so future usage readings are cached, and it adds a session-start hook to Claude Code and Codex (see [Notices](#notices-and-features)). Run `surplus uninstall` to restore the prior statusline and remove Surplus-owned shell entries, wrappers and hooks.

Surplus honors Claude Code's `CLAUDE_CONFIG_DIR` when reading or updating `settings.json`. Its statusline backup is bound to that exact settings path, so use the same `CLAUDE_CONFIG_DIR` value when uninstalling; Surplus refuses to restore a backup into a different profile.

For zsh, install uses the effective `$ZDOTDIR/.zshrc` (including a value assigned in `.zshenv`). Uninstall checks the current ZDOTDIR and HOME startup files; if you change ZDOTDIR after installing, set it to the original directory when uninstalling.

Each CLI invocation, wrapper launch, and hook checks whether an automatic update is due. For npm global installations, Surplus checks npm's `latest` release in the background at most once every six hours and installs a newer stable version into the same Node prefix. Concurrent invocations share one cooldown. Source checkouts stay unchanged, and newer installed versions are never downgraded.

Update checks and installs print nothing and do not wait for network requests before running your command. A failed attempt also starts the six-hour cooldown. Surplus records `lastCheckedAt`, the last successful `lastUpdatedAt`, and the outcome in `auto-update.json` in its state directory. Set `SURPLUS_AUTO_UPDATE=0` to disable automatic updates. Surplus uses npm's configured registry, disables install scripts, and leaves provider configuration and hooks in place.

The first Claude session after install only seeds its local reading after Claude returns rate-limit data. Surplus needs that reading before it can make an automatic choice. Codex usage is read live from Codex's local app-server. Surplus resolves the original Codex executable before probing, skipping its own wrappers. When `PATH` is unset on POSIX, it searches `/usr/bin:/bin`, matching Node's default executable lookup.

To install command wrappers without changing Claude's statusline, use `surplus install --no-claude-capture`. Claude automatic selection then remains unavailable until a captured sample exists. To skip the Claude Code and Codex hooks, use `surplus install --no-hooks`.

## What it does

At each new interactive launch, Surplus checks the provider's weekly window and actual reset time, telemetry age, included-usage availability, and your configured reserves. Claude and Codex sessions use the five-hour window when the provider reports it. Codex can use weekly-only data only when its app-server reports exactly one weekly window and explicitly confirms included usage is allowed. By default the policy is pace-based. It takes your average burn rate this week (and your last 24 hours, when Surplus has at least two hours of samples) and projects how much allowance would be left unused at the reset if premium usage burns faster (1.5x for Claude, 1.3x for Codex; these are assumptions you can change). It goes premium when the projection leaves at least the 5% reserve plus a 10% margin unused. The existing guards still apply: at least 25% weekly allowance left, the reserve plus expected usage budget covered, and, where a five-hour window is present, at least 25% remaining there. A 5% hysteresis band avoids flipping decisions between consecutive launches. In the first 24 hours of a window there is too little data, so Surplus uses the older rule: premium only during the final 48 hours of the weekly window. You can keep that older rule everywhere by setting `"strategy": "near-reset"` for a provider in the config file. Other pace knobs in the provider config are `premiumBurnMultiplier`, `paceMarginPercent` and `minPaceElapsedMinutes`. A Claude-only knob, `premiumLaunchDebitPercent`, is described under Important limits.
You can reserve more allowance for a heavier remainder of the current week with a reset-scoped forecast. For example, `surplus forecast claude 20` tells Surplus to budget 20% expected usage before the current reset. Surplus takes the safer maximum of that forecast and the configured `expectedUsageUntilResetPercent` baseline, so a forecast cannot weaken the normal guard. Forecasts are local, provider-specific, Claude-account-bound, and automatically ignored after the reset window or account changes; Surplus does not inspect prompts, repositories, or task text.

For a persistent cushion across weeks, set the reserve with `surplus configure claude --reserve 20` (or `codex`). This changes the existing 5% default reserve; it does not change the separate expected-usage budget or the 25% weekly floor. `surplus status claude|codex` shows the effective weekly guard: the higher of that floor and reserve plus expected usage. With pace routing and enough history, it also shows the projected-unused guard, which adds the pace margin to the reserve. A matching forecast raises the expected-usage budget for its reset window; it does not change the persistent reserve.

Claude's default premium target is `opus`; outside a premium window, Surplus passes the original command through unchanged, including your normal model choice. Codex keeps the model selected by the user's effective Codex config and raises reasoning effort to `high` only when Codex's live model catalog confirms that effort for that exact model. Set a specific Codex premium model once with `surplus configure codex --premium MODEL` if you want model selection as well.

Hermes reads its own `hermes usage --json` account limits for the configured Anthropic or OpenAI Codex subscription. Configure a premium model before Hermes routing can start. Pi reads its `defaultProvider` from `~/.pi/agent/settings.json` (or `PI_CODING_AGENT_DIR`) and uses the corresponding Surplus Claude or Codex quota reader. Configure a separate premium model for each Pi subscription you use. Pi must report OAuth authentication through `pi auth check --json`, and it must be signed in to the **same account** as the matching Claude Code or Codex CLI; Surplus cannot establish account identity across the two clients. Hermes and Pi route only a fresh, fully interactive launch with no options (`hermes chat` also qualifies); other invocations pass through. A Pi project `.pi/settings.json` can override the default after a trust prompt, so Surplus leaves that project's Pi launch unchanged.

Explicit model or effort flags, config/profile overrides, resumed sessions, background sessions, cloud sessions, noninteractive output, API-key or third-party Claude billing, and provider utility commands pass through unchanged. Surplus never edits the provider's model settings and never makes a model call to measure usage.

## Notices and features

Surplus can tell you about a premium window from inside the session, which also covers IDE and desktop sessions that did not start through the wrapper. Each feature has a setting:

| Setting | Default | What it does |
| --- | --- | --- |
| `--session-notice` | on | When a session starts, prints one `surplus:` line only if a premium window is open (including the projected unused allowance when pace routing selected it, with a `/model` hint, `starting on ...` for wrapper-routed sessions, or `(active)` if the session is already on it) or if you are on pace to run out before the reset. Silent otherwise. |
| `--prompt-nudge` | off | On each prompt, speaks only when the state changed since it last told that session. It never switches the model for you. |
| `--statusline-segment` | off | Adds `⚡ opus 41% 1.8d` (premium open) and/or `⚠ pace` (on pace to run out) to the first line of the Claude Code statusline. |

```sh
surplus configure features --session-notice on --prompt-nudge on --statusline-segment on
```

Changing a setting re-syncs the hooks: Surplus adds its own entry to `hooks.SessionStart` / `hooks.UserPromptSubmit` in Claude Code's `settings.json` (honouring `CLAUDE_CONFIG_DIR`) and Codex's `$CODEX_HOME/hooks.json` (default `~/.codex/hooks.json`). Other hooks in those files are left as they are, and `surplus uninstall` removes only Surplus's entries. A hook never blocks a session: it exits 0 within about three seconds and prints nothing on any failure. The hook command stores the absolute `node` and Surplus paths at install time, so re-run `surplus install` after upgrading Node or moving Surplus.

Codex may ask you to review/trust the new hook on first start. Codex 0.160 labels new hooks "New hook - review required" and says hooks that need review cannot run until reviewed; Surplus does not write that trust entry for you.

## Commands

```sh
surplus --version                    # installed package version; -v also works
surplus status claude                 # latest captured sample and policy decision
surplus status codex                  # fresh read-only Codex usage and decision
surplus forecast claude 20            # matters only while premium is already active; use 30 to tighten the normal floor
surplus forecast claude status        # inspect the saved forecast
surplus forecast claude clear         # remove the reset-scoped forecast
surplus configure claude --reserve 20  # persistent weekly reserve, 0..100%
surplus configure claude --premium opus
surplus configure codex --premium MODEL --effort high
surplus configure hermes --premium MODEL --effort high
surplus configure pi --source claude --premium CLAUDE_MODEL
surplus configure pi --source codex --premium CODEX_MODEL --effort high
surplus status hermes                 # Hermes's live account limits and decision
surplus status pi                     # Pi's configured subscription and decision
surplus configure features --session-notice on|off --prompt-nudge on|off --statusline-segment on|off
surplus demo                          # deterministic sample, no account access
surplus uninstall
```

Provider configuration lives in `${XDG_CONFIG_HOME:-~/.config}/surplus/config.json`; Hermes and Pi targets live in `integrations.json` in the same directory so older Surplus versions cannot erase them. Local usage, a short usage history (current window only, at most 300 samples per provider), reset-scoped workload forecasts, per-session notice memory, account identity hashes, and policy state live under `${XDG_STATE_HOME:-~/.local/state}/surplus`. Files are private to your account. Surplus sends no analytics or usage events; Codex's app-server fetches usage metadata through its normal provider connection.

## Important limits

Provider usage windows are shared allowance signals, not a promise that a particular model has a separate premium bucket. Surplus uses Claude's documented five-hour and seven-day subscription rate limits, Codex's app-server windows and `ordinaryUsageAllowed` result, or Hermes's documented account-limit JSON for Anthropic and OpenAI Codex. Pi uses the matching Claude or Codex reader only after you configure that source. Missing, stale, malformed, or disallowed data selects the provider's normal defaults. Hermes and Pi do not receive the Claude/Codex in-session hooks, workload forecasts, or separate history yet.

Claude usage is a cached statusline reading, so several launches before the next reading would all see the same number. To limit that burst overshoot, each Claude launch that Surplus routes to the premium model holds back an estimated 1% of the weekly allowance for later launches on the same cached reading. The held-back amount lowers the remaining allowance and the projected unused allowance once; it is not treated as a burn rate. It is reserved when the launch is decided, so concurrent launches count each other, and it is given back if the provider fails to start. Pi sessions routed from a Claude source use the same debit. The debit is only an estimate. It is dropped as soon as a newer reading, a new reset window, or a different Claude account appears. Change the amount with `premiumLaunchDebitPercent` (0 to 100) in the Claude provider config; `0` disables it. Launches with explicit model overrides and non-interactive launches are not debited, and Codex is read live so it is unaffected.

Surplus cannot prevent charges from paid-overage settings already enabled in a provider account. It does not change billing settings. Codex model discovery describes supported models and reasoning options; it does not reliably label which model is “premium,” so Surplus does not infer a model ranking. A configured premium model is your choice. If Codex does not report a valid weekly window or does not confirm included usage, Surplus keeps the normal settings. A present but malformed short window also disables automatic selection.

Claude's reading is the last sample that a running Claude session's statusline saved, and a new launch accepts that sample for up to 120 minutes. Several sessions started before the next refresh would see the same number, so Surplus holds back a small estimated debit per premium launch (see above); the estimate is rough and the launches can still together use more than one check would allow. The recent-burn history also gains Claude samples only while a statusline is running. While the most recent launch in that reset window went premium, the 5-point hysteresis band relaxes the floors, so a burst of launches is checked against looser limits; the first default launch ends the relaxation. Codex is different: Surplus reads it from the Codex app-server at each launch (accepted for up to 5 minutes), so each launch sees the usage the provider has already reported. That is not a promise Codex cannot overshoot. `surplus forecast claude 20` keeps premium off unless at least the reserve plus 20% of the weekly allowance is left, which with the defaults holds the floor at 25% instead of 20% during a run of premium launches. Larger values reserve more. It does not change the pace projection, it needs a saved reading (for Claude, start a Claude session with the statusline running and wait for it to save one; `surplus status codex` saves a Codex reading), and it expires at the reset or when the Claude account changes.

See [the implementation plan](docs/PLAN.md), [launch and measurement plan](docs/LAUNCH.md), [security notes](SECURITY.md), and [the interactive demo](docs/index.html).

## FAQ

**Why change the effort or model at all, and is high always better?** Allowance expires at the reset, so unused allowance is wasted. Surplus applies the stronger setting only when the pace projection says allowance would otherwise go unused or the near-reset rule applies. Higher effort is not always better: it spends more of the same allowance. An explicit `--model` or `--effort` flag, `SURPLUS_MODEL`, `SURPLUS_EFFORT`, or a provider model variable always passes through unchanged. For Codex, Surplus raises reasoning effort only when the live model catalog confirms it, because discovery does not rank models. You choose the premium model with `surplus configure`.

**What happens during a burst of heavy sessions?** Every interactive launch eligible for automatic routing is checked again. Launches with an explicit model or effort override, and non-interactive launches, pass through unchanged, and a running session is never switched. Premium needs at least 25% of the weekly allowance left, at least 25% of the five-hour window where it is reported, the 5% reserve plus 5% expected usage covered, and, for pace-based routing, a projection at premium burn that leaves at least the reserve plus a 10% margin (15%) unused at the reset. The near-reset strategy does not require this projection threshold. As the burst burns allowance, the projection shrinks and Surplus falls back to the default once a refreshed reading reflects the burn. For Claude the next statusline sample is that refresh. Until then, each premium launch holds back an estimated 1% of the week (`premiumLaunchDebitPercent`, `0` disables), so launches before the next sample still go premium only while the estimate leaves room. The estimate is cleared by a newer reading, a new reset window, or another Claude account. While premium is already active in the same reset window, those floors relax by the 5-point hysteresis, to 20% weekly and, for pace-based routing, 10% projected unused, so a burst tends to stay premium until one of them is hit.

**Why can a burst overshoot on Claude?** Because launches read a cached sample, not a live number. Surplus softens this with a per-launch estimate (1% of the week per premium launch by default, `0` disables), but it is a guess, not a measurement. See [Important limits](#important-limits) for the mechanism and for what `surplus forecast claude 20` does and does not do.

**How much headroom do I have for an unexpectedly busy day?** Surplus does not predict spikes. It keeps fixed floors. Normally premium needs at least 25% of the week left and, for pace-based routing, a projection that leaves at least 15% unused at the reset, using premium burn of 1.5x for Claude and 1.3x for Codex. The near-reset strategy does not require this projection threshold. The burn rate is the faster of this week's average and the last 24 hours, once Surplus has two hours of samples. Once premium is active the weekly floor is 20% and the pace-based projected-unused floor is 10%. In the first 24 hours of a window there is no projection, so pace-based routing falls back to the near-reset rule. Whatever sits above those floors is your cushion. If you know a heavy stretch is coming, `surplus forecast claude 30` (or `codex`) reserves more until the reset. Automatic busy-day headroom is not built yet.

**What data does Surplus keep, and can it stop charges?** Surplus sends no analytics or usage events. Its state lives under your XDG config and state directories, and the Codex app-server fetches usage metadata through its normal provider connection. Surplus cannot prevent charges from paid-overage settings already enabled in a provider account, and it never changes billing settings.

## Contributing

Agents can use the [Surplus skill](skills/surplus/SKILL.md) for installation, configuration, status checks, and troubleshooting. In this repository, [AGENTS.md](AGENTS.md) points agents to it. To install the skill in a compatible agent, run `npx skills add oleg-koval/surplus --skill surplus`.

```sh
npm ci
npm run ci
npm run build
```

Building and testing require Node.js 22.21+ or 24.10+. Please file bugs without credentials, transcripts, prompts, or account identifiers. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Install telemetry

`npx skills add` runs the [skills CLI](https://github.com/vercel-labs/skills), which sends
anonymous install telemetry to [skills.sh](https://skills.sh) to rank skills on its leaderboard. An install event contains the
repository name, skill names and file paths, target agents, the agent running the CLI if detected,
global or project scope, CLI version, whether it ran in CI, and any JSON you pass with `--metadata`.

To opt out, set `DISABLE_TELEMETRY=1` when you install:

```sh
DISABLE_TELEMETRY=1 npx skills add oleg-koval/surplus --skill surplus
```

`DO_NOT_TRACK=1` works too. To opt out of every install, set either variable in each environment
that runs installs. A shell profile covers your interactive shells, but not CI jobs. Either variable
also skips the CLI's security audit lookup, unless you pass `--audit`.

This covers only installing the agent skill. The Surplus CLI itself sends no analytics or usage events.

## License

MIT. See [LICENSE](LICENSE).
