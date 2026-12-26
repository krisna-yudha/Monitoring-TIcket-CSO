import { CheckCircle2, ChevronRight } from 'lucide-react';

export interface CxWizardStepTrailItem {
  id: string;
  label: string;
}

interface CxWizardStepTrailProps {
  steps: CxWizardStepTrailItem[];
  currentStepId: string;
  onSelectStep: (stepId: string) => void;
}

export function formatWizardStepShortLabel(rawTitle: string): string {
  return rawTitle.replace(/^Bagian\s+\d+[a-z]?:\s*/i, '').trim();
}

export function CxWizardStepTrail({
  steps,
  currentStepId,
  onSelectStep,
}: CxWizardStepTrailProps) {
  if (steps.length === 0) return null;
  const activeIdx = Math.max(
    0,
    steps.findIndex((s) => s.id === currentStepId),
  );

  return (
    <nav
      aria-label="Jejak slide form"
      className="rounded-xl border border-border bg-slate-50/80 px-3.5 py-2.5"
    >
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="font-semibold text-slate-600">Jejak Slide Form</span>
        <span className="rounded-full bg-white px-2 py-0.5 font-semibold text-primary ring-1 ring-border">
          Slide {activeIdx + 1} dari {steps.length}
        </span>
      </div>
      <ol className="flex flex-wrap items-center gap-1.5">
        {steps.map((step, idx) => {
          const isVisited = idx < activeIdx;
          const isCurrent = idx === activeIdx;
          return (
            <li key={step.id} className="inline-flex items-center gap-1.5">
              {idx > 0 ? (
                <ChevronRight
                  className="h-3.5 w-3.5 shrink-0 text-slate-400"
                  aria-hidden="true"
                />
              ) : null}
              {isVisited ? (
                <button
                  type="button"
                  onClick={() => onSelectStep(step.id)}
                  title={`Kembali ke slide ${idx + 1}: ${step.label}`}
                  aria-label={`Kembali ke slide ${step.label}`}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 transition-colors hover:bg-emerald-100"
                >
                  <CheckCircle2
                    className="h-3 w-3 shrink-0 text-emerald-600"
                    aria-hidden="true"
                  />
                  <span>{step.label}</span>
                </button>
              ) : isCurrent ? (
                <span
                  aria-current="step"
                  className="inline-flex items-center rounded-md bg-primary px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-2xs"
                >
                  {idx + 1}. {step.label}
                </span>
              ) : (
                <span className="inline-flex items-center rounded-md border border-dashed border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-400">
                  {step.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
