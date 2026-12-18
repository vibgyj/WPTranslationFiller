/**
 * This file includes all functions for translating with the openRouter API and uses a promise
 * It depends on commonTranslate for additional translation functions
 */

// ─── Token-budget config ─────────────────────────────────────────────
// Hard output-token ceilings per model. These are PLACEHOLDERS — replace with
// the real values from each model's OpenRouter page or the /api/v1/models endpoint.
const MODEL_MAX_OUTPUT = {
    "deepseek/deepseek-v4-pro": 8192,
    "deepseek/deepseek-v4-flash": 8192,
    "openai/gpt-5.5": 16384,
    "openai/gpt-5.6-luna": 16384,
    "openai/gpt-chat-latest": 16384,
    "qwen/qwen3.6-flash": 8192,
    "qwen/qwen3.7-plus": 8192,
};
const DEFAULT_MAX_OUTPUT = 4096; // conservative fallback for unlisted models

// Token headroom to reserve for reasoning at each effort level. On OpenAI-style
// APIs the output cap also counts reasoning tokens, so this is added on top.
const REASONING_HEADROOM = { none: 0, minimal: 256, low: 1024, medium: 4096, high: 8192 };

// ─── Per-model request tuning ────────────────────────────────────────
// Declared at module scope so every function below can read them and they are
// always initialized before use (avoids the temporal-dead-zone ReferenceError).
// Keys must be the EXACT OpenRouter IDs you send (and that show up in your log).
//
// NOTE on reasoning:
//   - OpenAI gpt-5.x understand effort tiers → use { effort: "minimal" }.
//   - DeepSeek / Qwen treat effort as "reasoning ON", which is SLOWER. They had
//     reasoning on by default, so we explicitly disable it: { enabled: false }.
//   - If a model ever starts returning HTTP 400 on { enabled: false } it has
//     MANDATORY reasoning — change that one entry to {} to omit the param instead.
const modelConfig = {
    // Non-OpenAI: reasoning off (was on by default; large latency win).
    "deepseek/deepseek-v4-pro":   { reasoning: { enabled: false } },
    "deepseek/deepseek-v4-flash": { reasoning: { enabled: false } },
    "qwen/qwen3.6-flash":         { reasoning: { enabled: false } },
    "qwen/qwen3.7-plus":          { reasoning: { enabled: false } },

    // OpenAI: effort tiers work as intended.
    "openai/gpt-5.5":             { reasoning: { effort: "minimal" }, verbosity: "low" },
    "openai/gpt-5.6-luna":        { reasoning: { effort: "minimal" }, verbosity: "low" },
    "openai/gpt-chat-latest": {},   // non-reasoning: send nothing extra
    // Meta: Muse-Ember is a small model, so we can afford to request low-effort reasoning.
    'meta/muse-ember': { reasoning: { effort: 'low' }, reasoningHeadroom: 4000 }
};

// Fallback models per primary. Keys must be the EXACT prefixed OpenRouter IDs.
const fallbackMap = {
    "openai/gpt-5.5":    ["openai/gpt-chat-latest"],
    "qwen/qwen3.7-plus": ["qwen/qwen3.6-flash"],
};

/**
 * Compute a safe max output-token budget for a translation request.
 *
 * @param {number} promptTokens        Estimated input tokens.
 * @param {string} model               Full prefixed id, e.g. "qwen/qwen3.7-plus".
 * @param {object} [opts]
 * @param {number} [opts.expansion=1.8] Output/input length ratio. Bump up if you
 *                                      see truncation (German, Finnish, from CJK…).
 * @param {number} [opts.floor=256]     Never cap below this.
 * @param {string} [opts.effort="none"] Reasoning effort you're sending for this model.
 * @returns {number} max output tokens to send.
 */
