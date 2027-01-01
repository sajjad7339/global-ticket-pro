import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  MATCH_SCORE_MAX_LENGTH,
  buildMatchScoreCreateField,
  buildMatchScoreUpdateField,
  normalizeMatchScoreSummary,
  validateMatchScoreSummary,
} from '../src/utils/matchScore.ts';

const REGRESSION_SCORE = 'faisalabad tigers 180/5 vs faisalabad shaheen 175/8';

test('preserves complete 51-char score including trailing digit "8"', () => {
  assert.equal(REGRESSION_SCORE.length, 51);
  assert.equal(REGRESSION_SCORE.endsWith('175/8'), true);

  assert.equal(normalizeMatchScoreSummary(REGRESSION_SCORE), REGRESSION_SCORE);
  assert.equal(validateMatchScoreSummary(REGRESSION_SCORE), null);

  const createPayload = buildMatchScoreCreateField(REGRESSION_SCORE);
  assert.deepEqual(createPayload, { scoreSummary: REGRESSION_SCORE });
  assert.equal(createPayload.scoreSummary?.length, 51);
  assert.equal(createPayload.scoreSummary?.endsWith('175/8'), true);

  const DELETE_SENTINEL = Symbol('deleteField');
  const updatePayload = buildMatchScoreUpdateField(REGRESSION_SCORE, DELETE_SENTINEL);
  assert.deepEqual(updatePayload, { scoreSummary: REGRESSION_SCORE });
  assert.equal(updatePayload.scoreSummary, REGRESSION_SCORE);
});

test('trims surrounding whitespace and normalizes pasted newlines without dropping trailing digits', () => {
  const padded = `  ${REGRESSION_SCORE}  \n`;
  assert.equal(normalizeMatchScoreSummary(padded), REGRESSION_SCORE);
  assert.deepEqual(buildMatchScoreCreateField(padded), { scoreSummary: REGRESSION_SCORE });

  const multiline = 'faisalabad tigers 180/5\nvs faisalabad shaheen 175/8';
  assert.equal(normalizeMatchScoreSummary(multiline), REGRESSION_SCORE);
});

test('handles empty, undefined, and cleared score summaries cleanly', () => {
  const DELETE_SENTINEL = Symbol('deleteField');
  assert.deepEqual(buildMatchScoreCreateField(''), {});
  assert.deepEqual(buildMatchScoreCreateField('   '), {});
  assert.deepEqual(buildMatchScoreCreateField(undefined), {});

  assert.deepEqual(buildMatchScoreUpdateField(undefined, DELETE_SENTINEL), {});
  assert.deepEqual(buildMatchScoreUpdateField('', DELETE_SENTINEL), { scoreSummary: DELETE_SENTINEL });
  assert.deepEqual(buildMatchScoreUpdateField('   ', DELETE_SENTINEL), { scoreSummary: DELETE_SENTINEL });
});

test('accepts scores up to 120 characters and rejects >120 instead of silently truncating', () => {
  assert.equal(MATCH_SCORE_MAX_LENGTH, 120);
  const exact120 = 'A'.repeat(119) + '8';
  assert.equal(exact120.length, 120);
  assert.equal(validateMatchScoreSummary(exact120), null);
  assert.deepEqual(buildMatchScoreCreateField(exact120), { scoreSummary: exact120 });

  const over120 = 'A'.repeat(120) + '8';
  assert.equal(over120.length, 121);
  assert.match(validateMatchScoreSummary(over120) ?? '', /120 characters or fewer/);
  assert.throws(() => buildMatchScoreCreateField(over120), /120 characters or fewer/);
  assert.throws(() => buildMatchScoreUpdateField(over120, Symbol('del')), /120 characters or fewer/);
});

test('UI and service pipeline use matchScore helpers and render full scoreSummary without clipping', () => {
  const root = process.cwd();
  const files = {
    ops: fs.readFileSync(path.join(root, 'src/components/TournamentOpsPanel.tsx'), 'utf8'),
    svc: fs.readFileSync(path.join(root, 'src/services/firestoreService.ts'), 'utf8'),
    hub: fs.readFileSync(path.join(root, 'src/components/SellerAndPlayerViews.tsx'), 'utf8'),
    detail: fs.readFileSync(path.join(root, 'src/components/EventDetailView.tsx'), 'utf8'),
  };

  assert.equal(files.ops.includes('maxLength={MATCH_SCORE_MAX_LENGTH}'), true);
  assert.equal(files.ops.includes('normalizeMatchScoreSummary(scoreSummary)'), true);
  assert.equal(files.ops.includes('Score: {m.scoreSummary}'), true);

  assert.equal(files.svc.includes('buildMatchScoreCreateField(input.scoreSummary)'), true);
  assert.equal(files.svc.includes('buildMatchScoreUpdateField(updates.scoreSummary, deleteField())'), true);
  assert.equal(files.svc.includes('scoreSummary.trim().slice(0, 50)'), false);

  assert.equal(files.hub.includes('Score: {m.scoreSummary}'), true);
  assert.equal(files.detail.includes('Result: {m.scoreSummary}'), true);

  for (const [name, content] of Object.entries({ ops: files.ops, hub: files.hub, detail: files.detail })) {
    const scoreLines = content
      .split('\n')
      .filter((line) => line.includes('m.scoreSummary'));
    assert.ok(scoreLines.length > 0, `${name} should reference m.scoreSummary`);
    for (const line of scoreLines) {
      assert.equal(line.includes('truncate'), false, `${name} must not truncate scoreSummary`);
      assert.equal(line.includes('line-clamp'), false, `${name} must not line-clamp scoreSummary`);
    }
  }
});
