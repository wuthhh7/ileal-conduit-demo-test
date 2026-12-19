export function issueImage(value: unknown) {
  if (typeof value !== 'string' || value.length > 3_000_024) return null;
  const match =
    /^data:(image\/(?:jpeg|png|webp));base64,([a-zA-Z0-9+/]+={0,2})$/.exec(
      value,
    );
  if (!match || match[2].length > 3_000_000 || match[2].length % 4) return null;
  const bytes = Buffer.from(match[2], 'base64');
  const type = match[1];
  if (bytes.length < 16 || bytes.toString('base64') !== match[2]) return null;
  const valid =
    type === 'image/jpeg'
      ? bytes.toString('hex', 0, 3) === 'ffd8ff' &&
        bytes.readUInt16BE(bytes.length - 2) === 0xffd9
      : type === 'image/png'
        ? bytes.toString('hex', 0, 8) === '89504e470d0a1a0a'
        : bytes.toString('latin1', 0, 4) === 'RIFF' &&
          bytes.toString('latin1', 8, 12) === 'WEBP';
  return valid ? { bytes, type } : null;
}
