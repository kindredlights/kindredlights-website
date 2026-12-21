// netlify/functions/mental-portal.js
//
// Thin proxy to the Anthropic API for the Mental Portal tool.
// Accepts a POST request from the mental-portal.html page with a system
// prompt and a conversation, routes to the right model based on mode,
// and returns the generated text to the browser.
//
// The browser never sees the ANTHROPIC_API_KEY — the key lives in Netlify
// environment variables and only this function reads it.
//
// Request body shape (from the browser):
//   {
//     "system": "<the SYSTEM_PROMPT or CLASSIFIER_PROMPT from the page>",
//     "messages": [ { "role": "user", "content": "..." } ],
//     "mode": "reading" | "classify"
//   }
//
// Response body shape:
//   Success: { "text": "<model output>" }
//   Error:   { "error": "<short label>", "detail": "<more detail>" }

exports.handler = async function(event) {
  // CORS / method guards
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers: corsHeaders(), body: '' };
  }
  if (event.httpMethod !== 'POST') {
    return respond(405, { error: 'Method not allowed' });
  }

  // Parse the incoming body
  let body;
  try {
    body = JSON.parse(event.body || '{}');
  } catch (e) {
    return respond(400, { error: 'Invalid JSON', detail: e.message });
  }

  const { system, messages, mode } = body;

  if (typeof system !== 'string' || !system.trim()) {
    return respond(400, { error: 'Missing system prompt' });
  }
  if (!Array.isArray(messages) || messages.length === 0) {
    return respond(400, { error: 'Missing messages array' });
  }

  // Mode routing:
  //   'classify' → fast, cheap crisis pre-screen (Haiku)
  //   'reading'  → main 4-stanza portal generation (Sonnet). Default.
  const isClassify = mode === 'classify';
  const model = isClassify
    ? 'claude-haiku-4-5'
    : 'claude-sonnet-4-5';
  const max_tokens = isClassify ? 100 : 3000;

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return respond(500, {
      error: 'Server misconfiguration',
      detail: 'ANTHROPIC_API_KEY is not set in Netlify environment variables.'
    });
  }

  try {
    const anthropicResponse = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: model,
        max_tokens: max_tokens,
        system: system,
        messages: messages
      })
    });

    if (!anthropicResponse.ok) {
      const errText = await anthropicResponse.text();
      return respond(anthropicResponse.status, {
        error: 'Anthropic API error',
        detail: errText.substring(0, 500)
      });
    }

    const data = await anthropicResponse.json();
    const text = (data.content && data.content[0] && data.content[0].text) || '';

    return respond(200, { text: text });

  } catch (e) {
    return respond(500, {
      error: 'Function error',
      detail: (e && e.message) ? e.message : String(e)
    });
  }
};

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  };
}

function respond(statusCode, bodyObj) {
  return {
    statusCode: statusCode,
    headers: Object.assign({ 'Content-Type': 'application/json' }, corsHeaders()),
    body: JSON.stringify(bodyObj)
  };
}
