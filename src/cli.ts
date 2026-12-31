import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { runAutoUpdate, scheduleAutoUpdate } from './core/auto-update.js';
import { constants as osConstants } from 'node:os';
import type { Client, Decision, Features, Integration, Provider, ProviderConfig, UsageSnapshot, WorkloadForecast } from './core/types.js';
import { pendingDebitPercent, recordLaunchDebit, releaseLaunchDebit } from './core/debit.js';
import { decide, policyGuards } from './core/policy.js';
import { codexUpgradeConfig } from './core/codex-policy.js';
import { clearForecast, defaultConfig, defaultFeatures, readClaudeIdentity, readConfig, readForecast, readFreshClaudeIdentity, readLaunchDebit, readState, readUsage, readUsageHistory, saveClaudeIdentity, saveForecast, saveState, saveUsage, updateConfig, updateIntegrations, updateLaunchDebit, withLaunchDebit } from './core/files.js';
import { statuslineSegment, withSegment } from './core/notice.js';
import { runHook } from './hook.js';
import { restoreHooks, syncHooks, uninstallHooks } from './install/hooks.js';
import { appendEffort, appendModel, hasExplicitOverride, launchProvider, shouldAutomaticallyRoute } from './core/launch.js';
import { installClaudeStatusLine, installShell, uninstallClaudeStatusLine, uninstallShell } from './install/shell.js';
import { parseClaudeStatusLine, readClaudeIdentityHash, readStatusLineInput } from './providers/claude.js';
import { discoverCodex, killCodexAppServers } from './providers/codex.js';
import { discoverHermes, isSimpleHermesLaunch } from './integrations/hermes.js';
import { hasPiSubscriptionAuth, isSimplePiLaunch, readPiSource } from './integrations/pi.js';
import { integrationDebug } from './integrations/debug.js';

const usageText = `Surplus — use more of your included AI coding allowance before it resets.

Usage:
  surplus --version, -v
  surplus install [--no-claude-capture] [--no-hooks]
  surplus uninstall
  surplus status [claude|codex|hermes|pi]
  surplus forecast <claude|codex> <0-100|status|clear>
  surplus run <claude|codex|hermes|pi> [provider arguments...]
  surplus configure <claude|codex> [--premium MODEL] [--effort LEVEL] [--reserve PERCENT]
  surplus configure hermes --premium MODEL [--effort LEVEL]
  surplus configure pi --source <claude|codex> --premium MODEL [--effort LEVEL]
  surplus configure features [--session-notice on|off] [--prompt-nudge on|off] [--statusline-segment on|off]
  surplus hook <claude|codex> <session-start|prompt-submit>   (called by the provider, prints a short notice or nothing)
  surplus demo
`;

const isProvider = (value: string | undefined): value is Provider => value === 'claude' || value === 'codex';
const isIntegration = (value: string | undefined): value is Integration => value === 'hermes' || value === 'pi';
const configured = (config: Awaited<ReturnType<typeof readConfig>>, provider: Provider): ProviderConfig => config.providers[provider];
const minutes = (value: number): string => `${String(value)}m`;
const osSignalNumber = (signal: NodeJS.Signals): number | undefined => osConstants.signals[signal];
const maxChainedStatusLineOutputBytes = 1024 * 1024;
const identityCacheMs = 10 * 60_000;

