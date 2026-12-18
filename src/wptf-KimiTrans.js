/**
 * This file includes all functions for translating with the openAI API and uses a promise
 * It depends on commonTranslate for additional translation functions
 */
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

async function KimiTranslate(original, destlang, record, apikeyKimi, OpenAIPrompt, preverbs, rowId, transtype, plural_line, formal, locale, convertToLower, editor, counter, KimiSelect, OpenAItemp, spellCheckIgnore, OpenAITone, is_editor, openAiGloss) {
    var timeout = 50;
    errorstate = "OK";
    
    // Preprocess original
    var originalPreProcessed = await preProcessOriginal(original, preverbs, "Kimi");
    
    // Await the translation call
    var result = await getKimiTransAI(original, destlang, record, apikeyKimi, OpenAIPrompt, originalPreProcessed, rowId, transtype, plural_line, formal, locale, convertToLower, is_editor, counter, KimiSelect, OpenAItemp, spellCheckIgnore, OpenAITone, openAiGloss);
    //console.debug("Kimi result:",result)
    return result;
}

// FIX: added openAiGloss parameter, removed double comma in reviewTransAI call
async function AIreview(original, destlang, record, apikeyKimi, OpenAIPrompt, reviewPrompt, preverbs, rowId, transtype, plural_line, formal, locale, convertToLower, editor, translatedText, preview, openAiGloss, model, apikeyOpenRouter,translator,OpenRouterModel) {
    //console.debug("AIreview called for rowId:", rowId, "original:", original, "translatedText:", translatedText); 
    var originalPreProcessed = original;
    if (apikeyKimi != "") {
        var result = await reviewTransAI(original, destlang, record, apikeyKimi, OpenAIPrompt, reviewPrompt, originalPreProcessed, rowId, transtype, plural_line, formal, locale, convertToLower, editor, translatedText, preview, openAiGloss,model, apikeyOpenRouter,translator,OpenRouterModel);
    }
    else {
        errorstate = "No apikey provided!"
    }
    return errorstate;
}


