/**
 * Multi-Model Provider Hub supporting:
 *  - Google Gemini / Antigravity
 *  - Grok (xAI)
 *  - Anthropic Claude
 *  - OpenAI
 *  - Local Ollama / LM Studio (OpenAI-compatible)
 */

import { detectInstalledCliAgents } from './cli-agent-runner.mjs';

export const MODEL_CATALOG = {
  'cli-agy': [{ id: 'default', label: 'Antigravity Bot (agy CLI · Streaming)' }],
  'cli-gemini': [
    { id: 'default', label: 'Gemini Bot (Signed-in CLI · Auto)' },
    { id: 'gemini-2.5-flash', label: 'Gemini Bot · 2.5 Flash (Fast)' },
    { id: 'gemini-2.5-pro', label: 'Gemini Bot · 2.5 Pro' },
  ],
  'cli-grok': [
    { id: 'grok-4.7-build-fast', label: 'GrokBot · Fast (grok-4.7-build-fast)' },
    { id: 'grok-4.7', label: 'GrokBot · Deep (grok-4.7)' },
    { id: 'grok-4.6', label: 'GrokBot · 4.6' },
  ],
  'cli-claude': [
    { id: 'default', label: 'Claude Bot (Signed-in claude CLI · Auto)' },
    { id: 'sonnet', label: 'Claude Bot · Sonnet' },
    { id: 'haiku', label: 'Claude Bot · Haiku (Fast)' },
  ],
  'antigravity-pro': [
    { id: 'flash_lite', label: 'Antigravity App Bridge · Flash Lite' },
    { id: 'flash', label: 'Antigravity App Bridge · Flash' },
    { id: 'pro', label: 'Antigravity App Bridge · Pro' },
  ],
  xai: [
    { id: 'grok-3', label: 'Grok 3 (xAI)' },
    { id: 'grok-3-mini', label: 'Grok 3 Mini (Fast)' },
    { id: 'grok-4', label: 'Grok 4 (xAI Flagship)' },
  ],
  anthropic: [
    { id: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4' },
    { id: 'claude-3-7-sonnet-latest', label: 'Claude 3.7 Sonnet' },
    { id: 'claude-3-5-haiku-latest', label: 'Claude 3.5 Haiku' },
  ],
  openai: [
    { id: 'gpt-4.1', label: 'GPT-4.1' },
    { id: 'gpt-4.1-mini', label: 'GPT-4.1 Mini' },
    { id: 'o4-mini', label: 'o4-mini' },
  ],
  ollama: [],
  local: [
    { id: 'nimbus-local-router', label: 'Nimbus Instant OS Router (Offline)' },
  ],
};

/**
 * Dynamically discovers installed models from a live local Ollama / OpenAI-compatible server
 * so no Ollama model names are hardcoded.
 */
export async function getDynamicModelCatalog(ollamaBaseUrl = 'http://localhost:11434/v1') {
  const catalog = {};
  const cliAgents = await detectInstalledCliAgents();

  // Only show CLI bots that are genuinely installed on this machine (zero fake entries!)
  for (const agent of cliAgents) {
    if (agent.installed && MODEL_CATALOG[agent.id]) {
      catalog[agent.id] = MODEL_CATALOG[agent.id];
    }
  }

  // Always include Antigravity App Bridge, optional API providers, and local router
  catalog['antigravity-pro'] = MODEL_CATALOG['antigravity-pro'];
  catalog.xai = MODEL_CATALOG.xai;
  catalog.anthropic = MODEL_CATALOG.anthropic;
  catalog.openai = MODEL_CATALOG.openai;

  try {
    const root = ollamaBaseUrl.replace(/\/v1\/?$/, '');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(`${root}/api/tags`, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json();
      const models = (data.models || []).map((m) => ({
        id: m.name,
        label: `Ollama · ${m.name}`,
      }));
      catalog.ollama = models;
    } else {
      catalog.ollama = [];
    }
  } catch {
    catalog.ollama = [];
  }

  catalog.local = MODEL_CATALOG.local;
  return { catalog, cliAgents };
}

function sanitizeJsonSchemaForGemini(schema) {
  if (!schema || typeof schema !== 'object') {
    return { type: 'OBJECT', properties: {} };
  }
  const copy = {};
  if (schema.type) {
    const t = Array.isArray(schema.type) ? schema.type[0] : schema.type;
    copy.type = String(t).toUpperCase();
  }
  if (schema.description) copy.description = schema.description;
  if (Array.isArray(schema.enum)) copy.enum = schema.enum;
  if (schema.properties && typeof schema.properties === 'object') {
    copy.properties = {};
    for (const [k, v] of Object.entries(schema.properties)) {
      copy.properties[k] = sanitizeJsonSchemaForGemini(v);
    }
  }
  if (schema.items) {
    copy.items = sanitizeJsonSchemaForGemini(schema.items);
  }
  if (Array.isArray(schema.required) && schema.required.length > 0) {
    copy.required = schema.required;
  }
  return copy;
}

export async function callLLMWithTools({
  provider,
  model,
  apiKey,
  ollamaBaseUrl,
  systemPrompt,
  messages,
  tools,
  onPartialText,
}) {
  if (provider === 'gemini') {
    return callGemini({ model, apiKey, systemPrompt, messages, tools });
  }
  if (provider === 'anthropic') {
    return callAnthropic({ model, apiKey, systemPrompt, messages, tools });
  }
  if (provider === 'xai') {
    return callOpenAICompatible({
      baseUrl: 'https://api.x.ai/v1',
      apiKey,
      model,
      systemPrompt,
      messages,
      tools,
      onPartialText,
    });
  }
  if (provider === 'openai') {
    return callOpenAICompatible({
      baseUrl: 'https://api.openai.com/v1',
      apiKey,
      model,
      systemPrompt,
      messages,
      tools,
      onPartialText,
    });
  }
  if (provider === 'ollama') {
    return callOpenAICompatible({
      baseUrl: ollamaBaseUrl || 'http://localhost:11434/v1',
      apiKey: 'ollama',
      model,
      systemPrompt,
      messages,
      tools,
      onPartialText,
    });
  }
  throw new Error(`Unsupported LLM provider: ${provider}`);
}

async function callGemini({ model, apiKey, systemPrompt, messages, tools }) {
  if (!apiKey) throw new Error('Gemini API key is missing. Add it in Settings or get one at https://aistudio.google.com/app/api-keys');
  const contents = [];
  for (const m of messages) {
    if (m.role === 'user') {
      contents.push({ role: 'user', parts: [{ text: m.content }] });
    } else if (m.role === 'assistant') {
      const parts = [];
      if (m.content) parts.push({ text: m.content });
      if (m.toolCalls?.length) {
        for (const tc of m.toolCalls) {
          parts.push({ functionCall: { name: tc.name, args: tc.args || {} } });
        }
      }
      contents.push({ role: 'model', parts });
    } else if (m.role === 'tool') {
      contents.push({
        role: 'user',
        parts: [
          {
            functionResponse: {
              name: m.name,
              response: { output: m.content },
            },
          },
        ],
      });
    }
  }

  const body = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents,
    generationConfig: { temperature: 0.4 },
  };
  if (tools.length > 0) {
    body.tools = [
      {
        functionDeclarations: tools.map((t) => ({
          name: t.fullName,
          description: (t.description || t.name).slice(0, 500),
          parameters: sanitizeJsonSchemaForGemini(t.inputSchema),
        })),
      },
    ];
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || `Gemini HTTP ${res.status}`);
  }
  const parts = data?.candidates?.[0]?.content?.parts || [];
  let text = '';
  const toolCalls = [];
  for (const p of parts) {
    if (p.text) text += p.text;
    if (p.functionCall) {
      toolCalls.push({
        id: `call_${Math.random().toString(36).slice(2, 9)}`,
        name: p.functionCall.name,
        args: p.functionCall.args || {},
      });
    }
  }
  return { text, toolCalls };
}