export const routedChildEnvironment = (provider: Client, identityHash: string | undefined, tier: 'default' | 'premium', parent: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv => {
  const child: NodeJS.ProcessEnv = { ...parent };
  if (provider === 'claude' && identityHash) child.SURPLUS_CLAUDE_IDENTITY_HASH = identityHash;
  if (tier === 'premium') child.SURPLUS_ROUTED_TIER = 'premium';
  else delete child.SURPLUS_ROUTED_TIER;
  return child;
};

const showDecision = (decision: ReturnType<typeof decide>): void => {
  const remaining = decision.weeklyRemainingPercent === null ? 'unknown' : `${decision.weeklyRemainingPercent.toFixed(1)}%`;
  const until = decision.minutesUntilReset === null ? 'unknown' : minutes(decision.minutesUntilReset);
  process.stdout.write(`${decision.tier.toUpperCase()} · ${decision.model} · ${remaining} weekly remaining · reset in ${until}\n${decision.reason}\n`);
};

/**
 * Reads Claude settings, routing state, and history to return a statusline segment for the captured snapshot.
 * Performs filesystem IO and resolves to an empty string when disabled, unremarkable, or any operation fails.
 */
export const computeSegment = async (snapshot: UsageSnapshot): Promise<string> => {
  try {
    const config = await readConfig();
    if (!config.features.statuslineSegment) return '';
    const previous = await readState('claude');
    const history = await readUsageHistory('claude');
    const forecast = await readForecast('claude');
    const decision = decide({ usage: snapshot, config: config.providers.claude, ...(previous ? { previous } : {}), history, ...(forecast ? { forecast } : {}) });
    return statuslineSegment(decision, config.providers.claude);
  } catch { return ''; }
};

/**
 * Captures identity-bound Claude usage from stdin and writes the optional segment alongside output from the base64 shell command in --original.
 * Performs filesystem and process IO, limits chained output to one MiB and its wait to two seconds, and sets exit status when interrupted.
 * Capture failures are ignored; input-read failures reject.
 */
const runStatusLine = async (args: readonly string[]): Promise<void> => {
  const input = await readStatusLineInput();
  let segment = '';
  try {
    const snapshot = parseClaudeStatusLine(input);
    // Direct (non-wrapper) sessions resolve the account at most every 10 minutes; the statusline fires every few seconds.
    let identityHash = process.env.SURPLUS_CLAUDE_IDENTITY_HASH ?? await readFreshClaudeIdentity(identityCacheMs);
    if (!identityHash) {
      identityHash = readClaudeIdentityHash();
      if (identityHash) { try { await saveClaudeIdentity(identityHash); } catch { /* Identity cache is best-effort. */ } }
    }
    if (snapshot && identityHash) {
      const captured = { ...snapshot, identityHash };
      await saveUsage(captured);
      segment = await computeSegment(captured);
    }
  } catch { /* Preserve the existing user's statusline even if capture fails. */ }
  const emit = (text: string): void => { process.stdout.write(withSegment(text, segment)); };

  const encoded = args.find((arg) => arg.startsWith('--original='))?.slice('--original='.length);
  if (!encoded) { emit(''); return; }
  let command: string;
  try { command = Buffer.from(encoded, 'base64').toString('utf8'); } catch { emit(''); return; }
  if (!command) { emit(''); return; }
  let original: ChildProcess | undefined;
  const terminateGroup = (): void => {
    if (!original?.pid) return;
    try { process.kill(-original.pid, 'SIGKILL'); } catch { original.kill('SIGKILL'); }
  };
  const outputChunks: Buffer[] = [];
  let outputBytes = 0;
  const outputState = { truncated: false };
  let receivedSignal: NodeJS.Signals | undefined;
  const signals: NodeJS.Signals[] = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  const signalHandlers = new Map<NodeJS.Signals, () => void>(signals.map((signal) => [signal, () => {
    receivedSignal = signal;
    terminateGroup();
  }]));
  try {
    // The original command can run as soon as spawn starts, before spawn returns.
    for (const [signal, handler] of signalHandlers) process.on(signal, handler);
    const child = spawn('/bin/sh', ['-c', command], { stdio: ['pipe', 'pipe', 'ignore'], detached: true });
    original = child;
    child.stdout.on('data', (chunk: Buffer) => {
      if (outputState.truncated) return;
      const remaining = maxChainedStatusLineOutputBytes - outputBytes;
      const kept = chunk.subarray(0, Math.max(0, remaining));
      if (kept.length > 0) {
        outputChunks.push(kept);
        outputBytes += kept.length;
      }
      if (chunk.length > remaining) {
        outputState.truncated = true;
        terminateGroup();
      }
    });
    child.stdin.on('error', () => { /* The original statusline may exit before consuming the input. */ });
    child.stdin.end(typeof input === 'object' ? JSON.stringify(input) : '');
    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = (): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        resolve();
      };
      const timeout = setTimeout(() => {
        terminateGroup();
        child.stdout.destroy();
        child.stdin.destroy();
        finish();
      }, 2_000);
      child.once('error', finish);
      child.once('close', finish);
    });
  } finally {
    for (const [signal, handler] of signalHandlers) process.off(signal, handler);
  }
  emit(Buffer.concat(outputChunks, outputBytes).toString('utf8'));
  if (outputState.truncated) process.stderr.write(`Surplus: chained Claude statusline output exceeded ${String(maxChainedStatusLineOutputBytes)} bytes and was truncated.\n`);
  if (receivedSignal) {
    const signalNumber = osSignalNumber(receivedSignal);
    if (signalNumber !== undefined) process.exitCode = 128 + signalNumber;
  }
};

