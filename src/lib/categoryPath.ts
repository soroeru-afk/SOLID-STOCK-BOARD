import { CategoryEntry } from '../types/workspace';

export function sanitizeCategorySegment(raw: string): string {
  return raw.trim().replace(/[\\/:*?"<>|]/g, '_');
}

export function parseCategorySegments(rawPath: string): string[] {
  return rawPath
    .split(/[\\/]+/)
    .map((seg) => sanitizeCategorySegment(seg))
    .filter((seg) => {
      if (!seg || seg === '.' || seg === '..') return false;
      if (seg.startsWith('.')) return false;
      if (seg.toLowerCase() === 'assets') return false;
      return true;
    });
}

export function normalizeCategoryPath(rawPath: string): string {
  return parseCategorySegments(rawPath).join('/');
}

export function getCategoryParent(path: string): string | null {
  const idx = path.lastIndexOf('/');
  if (idx <= 0) return null;
  return path.slice(0, idx);
}

export function getCategoryLeafName(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx >= 0 ? path.slice(idx + 1) : path;
}

export function getCategoryDepth(path: string): number {
  if (!path) return 0;
  let depth = 0;
  for (let i = 0; i < path.length; i++) {
    if (path.charCodeAt(i) === 47) depth += 1;
  }
  return depth;
}

export function getCategoryAncestorPaths(path: string): string[] {
  const parts = path.split('/').filter(Boolean);
  const ancestors: string[] = [];
  for (let i = 1; i < parts.length; i++) {
    ancestors.push(parts.slice(0, i).join('/'));
  }
  return ancestors;
}

export function isDescendantOrSelfCategory(
  candidate: string,
  ancestor: string
): boolean {
  return candidate === ancestor || candidate.startsWith(`${ancestor}/`);
}

export function replaceCategoryPrefix(
  path: string,
  oldPrefix: string,
  newPrefix: string
): string {
  if (path === oldPrefix) return newPrefix;
  if (path.startsWith(`${oldPrefix}/`)) {
    return `${newPrefix}${path.slice(oldPrefix.length)}`;
  }
  return path;
}

export function formatCategoryDisplayOption(path: string): string {
  const depth = getCategoryDepth(path);
  if (depth === 0) return path;
  const indent = '\u00A0\u00A0'.repeat(depth);
  return `${indent}└ ${getCategoryLeafName(path)}`;
}

export function formatCategoryBreadcrumb(path: string): string {
  return path.split('/').filter(Boolean).join(' / ');
}

export function sortCategoriesHierarchically(
  cats: CategoryEntry[],
  savedOrder: string[]
): CategoryEntry[] {
  if (cats.length === 0) return cats;

  const byName = new Map<string, CategoryEntry>();
  for (const c of cats) {
    byName.set(c.name, c);
  }

  // Synthesize missing virtual ancestor entries in memory if a subpath exists without an explicit parent entry
  for (const c of cats) {
    for (const anc of getCategoryAncestorPaths(c.name)) {
      if (!byName.has(anc)) {
        byName.set(anc, { name: anc, itemCount: 0 });
      }
    }
  }

  const rankMap = new Map<string, number>();
  savedOrder.forEach((name, idx) => rankMap.set(name, idx));

  const childrenMap = new Map<string | null, CategoryEntry[]>();
  for (const entry of byName.values()) {
    const parent = getCategoryParent(entry.name);
    const list = childrenMap.get(parent) ?? [];
    list.push(entry);
    childrenMap.set(parent, list);
  }

  const sortSiblings = (siblings: CategoryEntry[]) =>
    siblings.sort((a, b) => {
      const ra = rankMap.get(a.name);
      const rb = rankMap.get(b.name);
      if (ra !== undefined && rb !== undefined) return ra - rb;
      if (ra !== undefined) return -1;
      if (rb !== undefined) return 1;
      const leafA = getCategoryLeafName(a.name).normalize('NFKC');
      const leafB = getCategoryLeafName(b.name).normalize('NFKC');
      return leafA.localeCompare(leafB, 'ja', {
        numeric: true,
        sensitivity: 'base',
      });
    });

  const result: CategoryEntry[] = [];
  const visit = (parent: string | null) => {
    const siblings = sortSiblings(childrenMap.get(parent) ?? []);
    for (const node of siblings) {
      result.push(node);
      visit(node.name);
    }
  };
  visit(null);
  return result;
}

export function stripCategoryNumberPrefix(leaf: string): string {
  const trimmed = leaf.trim();
  const patterns = [
    /^\d{1,3}(?:の\d{1,2})+[_\-\s]*/,
    /^\d{1,3}(?:[_.\-]\d{1,2})+[_\-\s]+/,
    /^\d{1,3}(?:[_\-\s]+|\.\s*)/,
  ];
  for (const re of patterns) {
    const m = trimmed.match(re);
    if (m) {
      const rest = trimmed.slice(m[0].length).trim();
      if (rest.length > 0) {
        return rest;
      }
    }
  }
  return trimmed;
}

export function buildRenumberedCategoryLeaf(
  leaf: string,
  index: number,
  totalCount: number
): string {
  const padWidth = Math.max(2, String(Math.max(1, totalCount)).length);
  const prefix = String(index + 1).padStart(padWidth, '0');
  const base = stripCategoryNumberPrefix(leaf);
  return `${prefix}_${base}`;
}