async function callAnthropic({ model, apiKey, systemPrompt, messages, tools }) {
  if (!apiKey) throw new Error('Anthropic API key is missing. Add it in Settings.');
  const formatted = [];
  for (const m of messages) {
    if (m.role === 'user') {
      formatted.push({ role: 'user', content: m.content });
    } else if (m.role === 'assistant') {
      const blocks = [];
      if (m.content) blocks.push({ type: 'text', text: m.content });
      for (const tc of m.toolCalls || []) {
        blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.args || {} });
      }
      formatted.push({ role: 'assistant', content: blocks });
    } else if (m.role === 'tool') {
      formatted.push({
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: m.toolCallId, content: m.content }],
      });
    }
  }

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      system: systemPrompt,
      messages: formatted,
      tools: tools.map((t) => ({
        name: t.fullName,
        description: (t.description || t.name).slice(0, 500),
        input_schema: t.inputSchema || { type: 'object', properties: {} },
      })),
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || `Anthropic HTTP ${res.status}`);

  let text = '';
  const toolCalls = [];
  for (const block of data.content || []) {
    if (block.type === 'text') text += block.text;
    if (block.type === 'tool_use') {
      toolCalls.push({ id: block.id, name: block.name, args: block.input || {} });
    }
  }
  return { text, toolCalls };
}