const getClaudeUsage = async (): Promise<{ readonly usage?: UsageSnapshot; readonly identityHash?: string }> => {
  const currentIdentity = readClaudeIdentityHash();
  const previousIdentity = await readClaudeIdentity();
  if (!currentIdentity) return {};
  if (currentIdentity !== previousIdentity) return { identityHash: currentIdentity };
  const snapshot = await readUsage('claude');
  return {
    ...(snapshot?.identityHash === currentIdentity ? { usage: snapshot } : {}),
    identityHash: currentIdentity,
  };
};

/** A launch debit held for one premium Claude launch, so a failed start can give it back. */
interface LaunchReservation { readonly usage: UsageSnapshot; readonly percent: number }

type DecisionInput = Parameters<typeof decide>[0];

/**
 * Decides for a Claude cached sample with its pending launch debit held back as a one-off amount.
 * With reserve set, reading the debit, deciding, and recording this launch's debit when premium happen in one locked section, so concurrent launches on one sample cannot all decide before any debit lands.
 * If the lock is unavailable the decision uses the unlocked debit and reserves nothing. Performs filesystem IO.
 */
const decideClaudeWithDebit = async (input: DecisionInput, perLaunchPercent: number, reserve: boolean): Promise<{ readonly decision: Decision; readonly reservation?: LaunchReservation }> => {
  const { usage } = input;
  const decideWith = (debit: Parameters<typeof pendingDebitPercent>[1]): Decision => decide({ ...input, pendingDebitPercent: pendingDebitPercent(usage, debit, perLaunchPercent) });
  if (!usage) return { decision: decideWith(undefined) };
  if (reserve) {
    try {
      return await withLaunchDebit('claude', (latest) => {
        const decision = decideWith(latest);
        const reserved = decision.tier === 'premium' && perLaunchPercent > 0;
        // With the debit disabled, any stored amount is stale: drop it when it belongs to this sample.
        const next = reserved ? recordLaunchDebit(usage, latest, perLaunchPercent) : perLaunchPercent > 0 ? latest : undefined;
        return { next, result: { decision, ...(reserved ? { reservation: { usage, percent: perLaunchPercent } } : {}) } };
      });
    } catch { /* Fall through: a busy lock or failed write only loses the estimate. */ }
  }
  return { decision: decideWith(await readLaunchDebit('claude').catch(() => undefined)) };
};

/** Gives back a launch's debit when the provider never started; a failed write is ignored because the debit is only an estimate. */
const releaseReservation = async (reservation: LaunchReservation | undefined): Promise<void> => {
  if (!reservation) return;
  try { await updateLaunchDebit('claude', (latest) => releaseLaunchDebit(reservation.usage, latest, reservation.percent)); } catch { /* Best-effort estimate. */ }
};

/**
 * Returns a routing decision with available usage, premium effort, and Claude identity metadata.
 * Performs filesystem and provider-process IO; unavailable telemetry produces a default decision, while configuration, path-resolution, and uncaught provider errors reject.
 */
const prepare = async (provider: Provider, reserve = false): Promise<{ decision: ReturnType<typeof decide>; guards: ReturnType<typeof policyGuards>; config: ProviderConfig; premiumTargetUnavailable?: boolean; usage?: UsageSnapshot; forecast?: WorkloadForecast; premiumEffort?: string; identityHash?: string; reservation?: LaunchReservation }> => {
  const config = await readConfig();
  const providerConfig = configured(config, provider);
  const previous = await readState(provider);
  const history = await readUsageHistory(provider);
  const forecast = await readForecast(provider);
  if (provider === 'claude') {
    const claude = await getClaudeUsage();
    const usage = claude.usage;
    const now = new Date();
    const { decision, reservation } = await decideClaudeWithDebit({ ...(usage ? { usage } : {}), config: providerConfig, ...(previous ? { previous } : {}), history, ...(forecast ? { forecast } : {}), now }, providerConfig.premiumLaunchDebitPercent ?? 0, reserve);
    const guardUsage = decision.weeklyRemainingPercent === null ? undefined : usage;
    const guards = policyGuards({ config: providerConfig, ...(guardUsage ? { usage: guardUsage } : {}), ...(previous ? { previous } : {}), ...(forecast ? { forecast } : {}), now });
    return { decision, guards, config: providerConfig, ...(reservation ? { reservation } : {}), ...(usage ? { usage } : {}), ...(forecast ? { forecast } : {}), ...(providerConfig.premiumEffort ? { premiumEffort: providerConfig.premiumEffort } : {}), ...(claude.identityHash ? { identityHash: claude.identityHash } : {}) };
  }

  const discovery = await discoverCodex();
  const usage = discovery?.usage;
  const effectiveConfig = codexUpgradeConfig(providerConfig, discovery);
  const now = new Date();
  const decision = decide({ ...(usage ? { usage } : {}), config: effectiveConfig, ...(previous ? { previous } : {}), history, ...(forecast ? { forecast } : {}), now });
  const guardUsage = decision.weeklyRemainingPercent === null ? undefined : usage;
  const guards = policyGuards({ config: providerConfig, ...(guardUsage ? { usage: guardUsage } : {}), ...(previous ? { previous } : {}), ...(forecast ? { forecast } : {}), now });
  return { decision, guards, config: providerConfig, ...(effectiveConfig.minWeeklyRemainingPercent > 100 ? { premiumTargetUnavailable: true } : {}), ...(usage ? { usage } : {}), ...(forecast ? { forecast } : {}), ...(effectiveConfig.premiumEffort ? { premiumEffort: effectiveConfig.premiumEffort } : {}) };
};

