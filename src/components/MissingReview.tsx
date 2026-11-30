import { useState } from 'react';
import type { MissingCandidate } from '../types.ts';

interface MissingReviewProps {
  candidates: MissingCandidate[];
  onApply: (candidates: MissingCandidate[]) => void;
  onSkip: () => void;
}

export function MissingReview({ candidates, onApply, onSkip }: MissingReviewProps) {
  const [selected, setSelected] = useState(() => new Set(candidates.map((c) => c.id)));
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="clean-form">
      <p className="hint">
        这些值可能是未答码，而不是有效答案。确认前不会修改原始数据；确认后只清空选中列里的这些码，并重新推断题型和题组。
      </p>
      {candidates.map((candidate) => {
        const first = candidate.questionIds[0];
        const last = candidate.questionIds[candidate.questionIds.length - 1];
        return (
          <label key={candidate.id} className="structure-suggestion">
            <input
              type="checkbox"
              checked={selected.has(candidate.id)}
              onChange={() => toggle(candidate.id)}
              aria-label={`把 ${first}–${last} 的未答码按缺失处理`}
            />
            <div>
              <div className="structure-suggest-head">
                <b className="structure-suggest-title">
                  {first}–{last}
                </b>
                <span className="structure-confidence">{candidate.questionIds.length} 列</span>
              </div>
              <p className="structure-evidence">
                候选码：{candidate.codes.join(' / ')} · {candidate.evidence.join(' · ')}
              </p>
            </div>
          </label>
        );
      })}
      <div className="modal-actions">
        <button type="button" className="btn ghost" onClick={onSkip}>
          保持原值
        </button>
        <button
          type="button"
          className="btn primary"
          onClick={() => onApply(candidates.filter((c) => selected.has(c.id)))}
          disabled={selected.size === 0}
        >
          按选中项处理并继续
        </button>
      </div>
    </div>
  );
}