async function callOpenAICompatible({ baseUrl, apiKey, model, systemPrompt, messages, tools, onPartialText }) {
  if (!apiKey) throw new Error(`API key is missing for ${baseUrl}. Add it in Settings.`);
  const formatted = [{ role: 'system', content: systemPrompt }];
  for (const m of messages) {
    if (m.role === 'user') {
      formatted.push({ role: 'user', content: m.content });
    } else if (m.role === 'assistant') {
      const msg = { role: 'assistant', content: m.content || '' };
      if (m.toolCalls?.length) {
        msg.tool_calls = m.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: { name: tc.name, arguments: JSON.stringify(tc.args || {}) },
        }));
      }
      formatted.push(msg);
    } else if (m.role === 'tool') {
      formatted.push({ role: 'tool', tool_call_id: m.toolCallId, content: m.content });
    }
  }

  const useStream = typeof onPartialText === 'function';
  const body = { model, messages: formatted, temperature: 0.3, stream: useStream };
  if (tools.length > 0) {
    body.tools = tools.map((t) => ({
      type: 'function',
      function: {
        name: t.fullName,
        description: (t.description || t.name).slice(0, 500),
        parameters: t.inputSchema || { type: 'object', properties: {} },
      },
    }));
  }

  const res = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(errBody.slice(0, 260) || `Provider HTTP ${res.status}`);
  }

  if (useStream && res.body) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';
    const tcMap = new Map();

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const chunk = JSON.parse(payload);
          const delta = chunk?.choices?.[0]?.delta;
          if (!delta) continue;
          if (delta.content) {
            fullText += delta.content;
            onPartialText(fullText);
          }
          if (Array.isArray(delta.tool_calls)) {
            for (const tc of delta.tool_calls) {
              const idx = tc.index ?? 0;
              const cur = tcMap.get(idx) || { id: tc.id || `call_${idx}`, name: '', argStr: '' };
              if (tc.id) cur.id = tc.id;
              if (tc.function?.name) cur.name += tc.function.name;
              if (tc.function?.arguments) cur.argStr += tc.function.arguments;
              tcMap.set(idx, cur);
            }
          }
        } catch {
          // ignore partial SSE chunk
        }
      }
    }

    const toolCalls = Array.from(tcMap.values()).map((tc) => {
      let args = {};
      try {
        args = JSON.parse(tc.argStr || '{}');
      } catch {
        args = {};
      }
      return { id: tc.id, name: tc.name, args };
    });
    return { text: fullText, toolCalls };
  }

  const data = await res.json();
  const choice = data?.choices?.[0]?.message || {};
  const toolCalls = (choice.tool_calls || []).map((tc) => {
    let parsedArgs = {};
    try {
      parsedArgs = JSON.parse(tc.function.arguments || '{}');
    } catch {
      parsedArgs = {};
    }
    return { id: tc.id, name: tc.function.name, args: parsedArgs };
  });
  return { text: choice.content || '', toolCalls };
}