function computeMaxTokens(promptTokens, model, opts = {}) {
    const { expansion = 1.8, floor = 256, effort = "none" } = opts;

    const outputEstimate = Math.max(Math.ceil(promptTokens * expansion), floor);
    const budget = outputEstimate + (REASONING_HEADROOM[effort] ?? 0);
    const ceiling = MODEL_MAX_OUTPUT[model] ?? DEFAULT_MAX_OUTPUT;

    return Math.min(budget, ceiling);
}
// ─────────────────────────────────────────────────────────────────────

// Call this at the start of your translation batch loop
function startTranslationBatch() {
  localStorage.setItem('openai_prompt_sent', 'false');
}

// Call this at the end of your translation batch loop or when needed
function endTranslationBatch() {
  localStorage.removeItem('openai_prompt_sent');
}
function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function openRouterTranslate(original, destlang, record, apikeyOpenRouter, OpenAIPrompt, preverbs, rowId, transtype, plural_line, formal, locale, convertToLower, editor, counter, OpenRouterSelect, OpenAItemp, spellCheckIgnore, OpenAITone, is_editor, openAiGloss) {
    var timeout = 50;
    errorstate = "OK";
    //console.debug("Starting openRouterTranslate for rowId:", rowId, "original:", original)
    // Preprocess original
    var originalPreProcessed = await preProcessOriginal(original, preverbs, "openRouter");
   // console.debug("Preprocessed original:", originalPreProcessed)
    // Wait the timeout delay if needed
    // await delay(timeout);
    const start = performance.now();
    // Await the translation call
    var result = await getopenRouter(original, destlang, record, apikeyOpenRouter, OpenAIPrompt, originalPreProcessed, rowId, transtype, plural_line, formal, locale, convertToLower, is_editor, counter, OpenRouterSelect, OpenAItemp, spellCheckIgnore, OpenAITone, openAiGloss);
    //const duration = performance.now() - start;
    const durationSeconds = (performance.now() - start) / 1000;
    console.debug(`model:` + OpenRouterSelect+ ` took ${durationSeconds.toFixed(3)}s`);
    // You can handle errorstate or result here if needed
    return result;
}

