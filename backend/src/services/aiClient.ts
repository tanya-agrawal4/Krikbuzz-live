import { AppError } from '../middleware/errorHandler.js';

export type AiProviderName = 'gemini' | 'groq';

export interface AiClientOptions {
  provider: AiProviderName;
  geminiApiKey?: string;
  geminiModel?: string;
  groqApiKey?: string;
  groqModel?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface AiJsonRequest {
  systemPrompt: string;
  userPrompt: string;
  geminiResponseSchema?: Record<string, unknown>;
  temperature?: number;
  errorCode?: string;
  serviceLabel?: string;
}

export interface AiClient {
  readonly provider: AiProviderName;
  readonly isConfigured: boolean;
  generateJson(request: AiJsonRequest): Promise<unknown>;
}

export function createAiClient(options: AiClientOptions): AiClient {
  const {
    provider,
    geminiApiKey,
    geminiModel = 'gemini-3.5-flash-lite',
    groqApiKey,
    groqModel = 'llama-3.1-8b-instant',
    timeoutMs = 5000,
    fetchImpl = fetch,
  } = options;

  const isConfigured = provider === 'groq' ? Boolean(groqApiKey) : Boolean(geminiApiKey);

  function aiError(errorCode: string, message: string): AppError {
    return new AppError(503, message, errorCode);
  }

  async function fetchWithTimeout(
    url: string,
    init: RequestInit,
    errorCode: string,
    serviceLabel: string,
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      return await fetchImpl(url, { ...init, signal: controller.signal });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw aiError(errorCode, `${serviceLabel} timed out. Please try again shortly.`);
      }
      throw aiError(errorCode, `${serviceLabel} is temporarily unavailable.`);
    } finally {
      clearTimeout(timer);
    }
  }

  function parseJsonText(rawText: string, errorCode: string, serviceLabel: string): unknown {
    try {
      return JSON.parse(rawText.trim());
    } catch {
      throw aiError(errorCode, `${serviceLabel} returned an invalid response. Please try again.`);
    }
  }

  async function callGemini(request: AiJsonRequest): Promise<unknown> {
    const errorCode = request.errorCode ?? 'AI_UNAVAILABLE';
    const label = request.serviceLabel ?? 'AI service';
    if (!geminiApiKey) {
      throw aiError(errorCode, `Gemini provider is not configured for ${label.toLowerCase()}.`);
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent?key=${encodeURIComponent(geminiApiKey)}`;
    const generationConfig: Record<string, unknown> = {
      temperature: request.temperature ?? 0,
      responseMimeType: 'application/json',
    };
    if (request.geminiResponseSchema) {
      generationConfig.responseSchema = request.geminiResponseSchema;
    }

    const response = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: request.systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: request.userPrompt }] }],
          generationConfig,
        }),
      },
      errorCode,
      label,
    );

    if (!response.ok) {
      console.warn(
        `AI request failed: provider=gemini model=${geminiModel} status=${response.status} service="${label}"`,
      );
      throw aiError(errorCode, `${label} is temporarily unavailable.`);
    }

    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawContent = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof rawContent !== 'string') {
      throw aiError(errorCode, `${label} returned an empty response.`);
    }

    return parseJsonText(rawContent, errorCode, label);
  }

  async function callGroq(request: AiJsonRequest): Promise<unknown> {
    const errorCode = request.errorCode ?? 'AI_UNAVAILABLE';
    const label = request.serviceLabel ?? 'AI service';
    if (!groqApiKey) {
      throw aiError(errorCode, `Groq provider is not configured for ${label.toLowerCase()}.`);
    }

    const response = await fetchWithTimeout(
      'https://api.groq.com/openai/v1/chat/completions',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${groqApiKey}`,
        },
        body: JSON.stringify({
          model: groqModel,
          temperature: request.temperature ?? 0,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: request.systemPrompt },
            { role: 'user', content: request.userPrompt },
          ],
        }),
      },
      errorCode,
      label,
    );

    if (!response.ok) {
      console.warn(
        `AI request failed: provider=groq model=${groqModel} status=${response.status} service="${label}"`,
      );
      throw aiError(errorCode, `${label} is temporarily unavailable.`);
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawContent = data.choices?.[0]?.message?.content;
    if (typeof rawContent !== 'string') {
      throw aiError(errorCode, `${label} returned an empty response.`);
    }

    return parseJsonText(rawContent, errorCode, label);
  }

  return {
    provider,
    isConfigured,
    generateJson(request: AiJsonRequest): Promise<unknown> {
      return provider === 'groq' ? callGroq(request) : callGemini(request);
    },
  };
}
