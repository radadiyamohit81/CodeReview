const { execFile } = require('child_process');
const util = require('util');
const execFileAsync = util.promisify(execFile);
const fs = require('fs');
const path = require('path');
const os = require('os');

/**
 * Invokes the local Claude CLI to generate a final, unified review based on our findings and the diff.
 * Expects claude CLI to be in PATH or ~/.local/bin/claude.
 */
async function generateAIReview(repoName, branchName, diffOutputPath, findings) {
  // Try to find the claude executable
  let claudePath = 'claude';
  try {
    const localBinClaude = path.join(os.homedir(), '.local', 'bin', 'claude');
    if (fs.existsSync(localBinClaude)) {
      claudePath = localBinClaude;
    }
  } catch (err) {}

  // Read the raw diff
  let diffContent = '';
  try {
    diffContent = fs.readFileSync(diffOutputPath, 'utf8');
  } catch (err) {
    throw new Error('Could not read diff file for AI review: ' + err.message);
  }

  // Formatting findings into a concise list to save context window
  const findingsSummary = findings.map(f => {
    return `- [${f.ruleId}] ${f.filePath}:${f.line || 'root'} - ${f.message}. (Suggested fix: ${f.suggestion || 'None'})`;
  }).join('\n');

  const prompt = `
You are an expert Principal Engineer performing a code review for PR branch '${branchName}' in the '${repoName}' repository.
You are an expert, strict code reviewer. You MUST review the branch changes entirely based on the provided Git Diff and automated findings.

Here are the automated linter findings identifying architecture and style violations:
${findingsSummary ? findingsSummary : 'No automated violations found.'}

Here is the Git Diff:
\`\`\`diff
${diffContent} 
\`\`\`

Task:
STRICT INSTRUCTIONS:
1. Focus ONLY on the actual code changes. DO NOT generate generic examples (like "example of x y"). All suggestions MUST be highly specific to the exact code in the diff.
2. EVERY comment MUST have a specific \`filePath\` and an exact \`line\` number that precisely exists in the ADDED (+) or MODIFIED lines of the diff. Do not comment on unmodified lines.
3. Keep your comments concise, polite, and directly related to the actual code changes.
4. Create a comment for EVERY SINGLE automated finding listed above, ensuring the file and line match perfectly.
5. IMPORTANT: Your output MUST be EXACTLY ONE valid JSON array. DO NOT format it as markdown. DO NOT wrap it in \`\`\`json. DO NOT add any conversational text before or after it. JUST THE RAW JSON ARRAY.
[
  {
    "filePath": "src/exact/path/to/file.hs",
    "line": 42,
    "content": "Your polite, highly specific explanation and actionable fix based ONLY on the actual code."
  }
]
`;

  try {
    // Write prompt to a temporary file to avoid command-line length limits
    const promptPath = path.join(os.tmpdir(), `ai_prompt_${Date.now()}.txt`);
    fs.writeFileSync(promptPath, prompt, 'utf8');

    console.log(`   invoking ${claudePath} -p (this may take 1-2 minutes)...`);
    
    // Inject custom LiteLLM Grid configuration
    const claudeEnv = {
      ...process.env,
      LITE_LLM: "1",
      LITE_LLM_URL: "https://grid.ai.juspay.net",
      LITE_LLM_API_KEY: process.env.JUSPAY_API_KEY || "sk-4DQ0Sbvpegx1GVxv6vTmkg",
      LITE_LLM_MODEL: "glm-latest",
      CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS: "1",
      // Unset GCP vars from the environment
      GEMINI_API_KEY: "",
      GOOGLE_CLOUD_PROJECT: "",
      GOOGLE_APPLICATION_CREDENTIALS: "",
      CLAUDE_CODE_USE_VERTEX: "",
      CLOUD_ML_REGION: "",
      GOOGLE_VERTEX_PROJECT: "",
      ANTHROPIC_VERTEX_PROJECT_ID: "",
      DISABLE_INTERLEAVED_THINKING: "true",
      API_TIMEOUT_MS: "600000",
      BASH_MAX_TIMEOUT_MS: "300000"
    };

    const procPromise = execFileAsync(claudePath, ['-p', prompt], {
      encoding: 'utf8',
      timeout: 300000, // 5 minutes (300s) timeout to align with large grid model
      env: claudeEnv
    });

    // Close stdin immediately to prevent Claude CLI from hanging for 3s printing the 'no stdin data' warning
    if (procPromise.child && procPromise.child.stdin) {
      procPromise.child.stdin.end();
    }

    const { stdout } = await procPromise;

    const output = stdout;

    console.log('\n--- RAW AI OUTPUT START ---');
    console.log(output.trim().substring(0, 1500) + (output.length > 1500 ? '...\n[TRUNCATED]' : ''));
    console.log('--- RAW AI OUTPUT END ---\n');

    // Cleanup prompt
    try { fs.unlinkSync(promptPath); } catch (e) {}

    // Extract JSON even if Claude disobeyed and wrapped in markdown
    const jsonMatch = output.match(/\[\s*\{[\s\S]*\}\s*\]/);
    if (jsonMatch) {
      try {
        return JSON.parse(jsonMatch[0]);
      } catch (parseError) {
        console.warn('AI Output contained a JSON-like block but failed to parse:', parseError.message);
        return [];
      }
    } else {
      console.warn('AI Output did not contain valid JSON array. Output snippet:', output.substring(0, 200));
      return [];
    }
  } catch (error) {
    if (error.code === 'ETIMEDOUT') {
      throw new Error('AI Review timed out (120s).');
    }
    const stderr = error.stderr ? error.stderr.toString() : '';
    throw new Error(`AI CLI failed: ${error.message}\n${stderr}`);
  }
}

module.exports = {
  generateAIReview
};
