'use strict';

const os   = require('os');
const path = require('path');
const fs   = require('fs');

const HISTORY_DIR = path.join(os.homedir(), '.autoreview', 'history');

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

/**
 * Save a completed review to disk.
 * Stored at: ~/.autoreview/history/<repoName>/<id>.json
 *
 * @returns {string} The history record id
 */
function saveReview(results, jobMeta) {
  if (!results) return null;

  var repoName   = (results.repoName   || jobMeta.repo   || 'unknown').replace(/[/\\]/g, '_');
  var branchName = (results.branchName || jobMeta.branch || 'unknown').replace(/[/\\]/g, '_');
  var ts         = new Date().toISOString().replace(/[:.]/g, '-');
  var id         = repoName + '--' + branchName + '--' + ts;

  var dir = path.join(HISTORY_DIR, repoName);
  ensureDir(dir);

  var record = {
    id:           id,
    savedAt:      new Date().toISOString(),
    repo:         repoName,
    branch:       results.branchName || jobMeta.branch,
    baseBranch:   results.baseBranch || jobMeta.base,
    aiProvider:   results.aiProvider,
    stats:        results.stats,
    commentCount: (results.aiComments || []).length,
    results:      results
  };

  fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify(record, null, 2), 'utf8');
  return id;
}

/**
 * List all saved reviews (summaries only, no full results), newest first.
 */
function listAllReviews() {
  if (!fs.existsSync(HISTORY_DIR)) return [];

  var repoDirs;
  try {
    repoDirs = fs.readdirSync(HISTORY_DIR, { withFileTypes: true })
      .filter(function (d) { return d.isDirectory(); })
      .map(function (d) { return d.name; });
  } catch (_) { return []; }

  var all = [];
  for (var i = 0; i < repoDirs.length; i++) {
    var repoDir = path.join(HISTORY_DIR, repoDirs[i]);
    var files;
    try { files = fs.readdirSync(repoDir).filter(function (f) { return f.endsWith('.json'); }); }
    catch (_) { continue; }

    for (var j = 0; j < files.length; j++) {
      try {
        var raw    = fs.readFileSync(path.join(repoDir, files[j]), 'utf8');
        var record = JSON.parse(raw);
        all.push({
          id:           record.id,
          savedAt:      record.savedAt,
          repo:         record.repo,
          branch:       record.branch,
          baseBranch:   record.baseBranch,
          aiProvider:   record.aiProvider,
          stats:        record.stats,
          commentCount: record.commentCount
        });
      } catch (_) { /* skip corrupt */ }
    }
  }

  all.sort(function (a, b) { return new Date(b.savedAt) - new Date(a.savedAt); });
  return all;
}

/**
 * Load a single full review record by id.
 * @returns {object|null}
 */
function loadReview(id) {
  if (!fs.existsSync(HISTORY_DIR)) return null;

  var repoDirs;
  try {
    repoDirs = fs.readdirSync(HISTORY_DIR, { withFileTypes: true })
      .filter(function (d) { return d.isDirectory(); })
      .map(function (d) { return d.name; });
  } catch (_) { return null; }

  for (var i = 0; i < repoDirs.length; i++) {
    var filePath = path.join(HISTORY_DIR, repoDirs[i], id + '.json');
    if (fs.existsSync(filePath)) {
      try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); }
      catch (_) { return null; }
    }
  }
  return null;
}

module.exports = { saveReview, listAllReviews, loadReview };