/**
 * Launches the provider with automatic premium routing only for eligible interactive sessions without explicit overrides, retaining original arguments when preparation fails.
 * Performs process and filesystem IO, attempts to persist routing metadata, and replaces the process on POSIX or sets its exit status after the child exits.
 * Provider lookup and launch failures reject; local state write failures are ignored.
 */
const run = async (provider: Provider, args: string[]): Promise<void> => {
  if (!shouldAutomaticallyRoute(process.stdin.isTTY, process.stdout.isTTY)) {
    process.exitCode = await launchProvider(provider, args);
    return;
  }
  if (hasExplicitOverride(provider, args)) {
    process.exitCode = await launchProvider(provider, args);
    return;
  }
  let result: Awaited<ReturnType<typeof prepare>>;
  try { result = await prepare(provider, true); } catch {
    process.exitCode = await launchProvider(provider, args);
    return;
  }
  if (result.decision.tier === 'premium') showDecision(result.decision);
  let selected = [...args];
  if (result.decision.tier === 'premium') {
    selected = appendModel(provider, result.decision.model, selected);
    selected = appendEffort(provider, result.decision.effort ?? result.premiumEffort, selected);
  }
  const childEnv = routedChildEnvironment(provider, result.identityHash, result.decision.tier);
  const onStarted = async (): Promise<void> => {
    try { await saveState(provider, { tier: result.decision.tier, resetAt: result.usage?.resetsAt ?? '', observedAt: new Date().toISOString() }); } catch { /* Local routing state never controls provider launch or exit status. */ }
    if (provider === 'claude' && result.identityHash) {
      try { await saveClaudeIdentity(result.identityHash); } catch { /* Account binding remains best-effort local state. */ }
    }
    if (provider === 'codex' && result.usage) {
      try { await saveUsage(result.usage); } catch { /* Cached telemetry never controls provider launch or exit status. */ }
    }
  };
  try { process.exitCode = await launchProvider(provider, selected, childEnv, onStarted); } catch (error) {
    await releaseReservation(result.reservation);
    throw error;
  }
};

const status = async (provider: Provider): Promise<void> => {
  const result = await prepare(provider);
  if (provider === 'codex' && result.usage) {
    try { await saveUsage(result.usage); } catch { /* Status telemetry cache is best-effort. */ }
  }
  showDecision(result.decision);
  const { guards, config } = result;
  const floor = `${String(guards.weeklyFloor)}% weekly floor${guards.activePremium ? ` after ${String(config.hysteresisPercent)}% hysteresis` : ''}`;
  const budget = `${String(config.reservePercent)}% reserve + ${String(guards.expectedUsage)}% expected usage`;
  const guardLabel = result.decision.weeklyRemainingPercent === null ? 'Configured weekly guard' : 'Weekly guard';
  const unavailable = result.decision.weeklyRemainingPercent === null ? ' Not applied: current telemetry is unavailable.' : '';
  process.stdout.write(`${guardLabel}: ${String(guards.weeklyGuard)}% remaining (${floor}; ${budget}).${unavailable}\n`);
  if (result.premiumTargetUnavailable) {
    process.stdout.write('Premium target: no supported upgrade from the current Codex model and effort; automatic routing is disabled.\n');
  }
  if (config.strategy !== 'near-reset' && result.decision.pace) {
    process.stdout.write(`Pace guard: ${String(guards.paceGuard)}% projected unused (${String(config.reservePercent)}% reserve + ${String(guards.paceMargin)}% margin).\n`);
  }
  if (!result.forecast) return;
  if (Date.parse(result.forecast.resetAt) <= Date.now()) {
    process.stdout.write(`Workload forecast: expired with the previous reset window (${result.forecast.resetAt}); ignored.\n`);
  } else if (!result.usage || result.decision.weeklyRemainingPercent === null) {
    process.stdout.write(`Workload forecast: ${String(result.forecast.expectedUsagePercent)}% expected usage for reset ${result.forecast.resetAt}; current telemetry unavailable.\n`);
  } else if (result.forecast.resetAt !== result.usage.resetsAt) {
    process.stdout.write(`Workload forecast: expired with the previous reset window (${result.forecast.resetAt}); ignored.\n`);
  } else if (!guards.activeForecast) {
    process.stdout.write('Workload forecast: account does not match the current usage window; ignored.\n');
  } else {
    process.stdout.write(`Workload forecast: ${String(result.forecast.expectedUsagePercent)}% expected usage before reset (source: ${result.forecast.source}).\n`);
  }
};

