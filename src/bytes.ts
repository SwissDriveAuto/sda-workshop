/** Bytes for people, in the units of the standard (1 MB = 1024 kB). */
export const bytesText = (bytes: number): string => (bytes >= 1024 ** 2 ? `${+(bytes / 1024 ** 2).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} kB`);
