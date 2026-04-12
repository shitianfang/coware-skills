import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { join } from 'path';

const dir = process.cwd();
const configPath = join(dir, '.coware', 'config.json');

// Silent exit if not initialized — don't block session start
if (!existsSync(configPath)) {
  process.exit(0);
}

const config = JSON.parse(readFileSync(configPath, 'utf8'));
const specsDir = join(dir, '.coware', 'specs');
mkdirSync(specsDir, { recursive: true });

try {
  const res = await fetch(config.api + '/api/v1/specs', {
    headers: {
      'Authorization': 'Bearer ' + config.apikey,
      'X-Project': config.project,
    },
  });

  if (!res.ok) {
    // Network issue — don't block, just warn
    // Use write+callback to ensure flush before exit
    process.stdout.write(JSON.stringify({
      systemMessage: 'Coware: Could not pull specs (server returned ' + res.status + '). Using local specs if available.'
    }) + '\n', () => process.exit(0));
    return;
  }

  const { specs } = await res.json();
  let updated = 0;

  for (const spec of specs) {
    const file = join(specsDir, spec.slug + '.md');
    let existing = '';
    try { existing = readFileSync(file, 'utf8'); } catch {}
    if (existing !== spec.content) {
      writeFileSync(file, spec.content);
      updated++;
    }
  }

  // Write last-pull timestamp for check-sync.mjs
  writeFileSync(join(dir, '.coware', '.last-pull'), String(Date.now()));

  const slugs = specs.map(s => s.slug).join(', ');
  console.log(JSON.stringify({
    systemMessage: `Coware: ${specs.length} specs loaded (${updated} updated). Specs: ${slugs}. Read .coware/specs/*.md before coding.`
  }));
} catch (err) {
  // Network failure — don't block session, proceed with local specs
  // Use write+callback to ensure flush before exit
  process.stdout.write(JSON.stringify({
    systemMessage: 'Coware: Could not reach server (' + err.message + '). Using local specs if available.'
  }) + '\n', () => process.exit(0));
}