const integrationFallback = (reason: string): Decision => ({
  tier: 'default', model: 'provider default', reason, weeklyRemainingPercent: null, minutesUntilReset: null,
});

export const integrationLaunchArgs = (integration: Integration, args: readonly string[], model: string, effort?: string, source?: Provider): string[] => {
  if (integration === 'pi') {
    if (!source) throw new Error('Pi subscription source is unavailable.');
    return ['--provider', source === 'claude' ? 'anthropic' : 'openai-codex', '--model', model, ...(effort ? ['--thinking', effort] : []), ...args];
  }
  const options = ['--model', model, ...(effort ? ['--reasoning', effort] : [])];
  return args[0] === 'chat' ? ['chat', ...options] : [...options, ...args];
};

/** Uses the client's own quota view for Hermes and an explicitly shared subscription for Pi. */
const prepareIntegration = async (integration: Integration, reserve = false): Promise<{ readonly decision: Decision; readonly source?: Provider; readonly effort?: string; readonly reservation?: LaunchReservation }> => {
  const config = await readConfig();
  const settings = config.integrations[integration];
  if (integration === 'hermes') {
    if (!settings.premiumModel) return { decision: integrationFallback('Configure a Hermes premium model to enable routing.') };
    const usage = await discoverHermes();
    if (!usage) return { decision: integrationFallback('Hermes did not report a supported subscription quota.') };
    const providerConfig = {
      ...config.providers[usage.provider], premiumModel: settings.premiumModel,
      premiumEffort: settings.premiumEffort ?? '',
    };
    const previous = await readState(usage.provider);
    const history = await readUsageHistory(usage.provider);
    const forecast = await readForecast(usage.provider);
    return {
      decision: decide({ usage, config: providerConfig, ...(previous ? { previous } : {}), history, ...(forecast ? { forecast } : {}) }),
      ...(settings.premiumEffort ? { effort: settings.premiumEffort } : {}),
    };
  }
  const source = await readPiSource();
  if (!source) return { decision: integrationFallback('Pi has no unambiguous Claude or Codex default provider.') };
  const target = settings.sources?.[source];
  if (!target) return { decision: integrationFallback(`Configure Pi's ${source} subscription source to enable routing.`) };
  if (!await hasPiSubscriptionAuth(source)) return { decision: integrationFallback('Pi did not confirm OAuth subscription authentication.') };
  const usage = source === 'claude' ? (await getClaudeUsage()).usage : (await discoverCodex())?.usage;
  const previous = await readState(source);
  const history = await readUsageHistory(source);
  const forecast = await readForecast(source);
  const providerConfig = { ...config.providers[source], premiumModel: target.premiumModel, premiumEffort: target.premiumEffort ?? '' };
  const input: DecisionInput = { ...(usage ? { usage } : {}), config: providerConfig, ...(previous ? { previous } : {}), history, ...(forecast ? { forecast } : {}) };
  if (source === 'claude') {
    const { decision, reservation } = await decideClaudeWithDebit(input, config.providers.claude.premiumLaunchDebitPercent ?? 0, reserve);
    return { decision, source, ...(reservation ? { reservation } : {}), ...(target.premiumEffort ? { effort: target.premiumEffort } : {}) };
  }
  return {
    decision: decide(input),
    source, ...(target.premiumEffort ? { effort: target.premiumEffort } : {}),
  };
};

