import { readFileSync, readdirSync, existsSync } from 'fs';
import { join, basename } from 'path';

const dir = process.cwd();
const specsDir = join(dir, '.coware', 'specs');

// No specs directory — nothing to validate
if (!existsSync(specsDir)) {
  process.exit(0);
}

const specFiles = readdirSync(specsDir).filter(f => f.endsWith('.md'));
if (specFiles.length === 0) {
  process.exit(0);
}

// Read hook input from stdin (cross-platform)
// Guard: if stdin is a TTY (manual run, not piped by hook system), skip
if (process.stdin.isTTY) {
  process.exit(0);
}
const chunks = [];
for await (const chunk of process.stdin) {
  chunks.push(chunk);
}
const input = Buffer.concat(chunks).toString('utf8');
if (!input) {
  process.exit(0);
}

let hookData;
try {
  hookData = JSON.parse(input);
} catch {
  process.exit(0);
}

// Extract the modified file path
const filePath = hookData?.tool_input?.file_path || hookData?.tool_input?.path || '';
if (!filePath) {
  process.exit(0);
}

// Skip if the modified file is inside .coware/ itself (spec edits are intentional)
if (filePath.includes('.coware/') || filePath.includes('.coware\\')) {
  process.exit(0);
}

// Extract identifiers from all specs
const matches = [];

for (const f of specFiles) {
  const slug = basename(f, '.md');
  const content = readFileSync(join(specsDir, f), 'utf8');

  // Extract identifiers from code blocks and headings
  const identifiers = new Set();

  // Interface/type/class names from code blocks
  const codeBlockPattern = /```[\s\S]*?```/g;
  let match;
  while ((match = codeBlockPattern.exec(content)) !== null) {
    const block = match[0];
    // interface Foo, type Foo, class Foo, function foo, export function foo
    const declPattern = /(?:interface|type|class|enum|function|const|export\s+(?:default\s+)?(?:interface|type|class|enum|function|const))\s+(\w+)/g;
    let decl;
    while ((decl = declPattern.exec(block)) !== null) {
      identifiers.add(decl[1]);
    }
  }

  // API routes from content: GET /api/xxx, POST /api/xxx, etc.
  const routePattern = /(?:GET|POST|PUT|DELETE|PATCH)\s+(\/\S+)/g;
  while ((match = routePattern.exec(content)) !== null) {
    identifiers.add(match[1]);
  }

  // Heading-based type names: ### TypeName
  const headingPattern = /^###\s+(\w+)/gm;
  while ((match = headingPattern.exec(content)) !== null) {
    if (match[1].length > 2) { // Skip short headings like "ID"
      identifiers.add(match[1]);
    }
  }

  if (identifiers.size === 0) continue;

  // Check if the modified file path relates to this spec
  // Simple heuristic: spec slug appears in file path, or file likely contains spec identifiers
  const filePathLower = filePath.toLowerCase();
  const slugLower = slug.toLowerCase();

  // Check path-based match (e.g. spec "auth" matches file "src/routes/auth.ts")
  const pathSegments = filePathLower.replace(/\\/g, '/').split('/');
  const pathMatch = pathSegments.some(seg => seg.replace(/\.\w+$/, '') === slugLower);

  if (pathMatch) {
    const ids = [...identifiers].slice(0, 5).join(', ');
    matches.push({ slug, identifiers: ids });
  }
}

if (matches.length > 0) {
  const details = matches.map(m => `'${m.slug}' (defines: ${m.identifiers})`).join('; ');
  console.log(JSON.stringify({
    systemMessage: `Coware: Modified file ${filePath} relates to spec ${details}. Ensure changes conform to spec definitions. If you changed a shared interface, update the spec first.`
  }));
}

process.exit(0);
