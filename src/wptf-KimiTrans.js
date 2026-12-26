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
