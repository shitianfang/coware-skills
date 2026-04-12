import { readFileSync, readdirSync, statSync, existsSync } from 'fs';
import { join } from 'path';

const dir = process.cwd();
const configPath = join(dir, '.coware', 'config.json');

// Not initialized — don't block
if (!existsSync(configPath)) {
  process.exit(0);
}

const config = JSON.parse(readFileSync(configPath, 'utf8'));
const lastPullPath = join(dir, '.coware', '.last-pull');
const specsDir = join(dir, '.coware', 'specs');

// Read last-pull timestamp (written by pull-specs.mjs)
let lastPull = 0;
try {
  lastPull = Number(readFileSync(lastPullPath, 'utf8').trim());
} catch {
  // No last-pull file — skip server check, just check local state
}

// Check 1: Server-side changes since last pull
if (lastPull > 0) {
  try {
    const res = await fetch(
      config.api + '/api/v1/specs/changes?since=' + lastPull,
      {
        headers: {
          'Authorization': 'Bearer ' + config.apikey,
          'X-Project': config.project,
        },
      }
    );

    if (res.ok) {
      const { changes } = await res.json();
      if (changes && changes.length > 0) {
        const slugs = [...new Set(changes.map(c => c.slug))].join(', ');
        process.stderr.write(
          `Coware: ${changes.length} spec change(s) by teammates since your last pull: ${slugs}. ` +
          `Run 'node .coware/pull.mjs' to get the latest before finishing.`
        );
        process.exit(2); // Block — force Claude to pull first
      }
    }
  } catch {
    // Server unreachable — don't block on network issues
  }
}

// Check 2: Local spec files modified after last pull (unsynced changes)
if (existsSync(specsDir)) {
  try {
    const files = readdirSync(specsDir).filter(f => f.endsWith('.md'));

    if (lastPull > 0) {
      // Normal case: compare mtime against last-pull timestamp
      const modified = [];
      for (const f of files) {
        const stat = statSync(join(specsDir, f));
        if (stat.mtimeMs > lastPull) {
          modified.push(f.replace('.md', ''));
        }
      }
      if (modified.length > 0) {
        process.stderr.write(
          `Coware: You modified spec file(s) but didn't sync: ${modified.join(', ')}. ` +
          `Run 'node .coware/sync.mjs' to push changes to teammates.`
        );
        process.exit(2); // Block — force Claude to sync first
      }
    } else if (files.length > 0) {
      // Edge case: no .last-pull file (never pulled), but specs exist
      // Check git status for uncommitted spec changes
      try {
        const { execSync } = await import('child_process');
        const status = execSync('git status --porcelain .coware/specs/', { cwd: dir, encoding: 'utf8' }).trim();
        if (status) {
          const changed = status.split('\n').map(l => l.trim().split(/\s+/).pop().replace(/\.coware[/\\]specs[/\\]/, '').replace('.md', '')).filter(Boolean);
          process.stderr.write(
            `Coware: Spec file(s) have uncommitted changes: ${changed.join(', ')}. ` +
            `Run 'node .coware/sync.mjs' to push changes to teammates.`
          );
          process.exit(2);
        }
      } catch {
        // git not available or not a git repo — skip
      }
    }
  } catch {
    // Can't read specs dir — don't block
  }
}

// All checks passed
process.exit(0);