const runIntegration = async (integration: Integration, args: string[]): Promise<void> => {
  const simple = integration === 'hermes' ? isSimpleHermesLaunch(args) : isSimplePiLaunch(args);
  if (!simple || !shouldAutomaticallyRoute(process.stdin.isTTY, process.stdout.isTTY) || hasExplicitOverride(integration, args)) {
    process.exitCode = await launchProvider(integration, args);
    return;
  }
  let prepared: Awaited<ReturnType<typeof prepareIntegration>>;
  try { prepared = await prepareIntegration(integration, true); } catch {
    integrationDebug(integration, 'routing preparation failed; launching unchanged.');
    process.exitCode = await launchProvider(integration, args);
    return;
  }
  if (prepared.decision.tier !== 'premium') {
    integrationDebug(integration, prepared.decision.reason);
    process.exitCode = await launchProvider(integration, args);
    return;
  }
  if (integration === 'pi' && !prepared.source) {
    process.exitCode = await launchProvider(integration, args);
    return;
  }
  showDecision(prepared.decision);
  const { source, effort } = prepared;
  const selected = integrationLaunchArgs(integration, args, prepared.decision.model, effort, source);
  try { process.exitCode = await launchProvider(integration, selected, routedChildEnvironment(integration, undefined, 'premium')); } catch (error) {
    await releaseReservation(prepared.reservation);
    throw error;
  }
};

const configureIntegration = async (integration: Integration, args: string[]): Promise<void> => {
  const values: Record<string, string> = {};
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index] ?? '';
    const value = args[index + 1];
    if (!['--source', '--premium', '--effort'].includes(flag) || !value) throw new Error('Use --source, --premium, and optional --effort pairs.');
    values[flag] = value;
  }
  const model = values['--premium'];
  const effort = values['--effort'];
  if (!model || (integration === 'hermes' && values['--source'])
    || (integration === 'pi' && values['--source'] !== 'claude' && values['--source'] !== 'codex')) {
    throw new Error(integration === 'pi' ? 'Pi needs --source claude|codex and --premium MODEL.' : 'Hermes needs --premium MODEL.');
  }
  await updateIntegrations((latest) => {
    const current = latest[integration];
    const updated = integration === 'pi'
      ? { ...current, sources: { ...current.sources, [values['--source'] as Provider]: {
        ...current.sources?.[values['--source'] as Provider], premiumModel: model,
        ...(effort ? { premiumEffort: effort } : {}),
      } } }
      : { ...current, premiumModel: model, ...(effort ? { premiumEffort: effort } : {}) };
    return { ...latest, [integration]: updated };
  });
  process.stdout.write(`Saved ${integration} preferences in the private Surplus config.\n`);
};

/**
 * Purely explains how to obtain a saved usage reading for the provider.
 * Claude readings come only from a running session's statusline; Codex readings are saved by `surplus status codex`.
 */
export const noResetWindowMessage = (provider: Provider): string => provider === 'claude'
  ? 'No current reset window is available for claude. `surplus status claude` cannot capture a reading; only a running Claude session with the Surplus statusline installed saves one. Start a Claude session, wait for the statusline to save a reading, then retry.'
  : `No current reset window is available. Run surplus status ${provider} first.`;

const forecast = async (provider: Provider, args: string[]): Promise<void> => {
  if (args.length !== 1) throw new Error('Use surplus forecast <claude|codex> <0-100|status|clear>.');
  const action = args[0] ?? '';
  if (action === 'status') {
    const saved = await readForecast(provider);
    if (!saved) { process.stdout.write(`No workload forecast is saved for ${provider}.\n`); return; }
    const usage = await readUsage(provider);
    if (Date.parse(saved.resetAt) <= Date.now() || usage && usage.resetsAt !== saved.resetAt) {
      process.stdout.write(`Workload forecast: expired with the previous reset window (${saved.resetAt}); ignored.\n`);
      return;
    }
    process.stdout.write(`Workload forecast: ${String(saved.expectedUsagePercent)}% expected usage for ${provider} before reset ${saved.resetAt}.\n`);
    return;
  }
  if (action === 'clear') {
    await clearForecast(provider);
    process.stdout.write(`Cleared the ${provider} workload forecast.\n`);
    return;
  }
  const expectedUsagePercent = Number(action);
  if (action.trim() === '' || !Number.isFinite(expectedUsagePercent) || expectedUsagePercent < 0 || expectedUsagePercent > 100) {
    throw new Error('Forecast must be a number from 0 to 100, or status or clear.');
  }
  const usage = await readUsage(provider);
  if (!usage || !Number.isFinite(Date.parse(usage.resetsAt)) || Date.parse(usage.resetsAt) <= Date.now()) {
    throw new Error(noResetWindowMessage(provider));
  }
  const next: WorkloadForecast = {
    provider,
    resetAt: usage.resetsAt,
    expectedUsagePercent,
    source: 'explicit',
    setAt: new Date().toISOString(),
    ...(provider === 'claude' ? { identityHash: readClaudeIdentityHash() ?? usage.identityHash } : {}),
  };
  await saveForecast(next);
  process.stdout.write(`Saved a ${String(expectedUsagePercent)}% ${provider} workload forecast for reset ${usage.resetsAt}.\n`);
};

