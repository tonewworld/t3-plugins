'use strict';
const { select } = require('./model');

// The picker uses only local paths, line numbers and snippets. The model
// may recommend a candidate by ID, but cannot supply a location or UI text.
function decide(answer, candidates, mode, threshold = 85) {
  const ids = answer?.ids;
  select(ids, candidates, mode);
  const value = answer.confidence;
  const confidence = Number.isInteger(value) && value >= 0 && value <= 100 ? value : undefined;
  if (mode === 'references' || !ids.length || (confidence !== undefined && confidence >= threshold)) {
    return { ids, confidence, decision: 'model' };
  }
  return { ids, confidence, decision: 'confirm' };
}

function choices(candidates, payload, recommended) {
  return candidates.map(({ row, col }, i) => {
    const [id, file, snippet] = payload.candidates[i];
    return {
      id, label: file + ':' + (row + 1) + ':' + (col + 1),
      description: id === recommended ? '模型推荐' : '',
      detail: snippet
    };
  }).sort((a, b) => Number(b.id === recommended) - Number(a.id === recommended));
}

module.exports = { decide, choices };
