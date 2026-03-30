const { generateAIReview } = require('./src/ai-reviewer');
generateAIReview('myrepo', 'mybranch', 'fake-diff.txt', [{ruleId: 'no-var', filePath: 'test.js', line: 2, message: 'Do not use var'}])
.then(console.log).catch(console.error);
