// Pictures uploaded in this tab (the guide editor), shown from the file itself while the guide is not saved yet: the service
// serves a picture only once a guide that the reader may read holds it (contract section 11 A), so a picture just uploaded
// would not load in the preview. Kept for the session; a page's few screenshots are small.
const local = new Map<string, string>();

/** Remembers the file of an uploaded picture by its new id. */
export function rememberLocalImage(id: string, file: Blob) {
  if (local.has(id) || typeof URL.createObjectURL !== 'function') return;
  local.set(id, URL.createObjectURL(file));
}

/** The blob address of a picture uploaded in this tab, if any. */
export const localImageUrl = (id: string): string | undefined => local.get(id);
