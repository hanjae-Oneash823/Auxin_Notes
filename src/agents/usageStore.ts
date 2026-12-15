import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { AgentUsage } from './usageParse';

export type UsageAgent = 'claude' | 'codex' | 'agy';

interface UsageStore {
  /** Last known usage per agent — persisted, so terminal-only use still shows it. */
  usage: Record<UsageAgent, AgentUsage | null>;
  setUsage: (agent: UsageAgent, usage: AgentUsage) => void;
}

export const useUsageStore = create<UsageStore>()(
  persist(
    (set) => ({
      usage: { claude: null, codex: null, agy: null },
      setUsage: (agent, usage) => set((state) => ({ usage: { ...state.usage, [agent]: usage } })),
    }),
    { name: 'auxin.agentUsage', partialize: (state) => ({ usage: state.usage }) },
  ),
);
