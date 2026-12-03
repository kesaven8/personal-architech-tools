import { z } from 'zod';
import { apiId, variableNamePattern } from '../shared/api-client.mjs';

const storageKey = 'system-notebook.api-client.environments';
export const environmentNameLimit = 120;
export const variableValueLimit = 65536;
const variable = z.object({ id: apiId, name: z.string().max(environmentNameLimit).regex(variableNamePattern) });
const environment = z.object({
  id: apiId,
  name: z.string().trim().min(1).max(environmentNameLimit),
  variables: z.array(z.discriminatedUnion('private', [
    variable.extend({ private: z.literal(false), value: z.string().max(variableValueLimit) }),
    variable.extend({ private: z.literal(true) }),
  ])),
});
const environmentStorage = z.object({ version: z.literal(1), activeId: z.string(), environments: z.array(environment) });

export type Environment = Omit<z.infer<typeof environment>, 'variables'> & {
  variables: Array<z.infer<typeof variable> & { private: boolean; value?: string }>;
};
export type EnvironmentState = { activeId: string; environments: Environment[] };

export function readEnvironments(): EnvironmentState & { temporary: boolean } {
  const empty = { activeId: '', environments: [] };
  let stored: string | null;
  try { stored = localStorage.getItem(storageKey); }
  catch { return { ...empty, temporary: true }; }
  try {
    const data = stored && environmentStorage.parse(JSON.parse(stored));
    if (data) {
      const { environments, activeId } = data;
      return { environments, activeId: environments.some(item => item.id === activeId) ? activeId : '', temporary: false };
    }
  } catch { /* Recover from malformed browser data with an empty library. */ }
  return { ...empty, temporary: false };
}

export function writeEnvironments({ activeId, environments }: EnvironmentState) {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ version: 1, activeId, environments: environments.map(item => ({
      ...item, variables: item.variables.map(({ value, ...variable }) => variable.private ? variable : { ...variable, value: value ?? '' }),
    })) }));
    return true;
  } catch { return false; }
}
