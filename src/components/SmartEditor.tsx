import { useEffect, useMemo, useState } from 'react';
import { Sheet } from './Sheet';
import { Icon } from './Icon';
import { lt, libraryErrorMessage, previewSmartRules, useLibraryVersion, createSmartPlaylist, updatePlaylist, getPlaylist, type LibPlaylist, type SmartRule, type SmartRules } from '../lib/library';
import { validateSmartRules } from '../features/library';
import type { SmartField } from '../features/library';

const FIELDS: SmartField[] = ['genre', 'artist', 'year', 'liked', 'playedCount', 'addedDate'];

const OPS: Record<SmartField, string[]> = {
  genre: ['is', 'contains', 'notContains'],
  artist: ['is', 'contains', 'notContains'],
  year: ['eq', 'gte', 'lte', 'between'],
  liked: [],
  playedCount: ['eq', 'gte', 'lte', 'between'],
  addedDate: ['inLastDays', 'olderThanDays', 'between'],
};

function defaultRule(field: SmartField): SmartRule {
  switch (field) {
    case 'genre':
    case 'artist':
      return { field, op: 'contains', value: '' };
    case 'year':
      return { field, op: 'gte', value: 2000 };
    case 'liked':
      return { field: 'liked', value: true };
    case 'playedCount':
      return { field: 'playedCount', op: 'gte', value: 1 };
    case 'addedDate':
      return { field: 'addedDate', op: 'inLastDays', value: 30 };
  }
}

function changeOp(rule: SmartRule, op: string): SmartRule {
  switch (rule.field) {
    case 'genre':
    case 'artist':
      return { field: rule.field, op: op as 'is' | 'contains' | 'notContains', value: rule.value };
    case 'year':
    case 'playedCount':
      return { field: rule.field, op: op as 'eq' | 'gte' | 'lte' | 'between', value: rule.value, ...(op === 'between' ? { value2: 'value2' in rule ? rule.value2 ?? rule.value : rule.value } : {}) };
    case 'addedDate':
      return { field: 'addedDate', op: op as 'inLastDays' | 'olderThanDays' | 'between', value: op === 'between' ? rule.value : rule.value, ...(op === 'between' ? { value2: 'value2' in rule ? rule.value2 ?? rule.value : rule.value + 86400000 } : {}) };
    case 'liked':
      return rule;
  }
}

function errorsFrom(error: unknown): Array<{ ruleIndex: number | null; key: string }> {
  const details = (error as { details?: { errors?: Array<{ ruleIndex: number | null; key: string }> } })?.details;
  return Array.isArray(details?.errors) ? details.errors : [];
}

