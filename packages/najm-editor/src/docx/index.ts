/**
 * Word files (`.docx`): bytes in, a document out, and back. No React, no file
 * picker and no network: an application loads this entry only when it is
 * needed, by a dynamic import, and decides what becomes of the result.
 */
export { importDocx } from './import';
export type { ImportOptions, ImportedAsset, ImportedDocx, PictureWanted, PreparedPicture } from './import';
export { exportDocx } from './export';
export type { DocxOmissions, ExportOptions, ExportedDocx } from './export';
export { DEFAULT_DOCX_LIMITS, DocxError } from './common';
export type { CancelSignal, DocxAction, DocxLimits, DocxNotice, DocxNoticeKind, DocxPlace, DocxReason, DocxSeverity, UnwrittenBlock, UnwrittenPicture, WorkOptions } from './common';
export type { GapKind } from './reader';
export type { DocxExtension, DocxExtensions } from './extensions';
