/** The text of the comment on a pull request. No imports of packages: see result.ts. */
import { LIMITS, oneLine, passed, type CheckResult } from './result.ts';

export const MARKER = '<!-- ymyr-object-check -->';
/** A comment of GitHub holds 65536 characters. */
const MAX_DETAILS = 50_000;

export interface CommentFacts {
  runUrl: string;
  /** The pull request changes .github/, so it can change what its check says. */
  workflowsChanged: boolean;
}

/** A code block that the text cannot close: there, no Markdown, HTML, link or mention works. */
export function codeBlock(lines: readonly string[]): string {
  let text = lines.join('\n');
  if (text.length > MAX_DETAILS) text = `${text.slice(0, MAX_DETAILS)}\n… (cut: run the check on your computer to see all)`;
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `${fence}text\n${text}\n${fence}`;
}

function details({ objects, more }: CheckResult): string[] {
  const lines = objects.flatMap((o) => [
    `${o.problems.length || o.more ? 'Not yet' : 'OK'}: ${oneLine(o.folder, LIMITS.folder)}`,
    ...o.problems.flatMap((p) => [`  problem: ${oneLine(p.where)}: ${oneLine(p.problem)}`, `  how to correct it: ${oneLine(p.fix)}`]),
    ...(o.more ? [`  and ${o.more} more problem(s)`] : []),
  ]);
  return more ? [...lines, `Not checked: ${more} more folder(s). Send fewer objects in one pull request.`] : lines;
}

/** `result`: undefined when the newest check left nothing that can be read. */
export function commentBody(result: CheckResult | undefined, { runUrl, workflowsChanged }: CommentFacts): string {
  const blocks = [MARKER, '## Object check'];
  if (workflowsChanged) blocks.push('**Maintainers:** this pull request changes files in `.github/`, so this result can be wrong. Look at those changes.');
  if (!result) blocks.push('The newest check did not finish, or its result could not be read. Look at the run.');
  else if (!result.objects.length && !result.more) blocks.push('This pull request changes no object any more.');
  else {
    blocks.push(
      passed(result)
        ? 'All changed objects pass the check. A person still has to look: no readable brand, no face, no number plate, no private home.'
        : 'Some objects do not pass yet. Correct each problem and push again. To check on your computer: `npm run objects -- check`.',
      codeBlock(details(result)),
    );
  }
  blocks.push(`[The run of this check](${runUrl})`);
  return blocks.join('\n\n');
}
