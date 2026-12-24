import { sanitizeCategorySegment } from './categoryPath';

export interface DroppedFolderFile {
  subCategoryParts: string[];
  file: File;
  isInAssetsDir: boolean;
  assetsRelativePath?: string;
}

export interface DroppedFolderTree {
  folderName: string;
  files: DroppedFolderFile[];
  subCategoryPaths: string[][];
}

export interface DroppedPayload {
  folders: DroppedFolderTree[];
  looseFiles: File[];
}

interface CapturedEntryItem {
  entry: FileSystemEntry | null;
  fallbackFile: File | null;
}

export interface CapturedDropData {
  items: CapturedEntryItem[];
  fallbackFiles: File[];
}

export function captureDropEntriesSync(dataTransfer: DataTransfer): CapturedDropData {
  const items: CapturedEntryItem[] = [];
  const dtItems = Array.from(dataTransfer.items || []);

  for (const item of dtItems) {
    if (item.kind !== 'file') continue;
    let entry: FileSystemEntry | null = null;
    try {
      if (typeof item.webkitGetAsEntry === 'function') {
        entry = item.webkitGetAsEntry();
      }
    } catch {
      entry = null;
    }
    let fallbackFile: File | null = null;
    try {
      fallbackFile = item.getAsFile();
    } catch {
      fallbackFile = null;
    }
    if (entry || fallbackFile) {
      items.push({ entry, fallbackFile });
    }
  }

  const fallbackFiles = Array.from(dataTransfer.files || []);
  return { items, fallbackFiles };
}

function readEntryFile(fileEntry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => {
    fileEntry.file(resolve, reject);
  });
}

async function readDirectoryEntriesAll(
  dirEntry: FileSystemDirectoryEntry
): Promise<FileSystemEntry[]> {
  const reader = dirEntry.createReader();
  const all: FileSystemEntry[] = [];
  while (true) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });
    if (!batch || batch.length === 0) break;
    all.push(...batch);
  }
  return all;
}

function sanitizeRootFolderCategoryName(rawName: string): string {
  const seg = sanitizeCategorySegment(rawName);
  if (!seg || seg === '.' || seg === '..' || seg.startsWith('.')) {
    return 'imported_folder';
  }
  if (seg.toLowerCase() === 'assets') {
    return 'assets_folder';
  }
  return seg;
}

async function traverseDroppedDirectory(
  rootDirEntry: FileSystemDirectoryEntry
): Promise<DroppedFolderTree> {
  const folderName = sanitizeRootFolderCategoryName(rootDirEntry.name);
  const files: DroppedFolderFile[] = [];
  const subCategoryPaths: string[][] = [];

  const walk = async (
    dirEntry: FileSystemDirectoryEntry,
    subParts: string[],
    assetsSubParts: string[] | null
  ): Promise<void> => {
    const children = await readDirectoryEntriesAll(dirEntry);
    for (const child of children) {
      if (!child.name || child.name.startsWith('.')) continue;

      if (child.isDirectory) {
        const subDir = child as FileSystemDirectoryEntry;
        if (assetsSubParts !== null) {
          await walk(subDir, subParts, [...assetsSubParts, child.name]);
        } else if (child.name.toLowerCase() === 'assets') {
          await walk(subDir, subParts, []);
        } else {
          const safeSeg = sanitizeCategorySegment(child.name);
          if (!safeSeg || safeSeg === '.' || safeSeg === '..' || safeSeg.startsWith('.')) {
            continue;
          }
          const nextParts = [...subParts, safeSeg];
          subCategoryPaths.push(nextParts);
          await walk(subDir, nextParts, null);
        }
      } else if (child.isFile) {
        try {
          const file = await readEntryFile(child as FileSystemFileEntry);
          if (assetsSubParts !== null) {
            files.push({
              subCategoryParts: subParts,
              file,
              isInAssetsDir: true,
              assetsRelativePath: ['assets', ...assetsSubParts, file.name].join('/'),
            });
          } else {
            files.push({
              subCategoryParts: subParts,
              file,
              isInAssetsDir: false,
            });
          }
        } catch {
          // Skip unreadable file entry
        }
      }
    }
  };

  await walk(rootDirEntry, [], null);

  return {
    folderName,
    files,
    subCategoryPaths,
  };
}

export async function resolveCapturedDropPayload(
  captured: CapturedDropData
): Promise<DroppedPayload> {
  const folders: DroppedFolderTree[] = [];
  const looseFiles: File[] = [];

  if (captured.items.length > 0) {
    for (const item of captured.items) {
      if (item.entry) {
        if (item.entry.isDirectory) {
          try {
            const tree = await traverseDroppedDirectory(
              item.entry as FileSystemDirectoryEntry
            );
            folders.push(tree);
          } catch {
            // Skip unreadable directory
          }
        } else if (item.entry.isFile) {
          try {
            const file = await readEntryFile(item.entry as FileSystemFileEntry);
            looseFiles.push(file);
          } catch {
            if (item.fallbackFile) looseFiles.push(item.fallbackFile);
          }
        }
      } else if (item.fallbackFile) {
        looseFiles.push(item.fallbackFile);
      }
    }
  } else {
    for (const f of captured.fallbackFiles) {
      looseFiles.push(f);
    }
  }

  return { folders, looseFiles };
}
