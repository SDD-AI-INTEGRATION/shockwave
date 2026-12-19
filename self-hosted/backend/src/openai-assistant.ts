import OpenAI from 'openai';

export const DEFAULT_OPENAI_MODEL = 'gpt-6-luna';
export function openAIModel() {
  return process.env.OPENAI_MODEL?.trim() || 'auto';
}

function candidate(value: string | undefined, fallback: string) {
  const id = value?.trim();
  return id && id !== 'auto' ? id : fallback;
}
function standardModel() { return candidate(process.env.OPENAI_STANDARD_MODEL, DEFAULT_OPENAI_MODEL); }
function analysisModel() { return candidate(process.env.OPENAI_ANALYSIS_MODEL, 'gpt-6.1-sol'); }
export function selectableModels() {
  const configured = openAIModel();
  return configured === 'auto' ? [...new Set(['auto', standardModel(), analysisModel()])] : [configured];
}

export function selectResponseModel(question: string, hasAttachments: boolean, selection?: string) {
  if (selection && selection !== 'auto' && selectableModels().includes(selection)) return selection;
  const configured = openAIModel();
  if (configured !== 'auto') return configured;
  const analysisRequest = /\b(analis(?:is|a)|bandingkan|perbandingan|evaluasi|akar masalah|compare|comparison|analy[sz]e|root cause)\b/i.test(question);
  return hasAttachments || analysisRequest
    ? analysisModel() : standardModel();
}
/** Reasoning effort is selected by task complexity; models remain administrator-controlled. */
export function selectReasoningEffort(question:string,hasAttachments=false):'low'|'medium'|'high'{
  if(/\b(root cause|akar masalah|analisis mendalam|analisa mendalam|evaluasi menyeluruh|bandingkan|perbandingan|strategi mitigasi|proaktif|deteksi dini)\b/i.test(question))return 'high';
  if(hasAttachments||/\b(analisis|analisa|mengapa|kenapa|penyebab|risiko|rekomendasi|mitigasi|terhambat|terlambat|dampak)\b/i.test(question))return 'medium';
  return 'low';
}

export function openAIEnabled() {
  return process.env.ASSISTANT_AI !== 'off' && !!process.env.OPENAI_API_KEY?.trim();
}
export function createOpenAIClient() {
  return new OpenAI({
    apiKey: process.env.OPENAI_API_KEY?.trim(),
    baseURL: 'https://api.openai.com/v1',
    timeout: 30000,
    maxRetries: 0,
  });
}

/** The caller supplies only the context already filtered by project permissions. */
export async function askOpenAI(
  question: string,
  context: unknown[],
  instructions: string,
  client: Pick<OpenAI, 'responses'> = createOpenAIClient(),
  model = selectResponseModel(question, false),
) {
  const response = await client.responses.create({
    model,
    instructions,
    input: [{ role: 'user', content: `<data>\n${JSON.stringify(context)}\n</data>\n\nPertanyaan: ${question}` }],
    reasoning: { effort: selectReasoningEffort(question,context.some(item => typeof item==='object' && item!==null && 'lampiran_pengguna' in item)) },
    max_output_tokens: 2000,
    store: false,
  });
  const refusal = response.output?.flatMap(item => item.type === 'message' ? item.content : [])
    .some(part => part.type === 'refusal');
  if (refusal) return 'Asisten AI tidak dapat menjawab pertanyaan ini. Coba ajukan dengan kalimat lain.';
  if (response.status === 'failed') throw new Error('OpenAI response failed');
  const text = response.output_text?.trim();
  if (!text) throw new Error('OpenAI returned no answer');
  return response.status === 'incomplete'
    ? `${text}\n\n(Jawaban terpotong; persempit pertanyaan atau cakupan proyek.)`
    : text;
}

/** Optional versioned price catalogue; unknown prices are never guessed. */
export function assistantEstimatedCost(model:string,usage:{input_tokens:number;output_tokens:number}|null){
  const config=process.env.ASSISTANT_MODEL_PRICING_JSON;
  if(!usage||!config||!process.env.ASSISTANT_PRICING_VERSION)return null;
  try{
    const catalog=JSON.parse(config) as Record<string,{input_usd_per_million:number;output_usd_per_million:number}>;
    const price=catalog[model];
    if(!price||![price.input_usd_per_million,price.output_usd_per_million].every(v=>Number.isFinite(v)&&v>=0&&v<=1000))return null;
    return Math.round((usage.input_tokens*price.input_usd_per_million+usage.output_tokens*price.output_usd_per_million)/1_000_000*1e8)/1e8;
  }catch{return null;}
}

/** Provider errors can contain credentials or input; never expose their raw message. */
export function openAIFailure(error: unknown) {
  if (error instanceof OpenAI.AuthenticationError) return 'kunci OpenAI tidak valid';
  if (error instanceof OpenAI.PermissionDeniedError) return 'izin API atau model belum tersedia';
  if (error instanceof OpenAI.NotFoundError) return 'model OpenAI tidak tersedia untuk proyek API ini';
  if (error instanceof OpenAI.RateLimitError)
    return ['insufficient_quota','credit_balance_exhausted','billing_hard_limit_reached'].includes(error.code || '') ? 'saldo atau kuota OpenAI API tidak mencukupi' : 'batas pemakaian OpenAI API tercapai';
  if (error instanceof OpenAI.APIConnectionTimeoutError) return 'OpenAI melewati batas waktu respons';
  if (error instanceof OpenAI.APIError) return `OpenAI API mengembalikan galat HTTP ${error.status ?? 'tidak diketahui'}`;
  return 'layanan OpenAI tidak dapat memberikan jawaban';
}
export function openAIErrorStatus(error: unknown) {
  return error instanceof OpenAI.APIError ? error.status : undefined;
}

/** Streaming uses the same fixed OpenAI endpoint and server-owned instructions. */
export async function streamOpenAI(
  question: string,
  context: unknown[],
  instructions: string,
  model: string,
  onDelta: (delta: string) => void,
  onUsage: (usage: { input_tokens: number; output_tokens: number }) => void,
  signal?: AbortSignal,
  client: Pick<OpenAI, 'responses'> = createOpenAIClient(),
) {
  const stream = await client.responses.create({
    model,
    instructions,
    input: [{ role: 'user', content: `<data>\n${JSON.stringify(context)}\n</data>\n\nPertanyaan: ${question}` }],
    reasoning: { effort: selectReasoningEffort(question,context.some(item => typeof item==='object' && item!==null && 'lampiran_pengguna' in item)) },
    max_output_tokens: 2000,
    store: false,
    stream: true,
  }, { signal });
  let answer = '';
  let refused = false;
  for await (const event of stream) {
    if (event.type === 'response.output_text.delta') {
      answer += event.delta;
      if (answer.length > 32000) throw new Error('AI output exceeded safety limit');
      onDelta(event.delta);
    } else if (event.type === 'response.refusal.delta') {
      refused = true;
    } else if (event.type === 'response.completed') {
      const usage = event.response.usage;
      if (usage) onUsage({ input_tokens: usage.input_tokens, output_tokens: usage.output_tokens });
    } else if (event.type === 'response.failed') {
      throw new Error('OpenAI streaming failed');
    }
  }
  if (refused || !answer.trim()) throw new Error('OpenAI stream refused or empty');
  return answer;
}
