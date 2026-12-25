import { nothingToSort, routable } from '@shared/agentTiers';
import { agentLabel } from '@shared/modelNames';
import { autoRunsOn } from '@shared/tune';
import { KIP, type ThreadMeta } from '@shared/types';
import { AUTO } from '../components/ModelMenu';
import { useApp } from '../state/store';
import { claudeLabel, modelGroups, parsePick, threadPick, type PickGroup } from './models';
import { modelNotes, simpleGroups, useSimple } from './simple';

/** "Sonnet 5.5" or "Ollama qwen3-coder": what Auto last picked, short. */
export function autoLabel(key: string, providers: ReturnType<typeof useApp.getState>['providers']): string {
  const { pid, model } = parsePick(key);
  const p = providers.find((x) => x.id === pid);
  // The free router's own entry moves between services: its name says it all (as `runner.modelLabel` has it).
  if (pid === 'free' && model === 'auto') return p?.name ?? 'Free models';
  return !p || p.kind === 'claude' ? claudeLabel(model) || p?.name || pid : agentLabel(p.name, model, p.agentModels);
}

/**
 * A thread's model choice: what the model menu shows and what a pick does. One place for the message box and the
 * start card of an empty thread, so both always do the same thing.
 */
export function useThreadPick(meta: ThreadMeta): {
  groups: PickGroup[];
  pick: (v: string) => Promise<void>;
  agentTiers: boolean;
  autoOn: boolean;
  menu: { value: string; groups: PickGroup[]; onChange: (v: string) => void; auto?: { on: boolean; label?: string } };
} {
  const providers = useApp((s) => s.providers);
  const toast = useApp((s) => s.toast);
  const simple = useSimple();
  const prov = providers.find((p) => p.id === (meta.provider ?? 'claude'));
  const kind = prov?.kind ?? 'claude';
  // Any agent or model, also with a conversation under way: another one gets what was said as text (runner.setProvider).
  const groups = modelGroups(providers, { current: { pid: meta.provider ?? 'claude', model: meta.model } });
  const pick = async (v: string): Promise<void> => {
    if (v === AUTO) return void window.krypt.setAuto(meta.id, true);
    // A model picked by hand: Auto (and background routing) leave this thread alone.
    if (meta.auto !== false) await window.krypt.setAuto(meta.id, false);
    const { pid, model } = parsePick(v);
    if (pid === (meta.provider ?? 'claude') && kind !== 'acp') return void window.krypt.setModel(meta.id, model);
    // The same agent: only another of its own models is a change (its session switches, nothing reopens).
    if (pid === meta.provider && (!model || model === meta.model)) return;
    const err = await window.krypt.setProvider(meta.id, pid, model);
    if (err) toast('warn', err);
  };
  // On Auto when asked for, or when background routing picks for this thread (Kip, teammates, side chats).
  const routing = useApp((s) => s.settings.routing);
  // An agent (ACP) is routed only within its own models: the ones set for it in Settings, Auto model, sorted by their list prices, or built in (Codex).
  const priced = useApp((s) => s.settings.pricedModels?.[meta.provider ?? '']);
  const guess = useApp((s) => s.settings.agentGuess?.[meta.provider ?? '']);
  const agentTiers = kind === 'acp' && routable(routing, providers.find((p) => p.id === meta.provider), priced, guess);
  const autoOn = !!routing?.enabled && (kind !== 'acp' || agentTiers) && (meta.auto === true || (meta.auto === undefined && !nothingToSort(prov, priced, routing) && !!routing.background?.on && (meta.projectId === KIP || !!meta.side || !!meta.crew)));
  const value = threadPick(meta, providers);
  const settings = useApp((s) => s.settings);
  return {
    groups,
    pick,
    agentTiers,
    autoOn,
    menu: {
      value,
      groups: simple ? simpleGroups(groups, value, modelNotes(settings, providers)) : groups,
      onChange: (v) => void pick(v),
      // Before its first message: whose models Auto will pick among.
      auto: kind === 'acp' && !meta.auto && !agentTiers ? undefined : { on: autoOn, label: (meta.route ? autoLabel(meta.route.key, providers) : autoRunsOn(settings, providers, meta.provider ?? 'claude')) || undefined },
    },
  };
}
