/****************************************************
 * GEMINI BULK TRANSLATE PAGE
 * Same idea as translatePageClaude / translatePageOpenRouter:
 * several rows go to the API in one request as JSON
 *   [{"i":"<id>","t":"<text>","g":"<glossary for this item>"}]
 * and come back as {"results":[{"i":"<id>","tr":"<translation>"}]}
 *
 * - Uses the normal GeminiPrompt, no separate batch prompt is needed
 * - Uses the existing background message "Gemini"
 * - Translates only the selected rows, as line-by-line Gemini did
 * - Rows that come back missing or with damaged placeholders are sent again
 *
 * Shared helpers from other files:
 *   wptf-translatePageOllama.js     : ollamaPageCheckSelection, ollamaPageScan,
 *                                     ollamaPageLocalLabel, ollamaBatchSamePlaceholders
 *   wptf-translatePageOpenRouter.js : parseOR, enforceORGlossary
 ****************************************************/

const GEMINI_BATCH_DEFAULT_SIZE = 10;
const GEMINI_BATCH_MAX_CHARS = 12000;    // a fetch with keepalive may send at most 64 KB
const GEMINI_BATCH_PAUSE_MS = 3000;      // between batches, same as OpenRouter
const GEMINI_THINKING_HEADROOM = 8192;   // thinking tokens count for maxOutputTokens too
const GEMINI_MAX_WAIT_SECONDS = 65;      // do not wait longer than this for a rate limit

/** "nl" -> "Dutch", "pt-br" -> "Brazilian Portuguese" */
function geminiLanguageName(destlang) {
    try {
        return new Intl.DisplayNames(['en'], { type: 'language' }).of(destlang) || destlang;
    } catch {
        return destlang;
    }
}

/** Same tone rules as translateWithGemini(). */
function geminiResolveTone(OpenAITone, destlang) {
    const tone = (OpenAITone || "informal").toLowerCase();
    if (tone !== "formal") return tone;
    const baseLang = destlang.toLowerCase().split("-")[0];
    if (baseLang === "nl") return tone + " and use 'u' instead of 'je'";
    if (baseLang === "de") return tone + " and use 'Sie' instead of 'du'";
    if (baseLang === "fr") return tone + " and use 'vous' instead of 'tu'";
    return tone;
}

/**
 * The part of the prompt that is the same for every batch.
 * GeminiPrompt is written for one text ("return exactly one translation"),
 * so the JSON rules are placed around it and overrule that.
 */
function geminiBatchBasePrompt(GeminiPrompt, destlang, OpenAITone) {
    let rules = GeminiPrompt || "";
    if (typeof stripPromptComments === "function") rules = stripPromptComments(rules);

    const language = geminiLanguageName(destlang);
    const tone = geminiResolveTone(OpenAITone, destlang);
    const glossaryHint = 'The glossary terms are in the "g" field of each input item.';
    rules = rules
        .replaceAll("{{toLanguage}}", () => language)
        .replaceAll("{{tone}}", () => tone)
        .replaceAll("{{OpenAiGloss}}", () => glossaryHint)
        .replaceAll("{{glossary}}", () => glossaryHint)
        .replaceAll("{{text}}", () => "See the input items at the end of this prompt.");

    return `Translate every item of a JSON array from English to ${language}.
Each item has:
- "i": the id, return it unchanged
- "t": the text to translate
- "g": (optional) glossary terms for this item only, as "source" -> "target"

Apply the translation rules below to each "t" separately. Where they speak about
"the text" or "one translation", that means the text of one item.

### Translation rules
${rules}

### Output format (overrides every output rule above)
Return ONLY one JSON object, with one entry for every input item:
{"results":[{"i":"<id of the item>","tr":"<translation>"}]}
Never skip, merge or split items. Do not return "t" or "g". No markdown.
Keep tags like <x id="special_var1"/> and placeholders like %s and %1$s exactly as they are.`;
}

/** Array of [source, target] or a string -> '"source" -> "target", ...' */
function geminiGlossaryToString(pruned) {
    return Array.isArray(pruned)
        ? pruned.map(([source, target]) => `"${source}" -> "${target}"`).join(", ")
        : (pruned || "");
}

/** JSON mode normally gives clean JSON; otherwise skip the text around it, or use parseOR(). */
function geminiParseResults(raw) {
    for (const json of [raw, raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)]) {
        try {
            const parsed = JSON.parse(json);
            const results = Array.isArray(parsed) ? parsed : parsed?.results;
            if (Array.isArray(results)) return results.filter(r => r && typeof r === "object");
        } catch { /* not clean JSON */ }
    }
    return parseOR(raw) || [];
}

/** Force the glossary terms, but leave tags like <x id="special_var1"/> alone. */
function geminiEnforceGlossary(translation, glossary) {
    if (!glossary) return translation;
    return translation
        .split(/(<[^>]*>)/)
        .map((part, i) => i % 2 ? part : enforceORGlossary(part, glossary))
        .join("");
}