export function SmartEditor({
  open,
  onClose,
  playlist,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  playlist?: LibPlaylist | null;
  onSaved?: (playlist: LibPlaylist) => void;
}) {
  const version = useLibraryVersion();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [match, setMatch] = useState<'all' | 'any'>('all');
  const [rules, setRules] = useState<SmartRule[]>([defaultRule('genre')]);
  const [limit, setLimit] = useState('');
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    if (!open) return;
    if (playlist?.smartRules) {
      setMatch(playlist.smartRules.match);
      setRules(playlist.smartRules.rules.map((rule) => ({ ...rule })));
      setLimit(playlist.smartRules.limit ? String(playlist.smartRules.limit) : '');
      setName(playlist.name);
      setDescription(playlist.description || '');
    } else {
      setMatch('all');
      setRules([defaultRule('genre')]);
      setLimit('');
      setName('');
      setDescription('');
    }
    setSaveError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, playlist?.id]);

  const rulesObj: SmartRules = useMemo(
    () => ({
      match,
      rules,
      limit: limit.trim() === '' ? null : Number(limit),
    }),
    [match, rules, limit],
  );

  const validationErrors = useMemo(() => validateSmartRules(rulesObj), [rulesObj]);
  const preview = useMemo(() => {
    if (validationErrors.length > 0 || rules.length === 0) return [];
    void version;
    return previewSmartRules(rulesObj);
  }, [rulesObj, validationErrors.length, rules.length, version]);

  const updateRule = (index: number, next: SmartRule) => {
    setRules((current) => current.map((rule, i) => (i === index ? next : rule)));
  };

  const save = async () => {
    if (!name.trim() || validationErrors.length > 0 || busy) return;
    setBusy(true);
    setSaveError('');
    try {
      if (playlist) {
        await updatePlaylist(playlist.id, { name: name.trim(), description, smartRules: rulesObj });
        const saved = getPlaylist(playlist.id);
        if (saved) onSaved?.(saved);
      } else {
        const saved = await createSmartPlaylist(name.trim(), rulesObj, description);
        onSaved?.(saved);
      }
      onClose();
    } catch (error) {
      const details = errorsFrom(error);
      if (details.length > 0) setSaveError(details.map((item) => lt(item.key)).join(' '));
      else setSaveError(libraryErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title={lt('playlist.newSmart')}>
      <form
        className="form-col smart-editor"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label className="field">
          <span className="field-label">{lt('playlist.name')}</span>
          <input className="input" data-autofocus value={name} onChange={(e) => setName(e.target.value)} placeholder={lt('playlist.namePlaceholder')} maxLength={60} autoComplete="off" />
        </label>
        <label className="field">
          <span className="field-label">{lt('playlist.description')}</span>
          <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder={lt('playlist.descriptionPlaceholder')} maxLength={160} autoComplete="off" />
        </label>

        <div className="seg" role="group" aria-label={lt('smart.matchAll')}>
          {(['all', 'any'] as const).map((m) => (
            <button key={m} type="button" className={`seg-item ${match === m ? 'is-active' : ''}`} aria-pressed={match === m} onClick={() => setMatch(m)}>
              {lt(m === 'all' ? 'smart.matchAll' : 'smart.matchAny')}
            </button>
          ))}
        </div>

        <div className="rule-list">
          {rules.map((rule, index) => {
            const ops = OPS[rule.field];
            const numberRule = rule.field === 'year' || rule.field === 'playedCount';
            const dateRule = rule.field === 'addedDate';
            return (
              <div className="rule-row glass glass-1" key={`${index}-${rule.field}`}>
                <div className="rule-line">
                  <select
                    className="input"
                    value={rule.field}
                    aria-label={lt('smart.addRule')}
                    onChange={(e) => updateRule(index, defaultRule(e.target.value as SmartField))}
                  >
                    {FIELDS.map((field) => (
                      <option key={field} value={field}>
                        {lt(`smart.field.${field}`)}
                      </option>
                    ))}
                  </select>
                  {ops.length > 0 && (
                    <select
                      className="input"
                      value={'op' in rule ? rule.op : ''}
                      aria-label={lt('smart.addRule')}
                      onChange={(e) => updateRule(index, changeOp(rule, e.target.value))}
                    >
                      {ops.map((op) => (
                        <option key={op} value={op}>
                          {lt(`smart.op.${op}`)}
                        </option>
                      ))}
                    </select>
                  )}
                  <button type="button" className="icon-btn danger" onClick={() => setRules((current) => current.filter((_, i) => i !== index))} aria-label={lt('smart.removeRule')}>
                    <Icon name="close" size={18} />
                  </button>
                </div>

                {rule.field === 'liked' ? (
                  <select
                    className="input"
                    value={rule.value ? 'true' : 'false'}
                    aria-label={lt('smart.field.liked')}
                    onChange={(e) => updateRule(index, { field: 'liked', value: e.target.value === 'true' })}
                  >
                    <option value="true">{lt('smart.op.true')}</option>
                    <option value="false">{lt('smart.op.false')}</option>
                  </select>
                ) : rule.field === 'genre' || rule.field === 'artist' ? (
                  <input
                    className="input"
                    value={rule.value}
                    onChange={(e) => updateRule(index, { ...rule, value: e.target.value })}
                    placeholder={lt(`smart.field.${rule.field}`)}
                    aria-label={lt(`smart.field.${rule.field}`)}
                    autoComplete="off"
                  />
                ) : dateRule ? (
                  <div className="rule-line">
                    {rule.op === 'between' ? (
                      <>
                        <input
                          className="input"
                          type="date"
                          value={rule.value ? new Date(rule.value).toISOString().slice(0, 10) : ''}
                          onChange={(e) => updateRule(index, { ...rule, value: Date.parse(e.target.value) || 0 })}
                          aria-label={lt('smart.op.between')}
                        />
                        <input
                          className="input"
                          type="date"
                          value={'value2' in rule && rule.value2 ? new Date(rule.value2).toISOString().slice(0, 10) : ''}
                          onChange={(e) => updateRule(index, { ...rule, value2: Date.parse(e.target.value) || 0 })}
                          aria-label={lt('smart.op.between')}
                        />
                      </>
                    ) : (
                      <input
                        className="input"
                        type="number"
                        min={1}
                        step={1}
                        value={rule.value}
                        onChange={(e) => updateRule(index, { ...rule, value: Number(e.target.value) })}
                        aria-label={lt(`smart.field.${rule.field}`)}
                      />
                    )}
                  </div>
                ) : (
                  <div className="rule-line">
                    <input
                      className="input"
                      type="number"
                      step={1}
                      min={numberRule && rule.field === 'year' ? 1000 : 0}
                      value={rule.value}
                      onChange={(e) => updateRule(index, { ...rule, value: Number(e.target.value) })}
                      aria-label={lt(`smart.field.${rule.field}`)}
                    />
                    {'op' in rule && rule.op === 'between' && (
                      <input
                        className="input"
                        type="number"
                        step={1}
                        value={'value2' in rule ? rule.value2 ?? rule.value : rule.value}
                        onChange={(e) => updateRule(index, { ...rule, value2: Number(e.target.value) })}
                        aria-label={lt('smart.op.between')}
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="action-row">
          <button
            type="button"
            className="btn btn-quiet"
            disabled={rules.length >= 12}
            onClick={() => setRules((current) => [...current, defaultRule('genre')])}
          >
            <Icon name="plus" size={16} />
            <span>{lt('smart.addRule')}</span>
          </button>
        </div>

        <label className="field">
          <span className="field-label">{lt('smart.limit')}</span>
          <input className="input" type="number" min={1} step={1} value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="20" />
        </label>

        {validationErrors.length > 0 && (
          <ul className="form-error smart-errors" role="alert">
            {validationErrors.map((item, i) => (
              <li key={`${item.ruleIndex}-${item.key}-${i}`}>{lt(item.key)}</li>
            ))}
          </ul>
        )}
        {saveError && (
          <p className="form-error" role="alert">
            {saveError}
          </p>
        )}

        <div className="smart-preview glass glass-1">
          <p className="set-lead">
            {lt('smart.preview')}: {preview.length}
          </p>
          {preview.length === 0 ? (
            <p className="set-hint">{lt('smart.previewEmpty')}</p>
          ) : (
            <p className="set-hint">{preview.slice(0, 5).map((track) => track.title).join(', ')}</p>
          )}
        </div>

        <div className="sheet-actions">
          <button type="button" className="btn btn-quiet" onClick={onClose}>
            {lt('action.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={!name.trim() || validationErrors.length > 0 || busy}>
            {busy ? '…' : lt('action.save')}
          </button>
        </div>
      </form>
    </Sheet>
  );
}
