import { describe, expect, it } from 'vitest';
import { formatMcpToolsList, runTools } from '../../src/adapters/cli/tools.js';

describe('cli tools', () => {
  it('lists six operator-facing tools with descriptions by default', () => {
    const text = formatMcpToolsList();
    expect(text).toMatch(/operator-facing, 6/);
    for (const name of [
      'stargate_discover',
      'stargate_index',
      'stargate_search',
      'stargate_grep',
      'stargate_neighbors',
      'stargate_status',
    ]) {
      expect(text).toContain(name);
    }
    expect(text).not.toContain('stargate_answer');
    expect(text).toContain('args:');
  });

  it('--all includes unlisted stargate_answer', () => {
    const text = formatMcpToolsList({ all: true });
    expect(text).toContain('stargate_answer');
    expect(text).toContain('[unlisted]');
  });

  it('--json emits machine-readable operator list', () => {
    const logs: string[] = [];
    runTools(['--json'], { log: (m) => logs.push(m) });
    const parsed = JSON.parse(logs.join('\n')) as Array<{ name: string; unlisted: boolean }>;
    expect(parsed).toHaveLength(6);
    expect(parsed.every((t) => !t.unlisted)).toBe(true);
    expect(parsed.map((t) => t.name)).not.toContain('stargate_answer');
  });
});