/** Split on number of items and text size. The forms of a plural stay together. */
function geminiBatchChunks(items, maxItems, maxChars) {
    const chunks = [];
    let current = [];
    let size = 0;
    for (const item of items) {
        const sameRow = current.length > 0 && current[current.length - 1].rowId === item.rowId;
        if (current.length && !sameRow &&
            (current.length >= maxItems || size + item.text.length > maxChars)) {
            chunks.push(current);
            current = [];
            size = 0;
        }
        current.push(item);
        size += item.text.length;
    }
    if (current.length) chunks.push(current);
    return chunks;
}

/** One request through background.js. Always resolves to { success, translation | error }. */
function geminiBatchSend(prompt, maxTokens, opts) {
    return new Promise(resolve => {
        chrome.runtime.sendMessage({
            action: "Gemini",
            data: {
                apiKey: opts.apikeyGemini,
                text: "",
                sourceLang: "en",
                targetLang: opts.destlang,
                formal: false,
                locale: opts.locale,
                model: opts.GeminiModel,
                prompt,
                max_tokens: maxTokens,
                Top_p,
                Top_k,
                jsonOutput: true
            }
        }, response => {
            const lastError = chrome.runtime.lastError;
            resolve(response || {
                success: false,
                error: lastError?.message || "No response from background.js"
            });
        });
    });
}

/** Wait and try again on a rate limit (429) or an overloaded server (500, 503). */
async function geminiBatchSendWithRetry(prompt, maxTokens, opts, maxRetries = 3) {
    for (let attempt = 0; ; attempt++) {
        const response = await geminiBatchSend(prompt, maxTokens, opts);
        if (response.success) return response;

        const error = String(response.error || "");
        if (!/HTTP (429|500|503)\b/.test(error) || attempt >= maxRetries) return response;

        // Google often tells how long to wait: "Please retry in 23.4s"
        const advised = error.match(/retry in ([\d.]+)\s*s/i);
        const seconds = advised ? Math.ceil(Number(advised[1])) + 1 : (attempt + 1) * 5;
        if (seconds > GEMINI_MAX_WAIT_SECONDS) return response;

        console.warn(`[Gemini Bulk] ${error} - waiting ${seconds}s`);
        geminiSpinner(__("Rate limited, waiting") + ` ${seconds}s`);
        await new Promise(r => setTimeout(r, seconds * 1000));
        geminiSpinner(__("Fetching translation…"));
    }
}

/** showTranslationSpinner() does nothing when there is a spinner, so replace it. */
function geminiSpinner(text) {
    hideTranslationSpinner();
    showTranslationSpinner(text);
}

/**
 * Translate one chunk. Returns Map(item -> translation), without the failed items.
 * Attempt 1: all items. Attempt 2: what is missing. Attempt 3: what is missing, one by one.
 * Throws when the API itself fails (key, quota, model, network).
 */
async function geminiTranslateChunk(chunk, basePrompt, opts) {
    const answers = new Map();
    const damaged = new Map();     // placeholders differ; used when nothing better comes back

    const request = async items => {
        const payload = items.map(item => ({
            i: item.id,
            t: item.text,
            ...(item.glossary ? { g: item.glossary } : {})
        }));
        const prompt = basePrompt + "\n\n### Input items\n" + JSON.stringify(payload);
        const chars = items.reduce((n, item) => n + item.text.length, 0);
        const maxTokens = GEMINI_THINKING_HEADROOM + chars + items.length * 60;

        const response = await geminiBatchSendWithRetry(prompt, maxTokens, opts);
        if (!response.success) {
            // An empty or blocked answer concerns this text only, other errors concern everything
            if (/no translation content/i.test(String(response.error))) return;
            throw new Error(response.error || "Unknown Gemini error");
        }

        const results = geminiParseResults(response.translation);
        for (const item of items) {
            const matches = results.filter(r => String(r.i).trim() === item.id);
            // Missing or ambiguous: never guess which row it belongs to
            if (matches.length !== 1 || typeof matches[0].tr !== "string" || !matches[0].tr.trim()) continue;
            const translation = matches[0].tr;
            if (ollamaBatchSamePlaceholders(item.text, translation)) answers.set(item, translation);
            else damaged.set(item, translation);
        }
    };
    const missing = () => chunk.filter(item => !answers.has(item));

    await request(chunk);
    if (missing().length) {
        console.warn("[Gemini Bulk] Sent again:", missing().map(item => item.id).join(", "));
        await request(missing());
    }
    if (chunk.length > 1) {
        for (const item of missing()) await request([item]);
    }
    for (const item of missing()) {
        if (damaged.has(item)) {
            console.warn("[Gemini Bulk] Check the placeholders of row", item.id);
            answers.set(item, damaged.get(item));
        }
    }
    return answers;
}

/****************************************************
 * MAIN ENTRY POINT
 * Returns 'OK', 'STOPPED' (cancelled or API error) or 'NOK' (settings missing).
 ****************************************************/
