import type { GroupSuggestion, SchemaSuggestion, TypeSuggestion } from '../lib/schemaReview.ts';

interface SchemaReviewProps {
  suggestions: SchemaSuggestion[];
  onTitle: (id: string, title: string) => void;
  onAccept: (suggestion: SchemaSuggestion) => void;
  onIgnore: (id: string) => void;
  onAcceptAll: () => void;
  onSkip: () => void;
}

const confidenceLabel = (confidence: GroupSuggestion['confidence']) => (confidence === 'high' ? '高置信' : '需核对');

function GroupRow({ suggestion, onTitle, onAccept, onIgnore }: { suggestion: GroupSuggestion; onTitle: SchemaReviewProps['onTitle']; onAccept: SchemaReviewProps['onAccept']; onIgnore: SchemaReviewProps['onIgnore'] }) {
  return (
    <div className="structure-suggestion">
      <div>
        <div className="structure-suggest-head">
          <b className="structure-suggest-title">建议合并为量表组</b>
          <span className="structure-confidence">{confidenceLabel(suggestion.confidence)}</span>
        </div>
        <p className="structure-evidence">{suggestion.evidence.join(' · ')}</p>
        <label className="structure-title-row">
          <span>组名</span>
          <input value={suggestion.title} onChange={(e) => onTitle(suggestion.id, e.target.value)} aria-label="题组名称" />
        </label>
      </div>
      <div className="structure-actions">
        <button type="button" className="btn small ghost" onClick={() => onAccept(suggestion)}>
          接受
        </button>
        <button type="button" className="link" onClick={() => onIgnore(suggestion.id)}>
          忽略
        </button>
      </div>
    </div>
  );
}

function TypeRow({ suggestion, onAccept, onIgnore }: { suggestion: TypeSuggestion; onAccept: SchemaReviewProps['onAccept']; onIgnore: SchemaReviewProps['onIgnore'] }) {
  return (
    <div className="structure-suggestion">
      <div>
        <div className="structure-suggest-head">
          <b className="structure-suggest-title">建议修正题型</b>
          <span className="structure-confidence">{confidenceLabel(suggestion.confidence)}</span>
        </div>
        <p className="structure-evidence">
          {suggestion.title}：单选 → 数值 · {suggestion.evidence.join(' · ')}
        </p>
      </div>
      <div className="structure-actions">
        <button type="button" className="btn small ghost" onClick={() => onAccept(suggestion)}>
          接受
        </button>
        <button type="button" className="link" onClick={() => onIgnore(suggestion.id)}>
          忽略
        </button>
      </div>
    </div>
  );
}

export function SchemaReview({ suggestions, onTitle, onAccept, onIgnore, onAcceptAll, onSkip }: SchemaReviewProps) {
  return (
    <div className="structure-review">
      <p className="hint">这些是结构建议，不会直接修改数据。接受后仍可在工作台拆分、改题型或标反向。</p>
      {suggestions.map((suggestion) =>
        suggestion.kind === 'group' ? (
          <GroupRow key={suggestion.id} suggestion={suggestion} onTitle={onTitle} onAccept={onAccept} onIgnore={onIgnore} />
        ) : (
          <TypeRow key={suggestion.id} suggestion={suggestion} onAccept={onAccept} onIgnore={onIgnore} />
        ),
      )}
      <div className="modal-actions">
        <button type="button" className="btn ghost" onClick={onSkip}>
          跳过，进入工作台
        </button>
        <button type="button" className="btn primary" onClick={onAcceptAll}>
          全部按建议应用
        </button>
      </div>
    </div>
  );
}
