export function retryLabel(seconds: number) {
  if (!Number.isInteger(seconds) || seconds <= 0 || seconds > 900) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return "Coba lagi dalam " + pad(Math.floor(seconds / 60)) + ":" + pad(seconds % 60);
}