async function getopenRouter(
  original, language, record, apikeyOpenRouter, OpenAIPrompt,
  originalPreProcessed, rowId, transtype, plural_line, formal,
  locale, convertToLower, editor, counter,OpenRouterSelect,
  OpenAItemp, spellCheckIgnore, OpenAITone, openAiGloss
) {
  var show_debug = false
  var myTtranslatedText = "";
  let current = document.querySelector(`#editor-${rowId} span.panel-header__bubble`);
    let prevstate = current ? current.innerText : "";
    
  let destlang = language;
    language = language.toUpperCase();
    var messages;

  // Strip [[COMMENT]] lines, then fill static placeholders once.
  if (typeof stripPromptComments === "function") {
        OpenAIPrompt = stripPromptComments(OpenAIPrompt);
  }

  let tempPrompt = OpenAIPrompt + '\n'
    let myprompt = "";

  // Handle tone and language in prompt
  let basePrompt = tempPrompt;

if (OpenAITone === 'formal') {
  if (destlang === 'nl') {
    basePrompt = basePrompt.replaceAll("{{tone}}", OpenAITone + " and use 'u' instead of 'je'");
  } else if (destlang === 'de') {
    basePrompt = basePrompt.replaceAll("{{tone}}", OpenAITone + " and use 'Sie' instead of 'du'");
  } else if (destlang === 'fr') {
    basePrompt = basePrompt.replaceAll("{{tone}}", OpenAITone + " use 'vous' instead of 'tu'");
  } else {
    basePrompt = basePrompt.replaceAll("{{tone}}", OpenAITone);
  }
} else {
  basePrompt = basePrompt.replaceAll("{{tone}}", OpenAITone);
}

basePrompt = basePrompt.replaceAll("{{toLanguage}}",
  destlang === 'nl' ? 'Dutch' :
  destlang === 'de' ? 'German' :
  destlang === 'fr' ? 'French' :
  destlang === 'uk' ? 'Ukrainian' :
  destlang === 'es' ? 'Spanish' :
  destlang === 'id' ? 'Indonesian' :
  destlang === 'it' ? 'Italian' :
  destlang === 'pt' ? 'Portuguese' :
  destlang === 'ru' ? 'Russian' :
  destlang
);

    // compact glossary (IMPORTANT IMPROVEMENT)
    //console.debug("Original glossary:", openAiGloss)
    const filteredGloss = pruneGlossary(openAiGloss, originalPreProcessed,record);
    //console.debug("Filtered glossary (line breaks):", filteredGloss)
const compactGloss = filteredGloss.replace(/\n+/g, "|");
// console.debug("Filtered glossary:", compactGloss)
const content = 
`INSTRUCTIONS:
${basePrompt}
GLOSSARY:
${compactGloss}
SOURCE_TEXT:
${originalPreProcessed}
RULE:
Return only translation.`;

messages = [
  {
    role: "user",
    content
  }
];

  if (OpenRouterSelect === 'undefined' || !OpenRouterSelect) {
    messageBox("error", "You did not set the OpenRouter model!<br> Please check your options");
        return "NOK";
    }

    const mymodel = OpenRouterSelect.toLowerCase();

    if (toBoolean(DebugMode)) console.debug("Model selected:", mymodel);
    const prompt_tokens = await estimateMaxTokens(content);
    const effort = modelConfig[mymodel]?.reasoning?.effort ?? "none";
    const max_Tokens = computeMaxTokens(prompt_tokens, mymodel, { effort });

    const base = {
        model: mymodel,
        messages,
        max_tokens: max_Tokens,   // OpenRouter normalized field — applies across all providers
        top_p: Number(Top_p),
        temperature: OpenAItemp,
        frequency_penalty: 0,
        presence_penalty: 0,
        apiKey: apikeyOpenRouter,
        prompt_cache_key: "WPTF translation",
    };

    let dataNew = { ...base, ...(modelConfig[mymodel] ?? {}) };

    const fallbacks = fallbackMap[mymodel];
    if (fallbacks) dataNew.models = [mymodel, ...fallbacks];
  
    try {
        const start = Date.now()
        //console.debug("We start call at :",start)
        const result = await new Promise((resolve) => {
            chrome.runtime.sendMessage(
                { action: "openRouter", data: { ...dataNew } },  // ✅ clone meesturen

              (res) => {
                  //console.debug("openRouter chrome message response:", res);
                  //console.debug("openRouter model used:", res.modelUsed);
                  resolve(res);
              }
            );
        });
       let duration = ((Date.now() - start) / 1000).toFixed(2);
       if (toBoolean(DebugMode)) console.debug("openRouter proxy response (raw):", result.result," ",duration);
       if (!result) {
        console.debug("openRouter proxy returned undefined");
        return "NOK";
    }

       if (result.error) {
        const duration = ((Date.now() - start) / 1000).toFixed(2);
           if (toBoolean(DebugMode)) console.debug(`[${new Date().toISOString()}] "openRouter proxy error:" ${duration}s`, result.error);
            // Example of result.error: "Request failed (401): <some text>"
           const match = result.error.match(/Request failed \((\d+)\)/);
           const statusCode = match ? match[1] : "unknown";
           //console.debug("Editor:",editor)
           if (statusCode == '400') {
               if (editor) {
                   messageBox(
                       "warning",
                       `Request failed with status ${statusCode} <br>${result.error}`
                   );
               }
               else {
                   return `Error 400`;
               }
           }
           else if (statusCode == '401') {
               if (editor) {
                   messageBox(
                       "warning",
                       `Request failed with status ${statusCode}. Please check your license!`
                   );
               }
               else {
                   return `Error 401`;
               }
           }
           else if (statusCode == '403') {
               if (editor) {
                   messageBox(
                       "warning",
                       `Request failed with status ${statusCode}. Country not supported!`
                   );
               }
               else {
                   return `Request failed with status ${statusCode}. Country not supported!`;
               }
           }
            if (statusCode == '404') {
               if (editor) {
                   messageBox(
                       "warning",
                       `Request failed with status ${statusCode}. Please check your license!<br> ${result.error}`
                   );
               }
               else {
                   return `Error 401`;
               }
           }
           else if (statusCode == '429') {
               if (editor) {
                   messageBox(
                       "warning",
                       `Request failed with status ${statusCode}. Rate limit reached!`
                   );
               }
               else {
                   return `Request failed with status ${statusCode}. Rate limit reached!`;
               }
           }
           else if (statusCode == '500') {
               if (editor) {
                   messageBox(
                       "warning",
                       `Request failed with status ${statusCode}. Server issue!`
                   );
               }
               else {
                   return `Request failed with status ${statusCode}. Server issue!`;
               }
           }
           else {
               return `Request failed with status ${statusCode}. Some undefined error happened!`;
           }
    }
    duration = ((Date.now() - start) / 1000).toFixed(2);
    if (toBoolean(DebugMode)) console.debug("openRouter proxy response (raw):", result.result," ",duration);

   //const data = result.result; // raw proxy response
       let text = result.result || "";
        
   if (text === '""' || text === "") {
       text = "No suggestions";
   }

    // Post-processing after successful result
    const start1 = Date.now()
    //console.debug("text received:",text)
    myTranslatedText = await postProcessTranslation(
        original,
        text,
        replaceVerb,
        originalPreProcessed,
        "openRouter",
        convertToLower,
        spellCheckIgnore,
        locale
        );
        
    const duration2 = ((Date.now() - start1) / 1000).toFixed(2);
    if (toBoolean(DebugMode)) console.debug(`[${new Date().toISOString()}] myTranslatedText postprocessed ${duration2}s`, myTranslatedText);

    //if (show_debug) console.debug(`[${new Date().toISOString()}] text processed by postProcessTranslation`);
    const start2 = Date.now()
    await processTransl(
        original,
        myTranslatedText,
        language,
        record,
        rowId,
        transtype,
        plural_line,
        locale,
        convertToLower,
        current
    );

     const duration3 = ((Date.now() - start2) / 1000).toFixed(2);
    if (toBoolean(DebugMode)) console.debug(`[${new Date().toISOString()}] after processTransl ${duration3}s`);
    const durationSec = ((Date.now() - start) / 1000).toFixed(2);
    if (toBoolean(DebugMode)) console.debug(`[${new Date().toISOString()}] All processed in ${durationSec} sec`);

    return "OK";

    } catch (err) {
        console.error("Fetch OpenAI failed:", err);
        return null;
    }
}



