import type { FieldValidation } from '../utils/formValidation';

export function getValidatedInputClass(
  validation: FieldValidation,
  baseClass = 'w-full px-3 py-2 text-sm border rounded-lg focus:outline-none transition-colors'
): string {
  const stateClass = validation.showError
    ? 'border-red-500 focus:border-red-500 bg-red-50/25 pe-8'
    : validation.showSuccess
      ? 'border-emerald-500 focus:border-emerald-500 pe-8'
      : 'border-slate-200 focus:border-[#2563EB]';
  return `${baseClass} ${stateClass}`;
}

export function RequiredMark() {
  return (
    <span className="text-red-500 ms-0.5" aria-hidden="true">
      *
    </span>
  );
}

export function FieldStatusIcon({
  validation,
  multiline = false,
}: {
  validation: FieldValidation;
  multiline?: boolean;
}) {
  if (!validation.showError && !validation.showSuccess) return null;
  return (
    <span
      className={`pointer-events-none absolute end-2.5 ${
        multiline ? 'top-2.5' : 'top-1/2 -translate-y-1/2'
      } text-xs leading-none select-none`}
      aria-label={validation.showError ? 'Invalid field' : 'Valid field'}
      title={validation.error || 'Completed'}
    >
      {validation.showError ? (
        <span className="text-red-600 font-bold">❌</span>
      ) : (
        <span className="text-emerald-600 font-extrabold text-sm">✓</span>
      )}
    </span>
  );
}

export function FieldErrorText({ validation }: { validation: FieldValidation }) {
  if (!validation.showError || !validation.error) return null;
  return (
    <p role="alert" className="mt-1 text-[11px] font-medium text-red-600 leading-snug">
      {validation.error}
    </p>
  );
}