async function getKimiTransAI(
  original, language, record, apikeyKimi, OpenAIPrompt,
  originalPreProcessed, rowId, transtype, plural_line, formal,
  locale, convertToLower, editor, counter, KimiSelect,
  OpenAItemp, spellCheckIgnore, OpenAITone, openAiGloss
) {
  var show_debug = false;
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
  let tempPrompt = OpenAIPrompt + '\n';
  let myprompt = "";

  // Handle tone and language in prompt
  if (OpenAITone === 'formal') {
    if (destlang === 'nl') {
      myprompt = tempPrompt.replaceAll("{{tone}}", OpenAITone + " and use 'u' instead of 'je'");
    } else if (destlang === 'de') {
      myprompt = tempPrompt.replaceAll("{{tone}}", OpenAITone + " and use 'Sie' instead of 'du'");
    } else if (destlang === 'fr') {
      myprompt = tempPrompt.replaceAll("{{tone}}", OpenAITone + " use 'vous' instead of 'tu'");
    } else {
      myprompt = tempPrompt.replaceAll("{{tone}}", OpenAITone);
    }
  } else {
    myprompt = tempPrompt.replaceAll("{{tone}}", OpenAITone);
  }
  //console.debug("Prompt after tone and language handling:", myprompt);
  // Compact glossary
  const filteredGloss = pruneGlossary(openAiGloss, originalPreProcessed, record);
  const compactGloss = filteredGloss.replace(/\n+/g, "|");

  // Replace glossary and language names
  myprompt = myprompt.replaceAll("{{OpenAiGloss}}", compactGloss);

  if (destlang === 'nl') myprompt = myprompt.replaceAll("{{toLanguage}}", 'Dutch');
  else if (destlang === 'de') myprompt = myprompt.replaceAll("{{toLanguage}}", 'German');
  else if (destlang === 'fr') myprompt = myprompt.replaceAll("{{toLanguage}}", 'French');
  else if (destlang === 'uk') myprompt = myprompt.replaceAll("{{toLanguage}}", 'Ukrainian');
  else if (destlang === 'es') myprompt = myprompt.replaceAll("{{toLanguage}}", 'Spanish');
  else if (destlang === 'id') myprompt = myprompt.replaceAll("{{toLanguage}}", 'Indonesian');
  else if (destlang === 'it') myprompt = myprompt.replaceAll("{{toLanguage}}", 'Italian');
  else if (destlang === 'pt') myprompt = myprompt.replaceAll("{{toLanguage}}", 'Portuguese');
  else if (destlang === 'ru') myprompt = myprompt.replaceAll("{{toLanguage}}", 'Russian');
  else myprompt = myprompt.replaceAll("{{toLanguage}}", destlang);

  if (!originalPreProcessed) {
    originalPreProcessed = "No result of {originalPreprocessed} for original it was empty!";
    }

  // Shared prompt expects a JSON array of items; send this single line as a batch of one
  myprompt = myprompt.replaceAll("{{text}}", JSON.stringify([{ i: rowId, t: originalPreProcessed }]));
  //  console.debug("Prompt after all replacements:", myprompt)
  let maxTokens = estimateMaxTokens(originalPreProcessed);
  max_Tokens = maxTokens +4000;
  // Models that always reason (k3, k2.7-code) share one budget for reasoning+content.
  {
    const _m = (KimiSelect || '').toLowerCase();
    if (_m === 'kimi-k3' || _m.startsWith('kimi-k2.7-code')) max_Tokens = Math.max(max_Tokens, 16000);
  }

  messages = [
    { role: 'user', content: myprompt }
  ];

  if (KimiSelect === 'undefined' || !KimiSelect) {
    messageBox("error", "You did not set the Kimi model!<br> Please check your options");
    return "NOK";
  }

    //const mymodel = OpenAISelect.toLowerCase();
    const mymodel = KimiSelect;

    const dataNew = {
        model: mymodel,
        messages,
        max_tokens: max_Tokens,
        apiKey: apikeyKimi,
    };

    // Reasoning control — same rules as the bulk path (translatePageKimi):
    //   kimi-k3          -> low reasoning_effort (k3 always reasons)
    //   kimi-k2.6 / k2.5 -> thinking disabled (translation needs no reasoning)
    // Never send both `thinking` and `reasoning_effort` — Moonshot returns 400.
    // Reuse the shared helper if it's loaded; otherwise fall back to the inline rules.
    if (typeof kimiReasoningParams === 'function') {
        Object.assign(dataNew, kimiReasoningParams(mymodel));
    } else {
        const _m = (mymodel || '').toLowerCase();
        if (_m === 'kimi-k3') dataNew.reasoning_effort = 'low';
        else if (_m.startsWith('kimi-k2.6') || _m.startsWith('kimi-k2.5')) dataNew.thinking = { type: 'disabled' };
    }

    if (show_debug) console.debug("payload:", dataNew);

    try {
    const start = Date.now();
    const result = await new Promise((resolve) => {
      chrome.runtime.sendMessage(
        { action: "Kimi", data: dataNew },
        (res) => resolve(res)
      );
    });
    //  console.debug("Raw response from Kimi proxy:", result.error)
    if (!result) {
      console.debug("Kimi proxy returned undefined");
      return "NOK";
    }

    if (result.error) {
  const duration = ((Date.now() - start) / 1000).toFixed(2);
  if (toBoolean(DebugMode)) console.debug(`[${new Date().toISOString()}] Kimi proxy error: ${duration}s`, result.error);

  // Normalize: result.error can be a string or an object
  const errorStr = typeof result.error === 'string' ? result.error : JSON.stringify(result.error);

  // Try to extract HTTP status code from "Request failed (400): ..." pattern
  const match = errorStr.match(/Request failed \((\d+)\)/);
  let statusCode = match ? match[1] : "unknown";

  // Fallback: try to parse the embedded JSON for more detail
  let errorMessage = errorStr;
  try {
    const jsonMatch = errorStr.match(/Request failed \(\d+\): (\{[\s\S]*\})/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[1]);
      errorMessage = parsed?.error?.message ?? errorStr;
    }
  } catch (_) {}
       // console.debug("Extracted status code:", statusCode, "Error message:", errorMessage)
  if (statusCode === '400') {
    if (editor) messageBox("warning", `Request failed with status ${statusCode}<br>${errorMessage}`);
    return `Error 400`;
  }
  else if (statusCode === '401') {
    if (editor) messageBox("warning", `Request failed with status ${statusCode}. Please check your license!`);
    else return `Error 401`;
  } else if (statusCode === '403') {
    if (editor) messageBox("warning", `Request failed with status ${statusCode}. Country not supported!`);
    else return `Request failed with status ${statusCode}. Country not supported!`;
  } else if (statusCode === '404') {
    if (editor) messageBox("warning", `Request failed with status ${statusCode}. Please check your license!<br>${errorMessage}`);
    else return `Error 404`;
  } else if (statusCode === '429') {
    if (editor) messageBox("warning", `Request failed with status ${statusCode}. Rate limit reached!`);
    else return `Request failed with status ${statusCode}. Rate limit reached!`;
  } else if (statusCode === '500') {
    if (editor) messageBox("warning", `Request failed with status ${statusCode}. Server issue!`);
    else return `Request failed with status ${statusCode}. Server issue!`;
  } else {
    if (editor) messageBox("warning", `Request failed with status ${statusCode}.<br>${errorMessage}`);
    else return `Request failed with status ${statusCode}. ${errorMessage}`;
  }
}

    const duration = ((Date.now() - start) / 1000).toFixed(2);
    if (toBoolean(DebugMode)) console.debug("Kimi proxy response (raw):", result.result, " ", duration);

    const data = result.result;
    let text = data?.choices?.[0]?.message?.content?.trim() ?? "";

    // Shared prompt returns {"results":[{"i","tr"}]} — pull out the single translation
    const parsed = parseKimi(text);
    if (parsed && parsed.length) text = parsed[0].tr;

    //console.debug("Kimi proxy response (trimmed):", text)
    if (text === '""' || text === "" || text == null) {
      text = "No suggestions";
    }

    const start1 = Date.now();
    myTranslatedText = await postProcessTranslation(
      original, text, replaceVerb, originalPreProcessed,
      "Kimi", convertToLower, spellCheckIgnore, locale
    );

    const duration2 = ((Date.now() - start1) / 1000).toFixed(2);
    if (toBoolean(DebugMode)) console.debug(`[${new Date().toISOString()}] myTranslatedText postprocessed ${duration2}s`, myTranslatedText);

    const start2 = Date.now();
    await processTransl(
      original, myTranslatedText, language, record, rowId,
      transtype, plural_line, locale, convertToLower, current
    );

    const duration3 = ((Date.now() - start2) / 1000).toFixed(2);
    if (toBoolean(DebugMode)) console.debug(`[${new Date().toISOString()}] after processTransl ${duration3}s`);
    const durationSec = ((Date.now() - start) / 1000).toFixed(2);
    if (toBoolean(DebugMode)) console.debug(`[${new Date().toISOString()}] All processed in ${durationSec} sec`);

    return "OK";

  } catch (err) {
    console.error("Fetch Kimi failed:", err);
    return null;
  }
}


