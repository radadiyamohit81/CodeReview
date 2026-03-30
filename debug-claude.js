const { execFileSync } = require('child_process');
const os = require('os');
const path = require('path');
const fs = require('fs');

const claudePath = path.join(os.homedir(), '.local', 'bin', 'claude');
const prompt = `
Task:
You MUST review the branch changes entirely.
1. Create a detailed, polite comment for EVERY SINGLE automated finding listed above. DO NOT skip or merge them. Explain what is wrong and how to fix it politely.
2. Ensure the \`line\` property corresponds exactly to the finding. If it's a general issue, omit the \`line\` property.
3. Conduct your own analysis and add more comments for ANY logical or architectural issues you find.
4. IMPORTANT: Your output MUST be EXACTLY ONE valid JSON array. DO NOT format it as markdown. DO NOT wrap it in \`\`\`json. DO NOT add any conversational text before or after it. JUST THE RAW JSON ARRAY.
[
  {
    "filePath": "src/example.js",
    "line": 42,
    "content": "Your polite, markdown formatted explanation here..."
  }
]

Automated finding: file example.js, line 5, Error: Use Vayu.Logger instead of trace.
`;

const promptPath = path.join(os.tmpdir(), `ai_prompt_debug.txt`);
fs.writeFileSync(promptPath, prompt, 'utf8');

try {
  console.log('Running claude...');
  const output = execFileSync(claudePath, ['-p', prompt], {
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe']
  });
  console.log('--- CLAUDE RAW OUTPUT ---');
  console.log(output);
  console.log('-------------------------');
} catch (error) {
  console.error('CLAUDE ERROR');
  console.error(error.message);
  if (error.stderr) console.error(error.stderr.toString());
}
