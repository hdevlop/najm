/** The last name of a path. The explorer ends a folder's key with `/`. */
export function baseName(path: string): string {
  return path.replace(/\/+$/, '').split('/').pop() ?? '';
}

/** Where an item lands in a folder (`''` or `a/b/`). A folder keeps its ending `/`. */
export function pathInFolder(folder: string, path: string): string {
  return `${folder}${baseName(path)}${path.endsWith('/') ? '/' : ''}`;
}