// FIX: added openAiGloss parameter, filters glossary and injects into review prompt
// Herziene reviewTransAI
// Wijzigingen t.o.v. origineel:
//  1. Antwoord wordt tolerant gelezen (Yes/Ja/Correct/OK, hoofdletterongevoelig, ook met ** of quotes ervoor)
//  2. Leeg antwoord of afgekapt antwoord (finish_reason "length") geeft ❓ in plaats van een onterechte ⚠
//  3. Fouten (429, 400, netwerk) geven ❌ op de regel, zodat geen regel meer "overgeslagen" lijkt
//  4. Retry bij 429 en 5xx
//  5. Voor OpenRouter geen top_p / n / stop meer naast temperature (geeft bij Claude een 400)
//  6. Statusicoon wordt altijd netjes vervangen (geen innerHTML in innerText meer)
//  7. Null-check op het tekstveld voor de correctie

// Modellen waarvan we gezien hebben dat reasoning verplicht is (geldt zolang de pagina open is)
const reasoningMandatoryModels = new Set();

const STATUS_ICONS = ['\u{2705}', '\u{26A0}', '\u{2753}', '\u{274C}'];

function sleepMs(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// Haalt vorige status, reden en correctie weg en zet een nieuw icoon voor de tekst
function setPreviewStatus(preview, icon) {
    if (!preview) return;
    preview.querySelector('.review-reason')?.remove();
    preview.querySelector('.review-correction')?.remove();
    let txt = preview.innerText;
    // alle eerder gezette statusiconen aan het begin verwijderen
    let changed = true;
    while (changed) {
        changed = false;
        txt = txt.replace(/^\s+/, "");
        for (const ic of STATUS_ICONS) {
            if (txt.startsWith(ic)) {
                txt = txt.slice(ic.length);
                changed = true;
            }
        }
        // variation selector (U+FE0F) die soms achter ⚠ staat
        if (txt.startsWith('\u{FE0F}')) { txt = txt.slice(1); changed = true; }
    }
    preview.innerText = icon + " " + txt;
}
function setMyCheckBox(rowId) {
    if (!preview) return;
        var is_pte = document.querySelector("#bulk-actions-toolbar-top") !== null;
     
        if (is_pte) {
            checkset = document.querySelector((`#preview-${rowId} input[type="checkbox"]`));
            checkset.checked = true
            SavelocalButton = document.querySelector("#preview-" + rowId + " .tf-save-button") ||
                document.querySelector("#preview-" + rowId + " .tf-save-button-disabled");
            SavelocalButton.innerText = __("Save")

        }
        else {
            checkset = document.querySelector((`#preview-${rowId} input[type="myCheckBox"]`));
            checkset.checked = true
            SavelocalButton = document.querySelector("#preview-" + rowId + " .tf-save-button") ||
                document.querySelector("#preview-" + rowId + " .tf-save-button-disabled");
            SavelocalButton.innerText = __("Save")
        }  
}
function addPreviewNote(preview, className, cssText, text) {
    if (!preview || !text) return;
    const el = document.createElement('div');
    el.className = className;
    el.style.cssText = cssText;
    el.innerText = text;
    preview.appendChild(el);
}

// Interpreteert het antwoord: { verdict: "ok"|"nok"|"unknown", reason, correction }
function parseReview(text) {
    const clean = (text || "").trim().replace(/^[\s*_"'`>#-]+/, "");

    if (/^(yes|ja|correct|ok|okay)\b/i.test(clean)) {
        return { verdict: "ok", reason: "", correction: null };
    }
    if (/^(no|nee|incorrect)\b/i.test(clean)) {
        const reasonMatch = clean.match(/^(?:no|nee|incorrect)\b[\s,:.\-–]*([\s\S]*?)(?:\n\s*\**\s*(?:Correction|Correctie)\s*\**\s*:|$)/i);
        const reason = reasonMatch && reasonMatch[1] ? reasonMatch[1].trim() : "No reason provided";
        const correctionMatch = clean.match(/(?:Correction|Correctie)\s*\**\s*:\s*\**\s*([\s\S]*)$/i);
        const correction = correctionMatch && correctionMatch[1] ? correctionMatch[1].trim() : null;
        return { verdict: "nok", reason: reason || "No reason provided", correction };
    }
    return { verdict: "unknown", reason: clean, correction: null };
}

async function reviewTransAI(original, language, record, apikeyKimi, OpenAIPrompt, reviewPrompt, originalPreProcessed, rowId, transtype, plural_line, formal, locale, convertToLower, editor, translatedText, preview, openAiGloss, model, apikeyOpenRouter, translator, OpenRouterModel) {
    let errorstate = "NOK";
    language = language.toUpperCase();

    // Glossary filteren en in de prompt zetten
    const filteredGloss = pruneGlossary(openAiGloss, original, record);
    const compactGloss = filteredGloss.replace(/\n+/g, "|");

    // Label 'Lokaal' verwijderen als losse regel
    const cleaned = translatedText
        .replace(/^\s*Lokaal\s*$/gim, "")
        .replace(/\n{2,}/g, "\n")
        .trim();

    // Functie als vervanging, zodat $-tekens in de tekst niet als patroon worden gelezen
    let prompt = reviewPrompt
        .replace('{{placeholder_original}}', () => original)
        .replace('{{placeholder_translated}}', () => cleaned)
        .replace('{{OpenAiGloss}}', () => compactGloss);

    const maxTokens = estimateMaxTokens(originalPreProcessed) + 1000;
    let messages = [{ role: 'user', content: prompt }];

    let myLink, myKey, mymodel;
    if (translator == "openRouter") {
        myLink = "https://openrouter.ai/api/v1/chat/completions";
        myKey = apikeyOpenRouter;
        mymodel = OpenRouterModel;
    } else if (translator == 'koboldCpp') {
        myLink = "http://localhost:5001/v1/chat/completions";
        mymodel = "koboldCpp";
    } else {
        myLink = "https://api.openai.com/v1/chat/completions";
        myKey = apikeyOpenAI;   // let op: komt uit globale scope, geen parameter van deze functie
        mymodel = model;
    }

    let data1;
    if (translator == "openRouter") {
        // Minimale set parameters: werkt voor Claude, GPT, Gemini, DeepSeek enz.
        // Reasoning uit: reasoning-tokens tellen mee voor max_tokens en kunnen
        // het hele budget opmaken (finish_reason "length" met lege content)
        // Modellen met verplichte reasoning: lage effort en ruim budget,
        // zodat er na het nadenken nog ruimte is voor het antwoord
        const mandatory = reasoningMandatoryModels.has(mymodel);
        data1 = {
            model: mymodel,
            messages,
            max_tokens: mandatory ? maxTokens + 4000 : maxTokens,
            temperature: 0,
            reasoning: { effort: mandatory ? "low" : "none" },
        };
    } else if (mymodel === "gpt-5" || mymodel === "gpt-5-mini" || mymodel === "gpt-5-nano") {
        data1 = {
            model: mymodel,
            messages,
            max_completion_tokens: maxTokens,
            reasoning_effort: 'minimal',
            verbosity: 'low',
            prompt_cache_key: 'WPTF translation',
        };
    } else if (["gpt-5.1", "gpt-5.1-mini", "gpt-5.1-nano", "gpt-5.4", "gpt-5.5"].includes(mymodel)) {
        data1 = {
            model: mymodel,
            messages,
            max_completion_tokens: maxTokens,
            top_p: Number(Top_p),
            reasoning_effort: 'none',
            verbosity: 'low',
            prompt_cache_key: 'WPTF translation',
        };
    } else if (mymodel === "gpt-5.3-chat-latest") {
        data1 = {
            model: mymodel,
            messages,
            max_completion_tokens: maxTokens,
            top_p: Number(Top_p),
            reasoning_effort: 'medium',
            verbosity: 'low',
            prompt_cache_key: 'WPTF translation',
        };
    } else if (mymodel === "koboldCpp") {
        messages = [
            { role: 'system', content: prompt },
            { role: 'user', content: originalPreProcessed },
            { role: 'assistant', content: "" }
        ];
        data1 = {
            model: "koboldCpp",
            messages,
            max_tokens: maxTokens,
            temperature: 0,
            repeat_penalty: 1.1,
            top_k: Number(Top_k),
            think: false,
        };
    } else {
        data1 = {
            model: mymodel,
            messages,
            max_tokens: maxTokens,
            temperature: 0,
            top_p: Number(Top_p),
        };
    }

    const maxAttempts = 3;
    let lastError = "NOK";

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        let response, data;
        try {
            response = await fetch(myLink, {
                body: JSON.stringify(data1),
                method: "POST",
                headers: {
                    "content-type": "application/json",
                    Authorization: "Bearer " + myKey,
                },
            });
            const isJson = response.headers.get('content-type')?.includes('application/json');
            data = isJson ? await response.json() : null;
        } catch (err) {
            lastError = "Network error: " + err.message;
            console.debug(`Review regel ${rowId}: ${lastError} (poging ${attempt}, model "${mymodel}")`);
            await sleepMs(1000 * attempt);
            continue;
        }

        if (!response.ok) {
            const statusCode = response.status;
            lastError = "Error " + statusCode + (data?.error?.message ? ": " + data.error.message : "");

            // Model verplicht reasoning en weigert effort "none":
            // onthouden en direct opnieuw met lage effort en ruimer budget (telt niet als poging)
            if (statusCode == 400 && data1.reasoning?.effort === "none" && /reasoning/i.test(lastError)) {
                reasoningMandatoryModels.add(mymodel);
                console.debug(`Model "${mymodel}" verplicht reasoning; vanaf nu effort "low"`);
                data1.reasoning = { effort: "low" };
                data1.max_tokens = maxTokens + 4000;
                attempt--;
                continue;
            }
            console.debug(`Review regel ${rowId}: ${lastError} (poging ${attempt}, model "${mymodel}")`);
            if (statusCode == 429 || statusCode >= 500) {
                await sleepMs(2000 * attempt);   // tijdelijk probleem: opnieuw proberen
                continue;
            }
            // 400 / 401 / 404: opnieuw proberen heeft geen zin
            if (editor) {
                if (statusCode == 401) messageBox("error", "Error 401 Authorization failed.");
                else messageBox("error", lastError);
            }
            setPreviewStatus(preview, '\u{274C}');
            addPreviewNote(preview, 'review-reason', 'font-size: 0.75em; color: #e53e3e; margin-top: 4px; font-style: italic;', lastError);
            return "Error " + statusCode;
        }

        // Succesvol antwoord
        // Loggen welk model gevraagd is en welk model/provider daadwerkelijk antwoordde
       // console.debug(`Review regel ${rowId}: gevraagd model "${mymodel}", antwoord van model "${data?.model ?? "?"}"` +
        //    (data?.provider ? ` via provider "${data.provider}"` : "") +
         //   ` | reasoning: ${JSON.stringify(data1.reasoning ?? "n.v.t.")}` +
         //   ` | tokens: ${data?.usage?.completion_tokens ?? "?"} output` +
         //   (data?.usage?.completion_tokens_details?.reasoning_tokens != null
         //       ? `, waarvan ${data.usage.completion_tokens_details.reasoning_tokens} reasoning` : "") +
         //   ` | finish_reason: ${data?.choices?.[0]?.finish_reason ?? "?"}`);

        const choice = data?.choices?.[0];
        const text = choice?.message?.content;

        if (typeof text !== "string" || text.trim() === "") {
            // Afgekapt door reasoning: nog een keer met een veel ruimer budget
            if (choice?.finish_reason === "length" && attempt < maxAttempts) {
                const current = data1.max_tokens ?? data1.max_completion_tokens ?? maxTokens;
                const bigger = current + 4000;
                if ("max_completion_tokens" in data1) data1.max_completion_tokens = bigger;
                else data1.max_tokens = bigger;
                console.debug(`Review regel ${rowId}: afgekapt, opnieuw met ${bigger} tokens`);
                continue;
            }
            const why = choice?.finish_reason === "length"
                ? "Antwoord afgekapt (max_tokens te laag)"
                : "Leeg antwoord ontvangen";
            //console.debug(`Review regel ${rowId}: ${why}`, data);
            setPreviewStatus(preview, '\u{2753}');
            addPreviewNote(preview, 'review-reason', 'font-size: 0.75em; color: #b7791f; margin-top: 4px; font-style: italic;', why);
            return "NOK";
        }

        const result = parseReview(text);

        if (result.verdict === "ok") {
            setPreviewStatus(preview, '\u{2705}');
            setMyCheckBox(rowId);
            errorstate = "OK";
        } else if (result.verdict === "nok") {
            setPreviewStatus(preview, '\u{26A0}');
            addPreviewNote(preview, 'review-reason', 'font-size: 0.75em; color: #e53e3e; margin-top: 4px; font-style: italic;', result.reason);

            if (result.correction) {
                const myEditor = document.querySelector(`#editor-${rowId}`);
                const myTranslatedText = myEditor?.querySelector("div.textareas.active .foreign-text");
                if (myTranslatedText) {
                    myTranslatedText.value = result.correction;
                } else {
                    console.debug(`Review regel ${rowId}: tekstveld voor correctie niet gevonden`);
                }
                addPreviewNote(preview, 'review-correction', 'font-size: 0.8em; color: #2f855a; margin-top: 4px;', result.correction);
            }
            errorstate = "OK";
        } else {
            // Model hield zich niet aan het antwoordformaat
            console.debug(`Review regel ${rowId}: onverwacht antwoord:`, text);
            setPreviewStatus(preview, '\u{2753}');
            addPreviewNote(preview, 'review-reason', 'font-size: 0.75em; color: #b7791f; margin-top: 4px; font-style: italic;', result.reason);
            errorstate = "NOK";
        }
        return errorstate;
    }

    // Alle pogingen mislukt
    if (editor) messageBox("error", "Review mislukt na " + maxAttempts + " pogingen: " + lastError);
    setPreviewStatus(preview, '\u{274C}');
    addPreviewNote(preview, 'review-reason', 'font-size: 0.75em; color: #e53e3e; margin-top: 4px; font-style: italic;', lastError);
    return "NOK";
}