// Herziene versie van reviewopenRouter
// - geeft altijd een Promise terug (zodat de aanroeper kan awaiten)
// - retry bij 429 / 5xx met oplopende wachttijd
// - tolerante interpretatie van het antwoord (Yes/Ja/Correct/OK, hoofdletterongevoelig)
// - elke regel krijgt altijd een status: ✅, ⚠, ❓ of ❌

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const REVIEW_MODEL = "anthropic/claude-sonnet-5.5";

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// Zet een statusicoon (en optioneel een reden) in de preview
function setReviewStatus(preview, icon, reason) {
    if (!preview) {
        console.debug("Geen preview-element voor deze regel");
        return;
    }
    preview.querySelector('.review-status')?.remove();
    preview.querySelector('.review-reason')?.remove();

    const status = document.createElement('span');
    status.className = 'review-status';
    status.textContent = icon + ' ';
    preview.insertBefore(status, preview.firstChild);

    if (reason) {
        const reasonElem = document.createElement('div');
        reasonElem.className = 'review-reason';
        reasonElem.innerText = reason;
        preview.appendChild(reasonElem);
    }
}

// Interpreteer het antwoord van het model
// Geeft { verdict: "ok" | "nok" | "unknown", reason: string }
function parseReviewAnswer(text) {
    const clean = (text || "")
        .trim()
        .replace(/^[\s*_"'`>#-]+/, "");   // markdown/quotes aan het begin weghalen

    if (/^(yes|ja|correct|ok|okay)\b/i.test(clean)) {
        return { verdict: "ok", reason: "" };
    }
    const noMatch = clean.match(/^(no|nee|incorrect)\b[\s,:.\-–]*([\s\S]*)/i);
    if (noMatch) {
        return { verdict: "nok", reason: noMatch[2].trim() || "No reason provided" };
    }
    return { verdict: "unknown", reason: clean || "Leeg antwoord" };
}

async function reviewopenRouter(original, language, record, apikeyOpenAI, OpenAIPrompt, reviewPrompt,
    originalPreProcessed, rowId, transtype, plural_line, formal, locale, convertToLower, editor,
    translatedText, preview) {
    console.debug("Starting reviewopenRouter for rowId:", rowId, "original:", original)
    // Functie als vervanging, zodat $-tekens in de tekst niet als patroon worden gelezen
    const prompt = reviewPrompt
        .replace('placeholder_original', () => original)
        .replace('placeholder_translated', () => translatedText);

    const body = {
        model: REVIEW_MODEL,
        messages: [{ role: 'user', content: prompt }],
        max_tokens: 1000,
        temperature: 0
    };

    const maxAttempts = 3;
    let lastError = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        let response;
        let data = null;
        try {
            response = await fetch(OPENROUTER_URL, {
                method: "POST",
                headers: {
                    "content-type": "application/json",
                    Authorization: "Bearer " + apikeyOpenAI,
                },
                body: JSON.stringify(body),
            });
            const isJson = response.headers.get('content-type')?.includes('application/json');
            data = isJson ? await response.json() : null;
        } catch (netErr) {
            // Netwerkfout: opnieuw proberen
            lastError = "Network error: " + netErr.message;
            console.debug(`Regel ${rowId}: ${lastError} (poging ${attempt})`);
            await sleep(1000 * attempt);
            continue;
        }

        if (response.ok) {
            const text = data?.choices?.[0]?.message?.content;
            if (typeof text !== "string" || text.trim() === "") {
                setReviewStatus(preview, '\u{2753}', "Geen tekst ontvangen");
                return "NOK";
            }
            console.debug(`Regel ${rowId}: review response:`, text);
            const result = parseReviewAnswer(text);
            if (result.verdict === "ok") {
                setReviewStatus(preview, '\u{2705}');
            } else if (result.verdict === "nok") {
                setReviewStatus(preview, '\u{26A0}', result.reason);
            } else {
                console.debug(`Regel ${rowId}: onverwacht antwoord:`, text);
                setReviewStatus(preview, '\u{2753}', result.reason);
            }
            return "OK";
        }

        // Foutafhandeling
        const status = response.status;
        const apiMessage = data?.error?.message || ("HTTP " + status);
        lastError = "Error " + status + ": " + apiMessage;

        if (status === 429 || status >= 500) {
            // Tijdelijk probleem: wachten en opnieuw proberen
            console.debug(`Regel ${rowId}: ${lastError} (poging ${attempt})`);
            await sleep(2000 * attempt);
            continue;
        }

        // 400 / 401 / 404 e.d.: opnieuw proberen heeft geen zin
        if (editor) {
            if (status === 401) {
                messageBox("error", "Error 401: authorization failed. Controleer je OpenRouter API key.");
            } else {
                messageBox("error", lastError);
            }
        }
        setReviewStatus(preview, '\u{274C}', lastError);
        return lastError;
    }

    // Alle pogingen mislukt
    if (editor) {
        messageBox("error", "Review mislukt na " + maxAttempts + " pogingen: " + lastError);
    }
    setReviewStatus(preview, '\u{274C}', lastError);
    return lastError || "NOK";
}