import { useState, type FormEvent } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { variableNamePattern } from '../shared/api-client.mjs';
import { environmentNameLimit, variableValueLimit, type Environment, type EnvironmentState } from './api-client-environment-model';
import { Dialog } from './navigation';

export function ManageEnvironments({ state, onChange, onClose }: {
  state: EnvironmentState; onChange: (next: EnvironmentState) => void; onClose: () => void;
}) {
  const [editing, setEditing] = useState<Environment>();
  const [deleting, setDeleting] = useState<Environment>();
  const [error, setError] = useState('');

  function edit(next: Environment) {
    setEditing(next);
    setError('');
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const name = editing.name.trim();
    if (!name) return setError('Enter an environment name.');
    if (state.environments.some(item => item.id !== editing.id && item.name === name)) {
      return setError('Choose a different environment name.');
    }
    const variables = editing.variables.map(variable => ({ ...variable, name: variable.name.trim() }));
    if (variables.some(variable => !variableNamePattern.test(variable.name))) {
      return setError('Variable names can use letters, digits, _, -, and .');
    }
    if (new Set(variables.map(variable => variable.name)).size !== variables.length) {
      return setError('Use each variable name once per environment.');
    }
    const next = { ...editing, name, variables };
    const exists = state.environments.some(item => item.id === editing.id);
    const environments = exists ? state.environments.map(item => item.id === editing.id ? next : item) : [...state.environments, next];
    onChange({ environments, activeId: state.environments.length ? state.activeId : next.id });
    setEditing(undefined);
  }

  function editVariable(id: string, change: Partial<Environment['variables'][number]>) {
    if (!editing) return;
    edit({ ...editing, variables: editing.variables.map(variable => variable.id === id ? { ...variable, ...change } : variable) });
  }

  return <Dialog title="Manage environments" onClose={onClose}>
    {editing ? <form className="api-dialog-form api-environment-form" onSubmit={save}>
      <fieldset>
        <label>Environment name<input required maxLength={environmentNameLimit} value={editing.name}
          onChange={event => edit({ ...editing, name: event.target.value })} /></label>
        <p className="api-hint">Use <code>{'{{variable}}'}</code> in requests. Private values are kept until you close or reload this page.</p>
        {editing.variables.map((variable, index) => <div className="api-environment-variable" key={variable.id}>
          <label>Name<input required aria-label={`Name of variable ${index + 1}`} maxLength={environmentNameLimit} value={variable.name}
            spellCheck={false} onChange={event => editVariable(variable.id, { name: event.target.value })} /></label>
          <label>Value<input aria-label={`Value of variable ${index + 1}`} maxLength={variableValueLimit} value={variable.value ?? ''}
            type={variable.private ? 'password' : 'text'} autoComplete="off" spellCheck={false}
            onChange={event => editVariable(variable.id, { value: event.target.value })} /></label>
          <label className="api-environment-private"><input type="checkbox" checked={variable.private}
            aria-label={`Keep variable ${index + 1} private`} onChange={event => editVariable(variable.id, { private: event.target.checked })} />Private</label>
          <button type="button" className="icon-button" aria-label={`Remove variable ${index + 1}`} onClick={() =>
            edit({ ...editing, variables: editing.variables.filter(item => item.id !== variable.id) })}><Trash2 size={16} /></button>
        </div>)}
        <button className="secondary api-environment-add" type="button" onClick={() => edit({ ...editing,
          variables: [...editing.variables, { id: crypto.randomUUID(), name: '', value: '', private: false }],
        })}><Plus size={16} /> Add variable</button>
        {error && <p className="api-error" role="alert">{error}</p>}
        <div className="api-dialog-actions">
          <button className="secondary" type="button" onClick={() => setEditing(undefined)}>Cancel</button>
          <button className="primary" type="submit">Save environment</button>
        </div>
      </fieldset>
    </form> : deleting ? <div className="api-environment-list">
      <p>Delete “{deleting.name}” and all its variables?</p>
      <div className="api-dialog-actions">
        <button className="secondary" type="button" onClick={() => setDeleting(undefined)}>Cancel</button>
        <button className="danger" type="button" onClick={() => {
          onChange({ activeId: state.activeId === deleting.id ? '' : state.activeId,
            environments: state.environments.filter(item => item.id !== deleting.id) });
          setDeleting(undefined);
        }}>Delete environment</button>
      </div>
    </div> : <div className="api-environment-list">
      {state.environments.length ? <ul>{state.environments.map(item => <li key={item.id}>
        <span>{item.name}</span>
        <button className="icon-button" type="button" aria-label={`Edit ${item.name} environment`}
          onClick={() => edit(item)}><Pencil size={16} /></button>
        <button className="icon-button" type="button" aria-label={`Delete ${item.name} environment`}
          onClick={() => setDeleting(item)}><Trash2 size={16} /></button>
      </li>)}</ul> : <p className="api-hint">Create an environment to reuse values across requests.</p>}
      <div className="api-dialog-actions">
        <button className="secondary" type="button" onClick={onClose}>Done</button>
        <button className="primary" type="button" onClick={() => edit({ id: crypto.randomUUID(), name: '', variables: [] })}>
          <Plus size={16} /> New environment
        </button>
      </div>
    </div>}
  </Dialog>;
}
