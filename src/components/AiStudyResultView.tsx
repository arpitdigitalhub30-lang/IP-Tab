import React, { useState } from 'react';
import { CheckCircle2, Eye, EyeOff } from 'lucide-react';
import type { AiStudyResult } from '../types/aiStudy';
import { InteractiveMindMap } from './InteractiveMindMap';

interface AiStudyResultViewProps {
  result: AiStudyResult;
  collapsedIds?: Set<string>;
  onCollapsedIdsChange?: (next: Set<string>) => void;
  showAllMcqAnswers?: boolean;
  onToggleShowAllMcqAnswers?: (next: boolean) => void;
  compact?: boolean;
}

export const AiStudyResultView: React.FC<AiStudyResultViewProps> = ({
  result,
  collapsedIds,
  onCollapsedIdsChange,
  showAllMcqAnswers,
  onToggleShowAllMcqAnswers,
  compact = false,
}) => {
  const [internalShowAll, setInternalShowAll] = useState(false);
  const [revealedQuestions, setRevealedQuestions] = useState<Set<number>>(() => new Set());
  const [pickedOptions, setPickedOptions] = useState<Record<number, number>>({});

  const revealAll = showAllMcqAnswers ?? internalShowAll;
  const setRevealAll = (val: boolean) => {
    if (onToggleShowAllMcqAnswers) {
      onToggleShowAllMcqAnswers(val);
    } else {
      setInternalShowAll(val);
    }
  };

  if (result.task === 'mindmap') {
    return (
      <InteractiveMindMap
        result={result}
        collapsedIds={collapsedIds}
        onCollapsedIdsChange={onCollapsedIdsChange}
        compact={compact}
      />
    );
  }

  if (result.task === 'summary') {
    return (
      <div className="space-y-5 text-slate-900">
        <div>
          <h3 className="text-lg font-bold tracking-tight text-slate-900">{result.title}</h3>
          <p className="mt-1 text-xs text-slate-500">
            Smart Revision Notes · {result.language} · {result.sourceName}
          </p>
          {result.overview && (
            <p className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm leading-relaxed text-slate-700">
              {result.overview}
            </p>
          )}
        </div>

        {result.sections.map((sec, idx) => (
          <section key={idx} className="space-y-2 border-t border-slate-200 pt-4">
            <h4 className="text-sm font-bold text-slate-900">
              {String(idx + 1).padStart(2, '0')}. {sec.heading}
            </h4>
            <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700">
              {sec.bullets.map((b, bIdx) => (
                <li key={bIdx}>{b}</li>
              ))}
            </ul>
          </section>
        ))}

        {result.keyDefinitions.length > 0 && (
          <section className="space-y-2.5 border-t border-slate-200 pt-4">
            <h4 className="text-sm font-bold text-slate-900">Key Definitions &amp; Terms</h4>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {result.keyDefinitions.map((d, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-sm"
                >
                  <div className="font-semibold text-slate-900">{d.term}</div>
                  <div className="mt-1 text-xs leading-relaxed text-slate-600">{d.meaning}</div>
                </div>
              ))}
            </div>
          </section>
        )}

        {result.formulasAndFacts.length > 0 && (
          <section className="space-y-2 border-t border-slate-200 pt-4">
            <h4 className="text-sm font-bold text-slate-900">
              Important Formulas, Dates &amp; Exam Highlights
            </h4>
            <ul className="space-y-1.5 text-sm text-slate-800">
              {result.formulasAndFacts.map((item, idx) => (
                <li
                  key={idx}
                  className="font-mono-tabular rounded-lg border border-sky-200/80 bg-sky-50/60 px-3 py-2 text-[13px]"
                >
                  {item}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    );
  }

  if (result.task === 'mcqs') {
    return (
      <div className="space-y-4 text-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-bold tracking-tight text-slate-900">{result.title}</h3>
            <p className="text-xs text-slate-500">
              {result.questions.length} Practice Questions · {result.language}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setRevealAll(!revealAll)}
            className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
          >
            {revealAll ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            <span>{revealAll ? 'Hide All Answers' : 'Reveal All Answers'}</span>
          </button>
        </div>

        <div className="space-y-3">
          {result.questions.map((q, qIdx) => {
            const isRevealed = revealAll || revealedQuestions.has(qIdx);
            const picked = pickedOptions[qIdx];

            return (
              <div
                key={qIdx}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs"
              >
                <div className="text-sm font-semibold leading-snug text-slate-900">
                  <span className="font-mono-tabular mr-1.5 text-sky-700">Q{qIdx + 1}.</span>
                  {q.question}
                </div>

                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {q.options.map((opt, oIdx) => {
                    const letter = ['A', 'B', 'C', 'D'][oIdx] || String(oIdx + 1);
                    const isCorrect = oIdx === q.correctIndex;
                    const isPicked = picked === oIdx;

                    let styleClass =
                      'border-slate-200 bg-slate-50/70 text-slate-800 hover:bg-slate-100';
                    if (isRevealed && isCorrect) {
                      styleClass =
                        'border-emerald-500 bg-emerald-50 text-emerald-900 font-semibold';
                    } else if (isRevealed && isPicked && !isCorrect) {
                      styleClass = 'border-rose-400 bg-rose-50 text-rose-900';
                    } else if (isPicked) {
                      styleClass = 'border-sky-500 bg-sky-50 text-sky-900 font-medium';
                    }

                    return (
                      <button
                        key={oIdx}
                        type="button"
                        onClick={() =>
                          setPickedOptions((prev) => ({ ...prev, [qIdx]: oIdx }))
                        }
                        className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-left text-xs leading-relaxed transition-colors ${styleClass}`}
                      >
                        <span className="font-mono-tabular font-bold">{letter}.</span>
                        <span className="flex-1">{opt}</span>
                        {isRevealed && isCorrect && (
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-3 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setRevealedQuestions((prev) => {
                        const next = new Set(prev);
                        if (next.has(qIdx)) next.delete(qIdx);
                        else next.add(qIdx);
                        return next;
                      })
                    }
                    className="text-xs font-semibold text-sky-700 hover:text-sky-800"
                  >
                    {isRevealed ? 'Hide Answer' : 'Show Answer & Explanation'}
                  </button>
                </div>

                {isRevealed && (
                  <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs leading-relaxed text-emerald-950">
                    <span className="font-bold">
                      Correct: {['A', 'B', 'C', 'D'][q.correctIndex]}
                    </span>
                    {q.explanation ? ` — ${q.explanation}` : ''}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (result.task === 'oneliners') {
    return (
      <div className="space-y-4 text-slate-900">
        <div>
          <h3 className="text-lg font-bold tracking-tight text-slate-900">{result.title}</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            {result.points.length} Quick Recap Points · {result.language}
          </p>
        </div>

        <ol className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
          {result.points.map((pt, idx) => (
            <li key={idx} className="flex items-start gap-3 px-4 py-3 text-sm leading-relaxed">
              <span className="font-mono-tabular w-6 shrink-0 font-bold text-sky-700">
                {String(idx + 1).padStart(2, '0')}.
              </span>
              <div className="min-w-0 flex-1 text-slate-800">
                {pt.category && (
                  <span className="mr-1.5 text-xs font-semibold text-slate-500">
                    {pt.category} ·
                  </span>
                )}
                <span>{pt.fact}</span>
              </div>
            </li>
          ))}
        </ol>
      </div>
    );
  }

  // Custom request output
  return (
    <div className="space-y-5 text-slate-900">
      <div>
        <h3 className="text-lg font-bold tracking-tight text-slate-900">{result.title}</h3>
        <p className="mt-0.5 text-xs text-slate-500">
          Custom Output · {result.language} · {result.instruction}
        </p>
      </div>

      {result.sections.map((sec, idx) => (
        <section key={idx} className="space-y-2.5 border-t border-slate-200 pt-4">
          <h4 className="text-sm font-bold text-slate-900">{sec.heading}</h4>
          {sec.body && (
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{sec.body}</p>
          )}
          {sec.bullets && sec.bullets.length > 0 && (
            <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700">
              {sec.bullets.map((b, bIdx) => (
                <li key={bIdx}>{b}</li>
              ))}
            </ul>
          )}
          {sec.table && (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full border-collapse text-left text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-100 font-semibold text-slate-900">
                    {sec.table.headers.map((h, hIdx) => (
                      <th key={hIdx} className="border-b border-slate-200 px-3 py-2">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {sec.table.rows.map((row, rIdx) => (
                    <tr key={rIdx} className="even:bg-slate-50/60">
                      {row.map((cell, cIdx) => (
                        <td key={cIdx} className="px-3 py-2 text-slate-700">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}
    </div>
  );
};
