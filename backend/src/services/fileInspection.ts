import { inflateSync } from 'zlib';

/**
 * Built-in content checks that run on every upload, whether or not a virus scanner is configured.
 * They block the ways a document or image is usually weaponised: script and auto-run actions inside
 * PDFs, and other content (HTML, PHP, an executable) hidden inside or after an image.
 * A real scanner (ClamAV) still adds signature-based detection on top.
 */

/** PDF features that run code, open other files or programs, or carry other files inside. */
const PDF_ACTIVE = ['JavaScript', 'JS', 'Launch', 'EmbeddedFile', 'EmbeddedFiles', 'RichMedia', 'XFA', 'SubmitForm', 'ImportData', 'GoToE'];
const PDF_ACTIVE_PATTERN = new RegExp(`/(?:${PDF_ACTIVE.join('|')})(?![A-Za-z0-9])`);

/** Script or server code that has no business inside a PNG or JPEG. Patterns are long enough that random image bytes do not match by chance. */
const IMAGE_PAYLOAD = /<\?php|<script|<html|<iframe|javascript:/i;

/** Stops a small "zip bomb" stream from inflating into gigabytes. */
const MAX_INFLATED_PER_STREAM = 16 * 1024 * 1024;
const MAX_INFLATED_TOTAL = 64 * 1024 * 1024;

export type InspectionResult = { ok: true } | { ok: false; reason: string };

/** Turns PDF name escapes such as /J#61vaScript back into /JavaScript, so they cannot hide a keyword. */
const decodeNames = (text: string) => text.replace(/#([0-9A-Fa-f]{2})/g, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16)));

function inspectPdf(buffer: Buffer): InspectionResult {
  const raw = buffer.toString('latin1');
  if (/\/Encrypt(?![A-Za-z])/.test(raw)) return { ok: false, reason: 'Password-protected or encrypted PDFs cannot be uploaded, because their contents cannot be checked. Save an unprotected copy and try again.' };
  if (PDF_ACTIVE_PATTERN.test(decodeNames(raw))) return { ok: false, reason: 'This PDF contains scripts, embedded files or automatic actions, which are not allowed. Print it to a new PDF and try again.' };

  // Object streams and other compressed streams can hide the same keywords, so unpack and check them too.
  let total = 0;
  const streams = /stream\r?\n/g;
  let match: RegExpExecArray | null;
  while ((match = streams.exec(raw))) {
    const start = match.index + match[0].length;
    const end = raw.indexOf('endstream', start);
    if (end < 0) break;
    streams.lastIndex = end;
    const header = raw.slice(Math.max(0, match.index - 400), match.index);
    if (!/\/FlateDecode/.test(header)) continue;
    let inflated: Buffer;
    try {
      inflated = inflateSync(buffer.subarray(start, end), { maxOutputLength: MAX_INFLATED_PER_STREAM });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') return { ok: false, reason: 'This PDF could not be checked safely. Print it to a new PDF and try again.' };
      continue; // A damaged stream is not executable content; PDF readers skip it too.
    }
    total += inflated.length;
    if (total > MAX_INFLATED_TOTAL) return { ok: false, reason: 'This PDF could not be checked safely. Print it to a new PDF and try again.' };
    if (PDF_ACTIVE_PATTERN.test(decodeNames(inflated.toString('latin1')))) {
      return { ok: false, reason: 'This PDF contains scripts, embedded files or automatic actions, which are not allowed. Print it to a new PDF and try again.' };
    }
  }
  return { ok: true };
}

/**
 * Bytes after the image's own end marker are where polyglot files hide a second format.
 * Without an end marker there is nothing to measure from; the code scan below still covers the whole file.
 */
function trailingBytes(buffer: Buffer, mime: string): number {
  if (mime === 'image/png') {
    const iend = buffer.lastIndexOf('IEND');
    return iend < 0 ? 0 : Math.max(0, buffer.length - (iend + 8)); // "IEND" + 4-byte CRC
  }
  const eoi = buffer.lastIndexOf(Buffer.from([0xff, 0xd9]));
  return eoi < 0 ? 0 : buffer.length - (eoi + 2);
}

function inspectImage(buffer: Buffer, mime: string): InspectionResult {
  const extra = buffer.subarray(buffer.length - trailingBytes(buffer, mime));
  // A few padding bytes are common from some cameras and editors; real hidden content is not.
  if (extra.length > 64 && extra.some((b) => b !== 0)) return { ok: false, reason: 'This image has extra data hidden after the picture. Re-save it as a normal PNG or JPEG and try again.' };
  if (IMAGE_PAYLOAD.test(buffer.toString('latin1'))) return { ok: false, reason: 'This image contains code, which is not allowed. Re-save it as a normal PNG or JPEG and try again.' };
  return { ok: true };
}

export function inspectContent(buffer: Buffer, mime: string): InspectionResult {
  if (mime === 'application/pdf') return inspectPdf(buffer);
  if (mime.startsWith('image/')) return inspectImage(buffer, mime);
  return { ok: true };
}
