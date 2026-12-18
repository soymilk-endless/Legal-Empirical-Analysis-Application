// A file:// page and its worker can have different opaque origins. Pass
// immutable Blobs by structured clone, then create worker-local URLs.
// The worker is dedicated to one export, so its URLs expire on termination.
export type OfflineFonts = Record<string, Blob>
const host = globalThis as typeof globalThis & {
  workbenchFiles?: Record<string, string>
  workbenchFonts?: OfflineFonts
}
export const templateFiles = host.workbenchFiles
export const offlineFonts = host.workbenchFonts
export function mountFonts(fonts: OfflineFonts) {
  host.workbenchFiles = Object.fromEntries(Object.entries(fonts).map(([key, blob]) => [key,URL.createObjectURL(blob)]))
}