async function translatePageGemini(
    apikeyGemini,
    GeminiPrompt,
    GeminiModel,
    destlang,
    preTranslationReplace,
    postTranslationReplace,
    formal,
    convertToLower,
    spellCheckIgnore,
    OpenAITone,
    openAiGloss,
    geminiBatchSize = GEMINI_BATCH_DEFAULT_SIZE
) {
    setPostTranslationReplace(postTranslationReplace, formal);
    setPreTranslationReplace(preTranslationReplace);

    const locale = checkLocale();
    const spellIgnoreStr = Array.isArray(spellCheckIgnore)
        ? spellCheckIgnore.join('\n')
        : (typeof spellCheckIgnore === 'string' ? spellCheckIgnore : '');
    const getBubble = rowId =>
        document.querySelector('#editor-' + rowId + ' span.panel-header__bubble');

    const writeRow = async (row, original, preprocessed, translation, line) => {
        const finalText = postProcessTranslation(
            original, translation, replaceVerb,
            preprocessed, 'gemini', convertToLower, spellIgnoreStr, locale
        );
        await processTransl(
            original, finalText, destlang, row.record,
            row.rowId, row.transtype, line,
            locale, convertToLower, getBubble(row.rowId)
        );
    };

    try {
        if (!apikeyGemini) {
            messageBox("error", __("You did not set the Gemini API key!<br> Please check your options"));
            return 'NOK';
        }
        if (!GeminiModel || GeminiModel === 'undefined') {
            messageBox("error", __("You did not set the Gemini model!<br> Please check your options"));
            return 'NOK';
        }
        if (!(await ollamaPageCheckSelection())) return 'STOPPED';

        const { localRows, batchRows } = await ollamaPageScan();
        if (!localRows.length && !batchRows.length) {
            messageBox("info", __("No records are processed, as you did not select them! "));
            return 'STOPPED';
        }

        // Names, URLs and pretranslated rows do not need Gemini
        for (const row of localRows) {
            for (const form of row.forms) {
                const preprocessed = await preProcessOriginal(form.original, replacePreVerb, 'gemini');
                await writeRow(row, form.original, preprocessed, form.translation, form.line);
            }
            if (row.label) ollamaPageLocalLabel(row.rowId, row.forms.length);
        }

        // Same glossary as translateWithGemini(); openAiGloss when that one is not loaded
        const glossarySource = GLOBAL_GLOSSARY?.length ? GLOBAL_GLOSSARY : openAiGloss;
        const items = [];
        for (const row of batchRows) {
            const text = await preProcessOriginal(row.original, replacePreVerb, 'gemini');
            // Without tags, otherwise a term like "id" matches <x id="special_var1"/>
            const plainText = text.replace(/<[^>]*>/g, " ");
            items.push({
                ...row,
                text,
                id: row.transtype === 'plural' ? `${row.rowId}#${row.plural_line}` : String(row.rowId),
                glossary: geminiGlossaryToString(pruneGlossary(glossarySource, plainText, null))
            });
        }

        const basePrompt = geminiBatchBasePrompt(GeminiPrompt, destlang, OpenAITone);
        const batchSize = Number(geminiBatchSize) || GEMINI_BATCH_DEFAULT_SIZE;
        const chunks = geminiBatchChunks(items, batchSize, GEMINI_BATCH_MAX_CHARS);
        const failedRows = new Set();

        for (const [nr, chunk] of chunks.entries()) {
            if (nr > 0) await new Promise(r => setTimeout(r, GEMINI_BATCH_PAUSE_MS));
            geminiSpinner(__("Fetching translation…"));

            const answers = await geminiTranslateChunk(chunk, basePrompt,
                { apikeyGemini, GeminiModel, destlang, locale });
            hideTranslationSpinner();

            // A plural is only written when both forms are translated
            for (const item of chunk) {
                if (!answers.has(item)) failedRows.add(item.rowId);
            }
            // Write rows one by one: processTransl changes the page
            for (const item of chunk) {
                if (failedRows.has(item.rowId)) continue;
                try {
                    const translation = geminiEnforceGlossary(answers.get(item), item.glossary);
                    await writeRow(item, item.original, item.text, translation, item.plural_line);
                } catch (err) {
                    console.error(`[Gemini Bulk] Row ${item.rowId} could not be stored:`, err);
                    failedRows.add(item.rowId);
                }
            }
        }

        if (failedRows.size) {
            console.warn('[Gemini Bulk] Rows not translated:', [...failedRows]);
            messageBox("error", __("Translation is ready") + ". " +
                __("Rows not translated: ") + failedRows.size);
        } else {
            messageBox("info", __("Translation is ready"));
        }
        return 'OK';
    } catch (err) {
        console.error("[Gemini Bulk]", err);
        messageBox("error", "Gemini error: " + err.message);
        return 'STOPPED';
    } finally {
        hideTranslationSpinner();
        const progressbar = document.querySelector('.indeterminate-progress-bar');
        if (progressbar) progressbar.style.display = 'none';
    }
}