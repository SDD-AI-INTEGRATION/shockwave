const hidden='[disamarkan]';
const sensitiveKey=/password|passwd|kata.?sandi|secret|token|api.?key|authorization|rekening|account.?number|\bnik\b/i;
export function redactText(text:string) {
  return text.replace(/\b(?:github_pat_|gh[pousr]_|sk-)[a-zA-Z0-9_-]{6,}/g,hidden)
    .replace(/\bBearer\s+[^\s,;]+/gi,'Bearer '+hidden)
    .replace(/\b(password|passwd|kata sandi|token|api[ _-]?key|nomor rekening|rekening)\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,'$1: '+hidden)
    .replace(/\b(?:rekening|rek\.?|account number)\s+[\d][\d .-]{5,}\d\b/gi,'rekening '+hidden)
    .replace(/\b\d{16}\b/g,hidden);
}
function redact(value:unknown):unknown {
  if(typeof value==='string')return redactText(value);
  if(Array.isArray(value))return value.map(redact);
  if(value && typeof value==='object')return Object.fromEntries(Object.entries(value)
    .map(([key,item])=>[redactText(key),sensitiveKey.test(key)?hidden:redact(item)]));
  return value;
}
export function providerInput(question:string, context:unknown[]){
  return JSON.stringify({data:redact(context),pertanyaan:redactText(question)});
}
