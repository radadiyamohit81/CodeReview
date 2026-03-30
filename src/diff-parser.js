const { detectLanguage } = require('./config');

/**
 * Parse a unified diff string into structured file change objects.
 *
 * Each file entry contains:
 *   - path: file path
 *   - language: detected language
 *   - status: added | modified | deleted | renamed
 *   - additions: array of { lineNumber, content }
 *   - deletions: array of { lineNumber, content }
 *   - hunks: array of hunk objects
 *
 * @param {string} diffText - Raw unified diff output from git
 * @returns {object} Parsed diff with files array
 */
function parseDiff(diffText) {
  if (!diffText || !diffText.trim()) {
    return { files: [], totalAdditions: 0, totalDeletions: 0 };
  }

  const files = [];
  let totalAdditions = 0;
  let totalDeletions = 0;

  // Split into file-level chunks. Each chunk starts with "diff --git"
  const fileChunks = diffText.split(/^diff --git /m).filter(Boolean);

  for (const chunk of fileChunks) {
    const file = parseFileChunk(chunk);
    if (file) {
      files.push(file);
      totalAdditions += file.additions.length;
      totalDeletions += file.deletions.length;
    }
  }

  return { files, totalAdditions, totalDeletions };
}

/**
 * Parse a single file's diff chunk
 */
function parseFileChunk(chunk) {
  const lines = chunk.split('\n');

  // First line: "a/path/to/file b/path/to/file"
  const headerMatch = lines[0].match(/a\/(.+?)\s+b\/(.+)/);
  if (!headerMatch) return null;

  const oldPath = headerMatch[1];
  const newPath = headerMatch[2];
  const filePath = newPath;

  // Detect file status
  let status = 'modified';
  if (chunk.includes('new file mode')) status = 'added';
  else if (chunk.includes('deleted file mode')) status = 'deleted';
  else if (oldPath !== newPath) status = 'renamed';

  // Detect binary files
  if (chunk.includes('Binary files') || chunk.includes('GIT binary patch')) {
    return {
      path: filePath,
      oldPath: oldPath !== newPath ? oldPath : null,
      language: detectLanguage(filePath),
      status,
      isBinary: true,
      additions: [],
      deletions: [],
      hunks: []
    };
  }

  const hunks = [];
  const additions = [];
  const deletions = [];
  let currentHunk = null;

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];

    // Hunk header: @@ -oldStart,oldCount +newStart,newCount @@
    const hunkMatch = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)/);
    if (hunkMatch) {
      currentHunk = {
        oldStart: parseInt(hunkMatch[1], 10),
        oldCount: parseInt(hunkMatch[2] || '1', 10),
        newStart: parseInt(hunkMatch[3], 10),
        newCount: parseInt(hunkMatch[4] || '1', 10),
        header: hunkMatch[5] ? hunkMatch[5].trim() : '',
        lines: []
      };
      hunks.push(currentHunk);
      continue;
    }

    if (!currentHunk) continue;

    // Skip diff metadata lines
    if (line.startsWith('\\')) continue; // "\ No newline at end of file"

    if (line.startsWith('+')) {
      // Added line
      const content = line.substring(1);
      const lineNumber = currentHunk.newStart + currentHunk.lines.filter(
        l => l.type === 'add' || l.type === 'context'
      ).length;

      additions.push({ lineNumber, content });
      currentHunk.lines.push({ type: 'add', lineNumber, content });

    } else if (line.startsWith('-')) {
      // Deleted line
      const content = line.substring(1);
      const lineNumber = currentHunk.oldStart + currentHunk.lines.filter(
        l => l.type === 'del' || l.type === 'context'
      ).length;

      deletions.push({ lineNumber, content });
      currentHunk.lines.push({ type: 'del', lineNumber, content });

    } else if (line.startsWith(' ')) {
      // Context line
      const content = line.substring(1);
      currentHunk.lines.push({ type: 'context', content });
    }
  }

  return {
    path: filePath,
    oldPath: oldPath !== newPath ? oldPath : null,
    language: detectLanguage(filePath),
    status,
    isBinary: false,
    additions,
    deletions,
    hunks
  };
}

/**
 * Get a context window of lines around a specific addition.
 * Useful for rules that need surrounding context.
 *
 * @param {object} file - Parsed file object
 * @param {number} targetLine - The line number to get context for
 * @param {number} windowSize - Number of lines before/after
 * @returns {array} Array of { lineNumber, content, type }
 */
function getContextWindow(file, targetLine, windowSize = 3) {
  const allLines = [];

  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      if (line.lineNumber) {
        allLines.push(line);
      }
    }
  }

  return allLines.filter(
    l => l.lineNumber >= targetLine - windowSize &&
         l.lineNumber <= targetLine + windowSize
  );
}

module.exports = {
  parseDiff,
  getContextWindow
};
