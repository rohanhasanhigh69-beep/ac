import fs from 'node:fs/promises';
import path from 'node:path';

export interface ProjectFileEntry {
  path: string;
  language: 'swift' | 'yaml' | 'plist' | 'xml' | 'markdown';
  content: string;
}

const ROOT_DIR = path.resolve(process.cwd());
const ALLOWED_SUBDIRS = [
  path.join(ROOT_DIR, 'ios'),
  path.join(ROOT_DIR, '.github'),
];

function inferLanguage(filePath: string): ProjectFileEntry['language'] {
  if (filePath.endsWith('.swift')) return 'swift';
  if (filePath.endsWith('.yml') || filePath.endsWith('.yaml')) return 'yaml';
  if (filePath.endsWith('.plist') || filePath.endsWith('.entitlements'))
    return 'plist';
  if (filePath.endsWith('.md')) return 'markdown';
  return 'xml';
}

async function collectFiles(dir: string, results: ProjectFileEntry[]): Promise<void> {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (
        entry.name === 'GreeSmartAC.xcodeproj' ||
        entry.name === 'build' ||
        entry.name.startsWith('.')
      ) {
        if (entry.name !== '.github') continue;
      }
      const abs = path.resolve(dir, entry.name);
      const isAllowed = ALLOWED_SUBDIRS.some(
        (base) => abs === base || abs.startsWith(base + path.sep),
      );
      if (!isAllowed) continue;

      if (entry.isDirectory()) {
        await collectFiles(abs, results);
      } else if (entry.isFile()) {
        if (/\.(png|jpe?g|webp|ico|mobileprovision|p12|ipa)$/i.test(entry.name)) {
          continue;
        }
        const content = await fs.readFile(abs, 'utf8');
        const rel = path.relative(ROOT_DIR, abs).replace(/\\/g, '/');
        results.push({
          path: rel,
          language: inferLanguage(rel),
          content,
        });
      }
    }
  } catch {
    // directory may not exist yet
  }
}

export async function listIosProjectFiles(): Promise<ProjectFileEntry[]> {
  const results: ProjectFileEntry[] = [];
  for (const subdir of ALLOWED_SUBDIRS) {
    await collectFiles(subdir, results);
  }
  results.sort((a, b) => a.path.localeCompare(b.path));
  return results;
}