/**
 * Persists provider preferences from --premium, --effort, and --reserve argument pairs while retaining existing feature settings.
 * Performs filesystem IO and writes a confirmation; invalid arguments and configuration read, validation, or write failures reject.
 */
const configure = async (provider: Provider, args: string[]): Promise<void> => {
  const next: Record<string, string> = {};
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index] ?? '';
    const value = args[index + 1];
    if (!['--premium', '--effort', '--reserve'].includes(flag)) throw new Error('Use --premium MODEL, --effort LEVEL, or --reserve PERCENT.');
    if (value === undefined || value === '' || value.startsWith('-')) {
      throw new Error(flag === '--reserve' ? 'Reserve must be a number from 0 to 100.' : `Missing value for ${flag}.`);
    }
    if (next[flag] !== undefined) throw new Error(`Duplicate ${flag}.`);
    next[flag] = value;
    index += 1;
  }
  const reserve = next['--reserve'];
  const reservePercent = reserve === undefined ? undefined : Number(reserve);
  if (reservePercent !== undefined && (!/^\d+(?:\.\d+)?$/.test(reserve ?? '') || !Number.isFinite(reservePercent) || reservePercent < 0 || reservePercent > 100)) {
    throw new Error('Reserve must be a number from 0 to 100.');
  }
  await updateConfig((latest) => {
    const latestUpdated: ProviderConfig = {
      ...configured(latest, provider),
      ...(next['--premium'] ? { premiumModel: next['--premium'] } : {}),
      ...(next['--effort'] ? { premiumEffort: next['--effort'] } : {}),
      ...(reservePercent !== undefined ? { reservePercent } : {}),
    };
    return { ...latest, providers: { ...latest.providers, [provider]: latestUpdated } };
  });
  process.stdout.write(`Saved ${provider} preferences in the private Surplus config.\n`);
};

const featureFlags: Readonly<Record<string, keyof Features>> = {
  '--session-notice': 'sessionNotice', '--prompt-nudge': 'promptNudge', '--statusline-segment': 'statuslineSegment',
};

/**
 * Applies feature flag/on-or-off pairs to provider hooks and saved settings, attempting hook rollback if saving settings fails.
 * Performs filesystem IO and writes a confirmation; invalid arguments, config failures, and hook synchronization failures reject.
 * A settings-save failure remains the rejection even when its hook rollback also fails.
 */
const configureFeatures = async (args: string[]): Promise<void> => {
  const next: Record<string, boolean> = {};
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index] ?? '';
    const value = args[index + 1];
    const key = featureFlags[flag];
    if (!key || (value !== 'on' && value !== 'off')) throw new Error('Use --session-notice, --prompt-nudge or --statusline-segment with on or off.');
    next[key] = value === 'on';
  }
  const updated = await updateConfig((latest) => ({ ...latest, features: { ...latest.features, ...next } }));
  await syncHooks(updated.features);
  process.stdout.write(`Saved features: session notice ${updated.features.sessionNotice ? 'on' : 'off'}, prompt nudge ${updated.features.promptNudge ? 'on' : 'off'}, statusline segment ${updated.features.statuslineSegment ? 'on' : 'off'}.\n`);
};

const demo = (): void => {
  const now = new Date('2026-10-07T12:00:00.000Z');
  const sample: UsageSnapshot = {
    provider: 'claude', observedAt: now.toISOString(), weeklyUsedPercent: 60, sessionWindow: 'available',
    resetsAt: new Date(now.getTime() + 24 * 60 * 60_000).toISOString(),
    sessionUsedPercent: 20, sessionResetsAt: new Date(now.getTime() + 4 * 60 * 60_000).toISOString(), usageAllowed: true,
  };
  process.stdout.write('DEMO SAMPLE DATA — no provider account was queried.\n');
  showDecision(decide({ usage: sample, config: defaultConfig.providers.claude, now }));
};

