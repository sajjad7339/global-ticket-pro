export const MATCH_SCORE_MAX_LENGTH = 120;

export function normalizeMatchScoreSummary(raw?: string | null): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n]+/g, ' ').trim();
}

export function validateMatchScoreSummary(raw?: string | null): string | null {
  const normalized = normalizeMatchScoreSummary(raw);
  if (normalized.length > MATCH_SCORE_MAX_LENGTH) {
    return `Score / result must be ${MATCH_SCORE_MAX_LENGTH} characters or fewer.`;
  }
  return null;
}

export function buildMatchScoreCreateField(raw?: string | null): { scoreSummary?: string } {
  const normalized = normalizeMatchScoreSummary(raw);
  if (!normalized) return {};
  const err = validateMatchScoreSummary(normalized);
  if (err) {
    throw new Error(err);
  }
  return { scoreSummary: normalized };
}

export function buildMatchScoreUpdateField<T>(
  raw: string | undefined,
  deleteMarker: T
): { scoreSummary?: string | T } {
  if (raw === undefined) return {};
  const normalized = normalizeMatchScoreSummary(raw);
  if (!normalized) {
    return { scoreSummary: deleteMarker };
  }
  const err = validateMatchScoreSummary(normalized);
  if (err) {
    throw new Error(err);
  }
  return { scoreSummary: normalized };
}
