export function positiveSetting(name: string, fallback: number) {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  if (Number.isSafeInteger(value) && value > 0) return value;
  console.warn(name + ' tidak valid. Menggunakan batas bawaan.');
  return fallback;
}
