import { mkdir, mkdtemp, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataDir, defaultFeatures } from '../src/core/files.js';
import { codexHooksPath, syncHooks } from '../src/install/hooks.js';
import { claudeSettingsPath, installClaudeStatusLine, installShell, uninstallClaudeStatusLine } from '../src/install/shell.js';

vi.mock(import('node:fs/promises'), async (importOriginal) => {
  const fs = await importOriginal();
  return { ...fs, rename: vi.fn(fs.rename), unlink: vi.fn(fs.unlink) };
});

let home: string;
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'surplus-install-errors-'));
  vi.stubEnv('HOME', home);
  vi.stubEnv('SHELL', '/bin/zsh');
  vi.stubEnv('ZDOTDIR', home);
  vi.stubEnv('XDG_STATE_HOME', join(home, 'state'));
  vi.stubEnv('CLAUDE_CONFIG_DIR', join(home, 'claude'));
  vi.stubEnv('CODEX_HOME', join(home, 'codex'));
});

afterEach(async () => {
  vi.mocked(rename).mockReset();
  vi.mocked(unlink).mockReset();
  vi.unstubAllEnvs();
  await rm(home, { recursive: true, force: true });
});

describe('installer error causes', () => {
  it('retains the hook install error and reports the rollback aggregate as the cause', async () => {
    await mkdir(dirname(codexHooksPath()), { recursive: true });
    await writeFile(codexHooksPath(), '{broken');
    const fs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    const rollbackError = new Error('injected hook rollback failure');
    const settings = claudeSettingsPath();
    vi.mocked(unlink).mockImplementation((path) => path === settings ? Promise.reject(rollbackError) : fs.unlink(path));

    const result = await syncHooks(defaultFeatures).catch((error: unknown) => error);
    expect(result).toBeInstanceOf(AggregateError);
    const { cause, errors, message } = result as AggregateError;
    expect(message).toBe('Hook install failed and rollback was incomplete.');
    expect(errors).toEqual([expect.objectContaining({ message: expect.stringContaining('Codex hooks.json is malformed') }), cause]);
    expect(cause).toBeInstanceOf(AggregateError);
    expect(cause).toMatchObject({ errors: [rollbackError], message: 'Hook rollback was incomplete.' });
  });

  it('keeps the original shell install error as the cause when rollback also fails', async () => {
    const fs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    const bin = join(dataDir(), 'bin');
    const installError = new Error('injected wrapper install failure');
    const rollbackError = new Error('injected wrapper rollback failure');
    vi.mocked(rename).mockImplementation((from, to) => to === join(bin, 'codex') ? Promise.reject(installError) : fs.rename(from, to));
    vi.mocked(unlink).mockImplementation((path) => path === join(bin, 'claude') ? Promise.reject(rollbackError) : fs.unlink(path));

    const result = await installShell().catch((error: unknown) => error);
    expect(result).toBeInstanceOf(AggregateError);
    expect(result).toMatchObject({ message: 'Shell install failed and wrapper rollback was incomplete.', errors: [installError, rollbackError] });
    expect((result as AggregateError).cause).toBe(installError);
  });

  it.each([
    [installClaudeStatusLine, 'Surplus Claude statusline backup is unreadable; refusing to replace it.'],
    [uninstallClaudeStatusLine, 'Cannot read the Surplus Claude statusline backup; fix its permissions before uninstalling.'],
  ] as const)('retains the unreadable-backup cause in %s', async (operation, message) => {
    await mkdir(join(dataDir(), 'claude-statusline-backup.json'), { recursive: true });
    await expect(operation()).rejects.toMatchObject({ message, cause: { code: 'EISDIR' } });
  });
});
