const { reviewBranch } = require('./src/reviewer');
require('dotenv').config(); // if they had one, just in case

reviewBranch({
  repoPath: '/Users/mohit.radadiya/Desktop/Repository/vayu',
  repoName: 'vayu',
  branch: 'BZ-498-change-the-revoke-flow',
  baseBranch: 'origin/beta',
  config: { useAI: true, maxIssuesPerFile: 50, maxTotalIssues: 100, severity: 'info', reposDirectory: '/Users/mohit.radadiya/Desktop/Repository' }
}).then(console.log).catch(console.error);