let forceExit = false;

/**
 * Dispatches CLI arguments, defaulting to process arguments, and resolves when the selected command completes unless a provider launch replaces the process.
 * May perform filesystem, stream, and child-process IO and update process exit state; invalid commands set exit code 2, while hooks set it to 0.
 * Uncaught command failures reject, including configuration and installation errors; uninstall failures are collected in an AggregateError.
 */
export const main = async (args = process.argv.slice(2)): Promise<void> => {
  const [command, first, ...rest] = args;
  if (command === '--version' || command === '-v') {
    const metadata = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
    process.stdout.write(`${metadata.version}\n`);
    return;
  }
  if (!command || command === 'help' || command === '--help' || command === '-h') { process.stdout.write(usageText); return; }
  if (command === 'capture' && first === 'claude') { await runStatusLine(rest); return; }
  if (command === 'hook') {
    const event = rest[0];
    const output = isProvider(first) && (event === 'session-start' || event === 'prompt-submit')
      ? await runHook(first, event, readStatusLineInput) : '';
    if (output) process.stdout.write(output);
    process.exitCode = 0;
    forceExit = true;
    return;
  }
  if (command === 'install') {
    const flags = [first, ...rest];
    const captureInstalled = !flags.includes('--no-claude-capture') ? await installClaudeStatusLine() : false;
    let hookSnapshots: Awaited<ReturnType<typeof syncHooks>> = [];
    try {
      if (!flags.includes('--no-hooks')) {
        // A broken config must not block reinstall, which is how users repair things; fall back to default features.
        const features = await readConfig().then((config) => config.features, () => defaultFeatures);
        hookSnapshots = await syncHooks(features);
      }
    } catch (error) {
      if (captureInstalled) await uninstallClaudeStatusLine();
      throw error;
    }
    try { await installShell(); } catch (error) {
      try { await restoreHooks(hookSnapshots); } catch { /* Report the original install failure. */ }
      if (captureInstalled) await uninstallClaudeStatusLine();
      throw error;
    }
    process.stdout.write('Surplus installed. Open a new terminal to activate Claude Code, Codex, Hermes, and Pi wrappers.\n');
    return;
  }
  if (command === 'uninstall') {
    const failures: unknown[] = [];
    for (const operation of [uninstallClaudeStatusLine, uninstallHooks, uninstallShell]) {
      try { await operation(); } catch (error) { failures.push(error); }
    }
    if (failures.length > 0) {
      const details = failures.map((error) => error instanceof Error ? error.message : 'unknown error').join('; ');
      throw new AggregateError(failures, `Uninstall completed with errors: ${details}`);
    }
    process.stdout.write('Surplus wrappers removed; edited user files and wrappers were left in place.\n');
    return;
  }
  if (command === 'demo') { demo(); return; }
  if (command === 'forecast' && isProvider(first)) { await forecast(first, rest); return; }
  if (command === 'status' && isProvider(first)) { await status(first); return; }
  if (command === 'status' && isIntegration(first)) { showDecision((await prepareIntegration(first)).decision); return; }
  if (command === 'configure' && first === 'features') { await configureFeatures(rest); return; }
  if (command === 'configure' && isProvider(first)) { await configure(first, rest); return; }
  if (command === 'configure' && isIntegration(first)) { await configureIntegration(first, rest); return; }
  if (command === 'run' && isProvider(first)) { await run(first, rest); return; }
  if (command === 'run' && isIntegration(first)) { await runIntegration(first, rest); return; }
  if (isProvider(command)) { await run(command, [first, ...rest].filter((value): value is string => value !== undefined)); return; }
  if (isIntegration(command)) { await runIntegration(command, [first, ...rest].filter((value): value is string => value !== undefined)); return; }
  process.stderr.write(usageText);
  process.exitCode = 2;
};

if (process.argv[1] && ['cli.js', 'surplus'].includes(basename(process.argv[1]))) {
  const cliPath = process.argv[1];
  const invocation = process.argv[2] === '--internal-auto-update'
    ? runAutoUpdate(cliPath)
    : scheduleAutoUpdate(cliPath).then(() => main());
  void invocation.then(() => {
    // Hooks must never linger on a slow provider probe; exit once stdout is flushed.
    if (forceExit) process.stdout.write('', () => { killCodexAppServers(); process.exit(0); });
  }).catch((error: unknown) => {
    process.stderr.write(`surplus: ${error instanceof Error ? error.message : 'unknown error'}\n`);
    process.exitCode = forceExit ? 0 : 1;
  });
}
