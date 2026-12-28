/**
 * Batch (page) translation with the Ollama API, local and online.
 *
 * Uses the same "ollama_translate" background message as translateWithOllama(),
 * so useLocal / apiKey decide where the request goes, exactly as for single rows.
 *
 * Several rows are sent in one request, each preceded by a marker line (@@1@@).
 * Rows that come back missing, empty, with damaged placeholders or without their
 * glossary terms are retried one at a time, so a bad answer never ends up in the wrong row.
 */

// Batch size, chosen by the LocalOllama setting (local = offline)
const OLLAMA_BATCH_LIMITS = {
    local: { maxItems: 8, maxChars: 2500 },
    online: { maxItems: 25, maxChars: 8000 }
};

// Keep this constant: a changing num_ctx makes a local Ollama reload the model.
const OLLAMA_BATCH_NUM_CTX = 8192;

const OLLAMA_BATCH_LANGUAGES = {
    af: "Afrikaans", ar: "Arabic", bg: "Bulgarian",
    bn: "Bengali", cs: "Czech", da: "Danish",
    de: "German", el: "Greek", es: "Spanish",
    et: "Estonian", fa: "Persian", fi: "Finnish",
    fr: "French", he: "Hebrew", hi: "Hindi",
    hr: "Croatian", hu: "Hungarian", hy: "Armenian",
    id: "Indonesian", it: "Italian", ja: "Japanese",
    ka: "Georgian", ko: "Korean", lt: "Lithuanian",
    lv: "Latvian", mk: "Macedonian", ms: "Malay",
    nl: "Dutch", no: "Norwegian", pl: "Polish",
    pt: "Portuguese", ro: "Romanian", ru: "Russian",
    sk: "Slovak", sl: "Slovenian", sq: "Albanian",
    sr: "Serbian", sv: "Swedish", th: "Thai",
    tr: "Turkish", uk: "Ukrainian", ur: "Urdu",
    vi: "Vietnamese", zh: "Chinese"
};

/**
 * @param {Array}  rows  [{ original, record, rowId, transtype, plural_line, current }]
 * @param {Object} opts  {
 *     destlang, locale, ollamaPrompt, preverbs, convertToLower,
 *     spellCheckIgnore, OpenAITone, openAiGloss,
 *     apikeyOllama, LocalOllama, ollamaModel,
 *     maxItems, maxChars,        // optional, override the limits above
 *     onProgress(done, total),   // optional
 *     shouldStop()               // optional, return true to stop
 * }
 * @returns {Promise<{done:number, failed:Array, stopped:boolean, error:string|null}>}
 *          failed = [{ rowId, original, reason }]
 */
async function translateBatchWithOllama(rows, opts) {
    const result = { done: 0, failed: [], stopped: false, error: null };
    const defaults = toBoolean(opts.LocalOllama) ? OLLAMA_BATCH_LIMITS.local : OLLAMA_BATCH_LIMITS.online;
    const maxItems = opts.maxItems || defaults.maxItems;
    const maxChars = opts.maxChars || defaults.maxChars;

    showTranslationSpinner(__("Fetching translation…"));
    try {
        const items = [];
        for (const row of rows) {
            if (!row.original || !row.original.trim()) continue;
            const text = await preProcessOriginal(row.original, opts.preverbs, "Ollama");
            items.push({ ...row, text });
        }

        const finished = new Set();
        try {
            for (const chunk of ollamaBatchChunks(items, maxItems, maxChars)) {
                if (opts.shouldStop && opts.shouldStop()) {
                    result.stopped = true;
                    break;
                }
                const answers = await ollamaBatchTranslateChunk(chunk, opts);

                // Write rows one by one: processTransl changes the page
                for (const item of chunk) {
                    finished.add(item);
                    const answer = answers.get(item);
                    try {
                        if (!answer) throw new Error("No usable translation received");
                        await ollamaBatchStoreRow(item, answer, opts);
                        result.done++;
                    } catch (err) {
                        result.failed.push({ rowId: item.rowId, original: item.original, reason: err.message });
                    }
                    if (opts.onProgress) opts.onProgress(finished.size, items.length);
                }
            }
        } catch (err) {
            // Connection, key or model problem: the next chunks would fail too
            result.error = /unauthorized/i.test(err.message)
                ? "Ollama API authorization failed. Check your API key."
                : err.message;
            for (const item of items) {
                if (!finished.has(item)) {
                    result.failed.push({ rowId: item.rowId, original: item.original, reason: result.error });
                }
            }
        }
    } finally {
        hideTranslationSpinner();
    }

    if (result.error) messageBox("error", "There has been an error: " + result.error);
    return result;
}

/** Split rows on number of rows and on text size. A long row gets its own chunk. */
function ollamaBatchChunks(items, maxItems, maxChars) {
    const chunks = [];
    let current = [];
    let size = 0;
    for (const item of items) {
        if (current.length && (current.length >= maxItems || size + item.text.length > maxChars)) {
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

/** Translate one chunk. Returns Map(item -> raw translation), without the failed items. */
async function ollamaBatchTranslateChunk(chunk, opts) {
    const answers = new Map();
    const single = chunk.length === 1;
    const text = single
        ? chunk[0].text
        : chunk.map((item, i) => `@@${i + 1}@@\n${item.text}`).join("\n") + "\n@@END@@";

    const prompt = await ollamaBatchPrompt(chunk, text, opts);
    const maxTokens = (await estimateMaxTokens(text)) + chunk.length * 10;
    const response = await ollamaBatchSendWithRetry(text, prompt, maxTokens, opts);

    const empty = response && !response.success && /no content returned/i.test(String(response.error || ""));
    if (!response || empty) {
        // Timeout or empty answer: try again with smaller chunks
        if (single && empty) return answers;
        if (single) throw new Error("No response from Ollama API. Check your connection and settings.");
        const half = Math.ceil(chunk.length / 2);
        for (const part of [chunk.slice(0, half), chunk.slice(half)]) {
            for (const [item, answer] of await ollamaBatchTranslateChunk(part, opts)) answers.set(item, answer);
        }
        return answers;
    }
    if (!response.success) {
        throw new Error(String(response.error || "").trim() || "Ollama translation failed");
    }

    const raw = String(response.translation || "").replace(/<think>[\s\S]*?<\/think>/gi, "");
    if (single) {
        if (raw.trim()) answers.set(chunk[0], raw.trim());
        return answers;
    }

    let parsed = ollamaBatchParse(raw, chunk.length);
    if (!parsed.size) parsed = ollamaBatchParseByLine(raw, chunk);
    if (parsed.size < chunk.length - 1) {
        console.debug(`[Ollama] ${parsed.size} of ${chunk.length} segments recognised.` +
            "\n--- SENT ---\n" + text + "\n--- ANSWER ---\n" + raw + "\n--- END ---");
    }
    for (let i = 0; i < chunk.length; i++) {
        const item = chunk[i];
        let answer = parsed.get(i + 1);
        let problem = "";
        if (!answer && i === chunk.length - 1) {
            // Small models often forget @@END@@; accept the last segment if it looks complete
            answer = ollamaBatchParse(raw + "\n@@END@@", chunk.length).get(i + 1);
            if (answer && !ollamaBatchLooksComplete(item.text, answer)) {
                answer = undefined;
                problem = "last segment looks cut off";
            }
        }
        if (!answer) problem = problem || "segment missing in the answer";
        else if (/\bsegment(?:en|s)?\b/i.test(answer) && !/segment/i.test(item.text)) problem = "instruction text in the answer";
        else if (!ollamaBatchSamePlaceholders(item.text, answer)) problem = "placeholders differ";
        const usable = !problem;
        const missing = usable ? await ollamaBatchMissingTerms(item, answer, opts) : [];
        if (usable) answers.set(item, answer);
        if (!usable || missing.length) {
            // Same request as line-by-line translation; that answer is leading
            console.debug("[Ollama] row", item.rowId, "again as single row:",
                usable ? "glossary not used for " + missing.join(", ") : problem);
            const retry = await ollamaBatchTranslateChunk([item], opts);
            if (retry.has(item)) answers.set(item, retry.get(item));
        }
    }
    return answers;
}

/** Fill the user's own prompt; for more than one row the marker rules are added. */
async function ollamaBatchPrompt(chunk, text, opts) {
    // One row: one pair per line, the same as translateWithOllama().
    // More rows: a list per segment, so it is clear which terms belong to which row.
    const single = chunk.length === 1;
    const lists = [];
    for (const [i, item] of chunk.entries()) {
        const pairs = (await ollamaBatchGlossary(item, opts)).map(([from, to]) => `"${from}": "${to}"`);
        if (single) lists.push(...pairs);
        else if (pairs.length) lists.push(`Segment ${i + 1}: ` + pairs.join(", "));
    }
    const glossary = lists.join("\n");

    let prompt = opts.ollamaPrompt;
    if (typeof stripPromptComments === "function") prompt = stripPromptComments(prompt);

    if (chunk.length > 1) {
        const rules = "### SEGMENTS\nThe source text contains " + chunk.length + " separate segments. " +
            "Each segment starts with a marker line such as @@1@@ and the text ends with @@END@@.\n" +
            "Translate every segment on its own. Copy every marker line unchanged, in the same order, " +
            "and put the translation of that segment below it. " +
            "Do not merge, split, skip or explain segments. End with @@END@@.\n" +
            "The glossary lists the required terms per segment. " +
            "For each segment, use every translation listed for that segment.";
        // Rules go before the source text: a model translates what comes last in the prompt
        const textAt = prompt.lastIndexOf("{{TEXT}}");
        const headingAt = textAt < 0 ? -1 : prompt.lastIndexOf("\n#", textAt);
        const at = headingAt >= 0 ? headingAt + 1 : (textAt >= 0 ? textAt : prompt.length);
        prompt = prompt.slice(0, at) + (at === prompt.length ? "\n\n" : "") + rules + "\n\n" + prompt.slice(at);
    }

    // Replacer functions, because "$&" or "$$" in a string would be interpreted.
    // {{TEXT}} goes last, so placeholders inside the text itself are left alone.
    const language = OLLAMA_BATCH_LANGUAGES[opts.destlang] ?? opts.destlang;
    return prompt
        .replaceAll("{{OpenAiGloss}}", () => glossary)
        .replaceAll("{{tone}}", () => opts.OpenAITone)
        .replaceAll("{{toLanguage}}", () => language)
        .replaceAll("{{TEXT}}", () => text);
}

/** Glossary pairs [source, target] that occur in this row. */
async function ollamaBatchGlossary(item, opts) {
    if (!item.glossary) {
        const pruned = (await pruneGlossary(opts.openAiGloss, item.text, item.record)) || "";
        item.glossary = [...pruned.matchAll(/"([^"]*)"\s*->\s*"([^"]*)"/g)].map(m => [m[1], m[2]]);
    }
    return item.glossary;
}

/**
 * Source terms whose glossary translation is not found in the answer.
 * Compares the first half of the word, so inflected forms are accepted
 * ("verzenden" - "verzonden"). With several translations one is enough.
 * A false alarm only costs one extra request for that row.
 */
async function ollamaBatchMissingTerms(item, answer, opts) {
    const text = answer.toLowerCase();
    const stem = word => word.slice(0, Math.max(3, Math.floor(word.length / 2)));
    const found = target => {
        const word = target.toLowerCase().split(/\s+/).sort((a, b) => b.length - a.length)[0] || "";
        if (text.includes(stem(word))) return true;
        // Dutch separable verbs: "toevoegen" - "voeg ... toe"
        const verb = opts.destlang === "nl" &&
            word.match(/^(?:aan|af|bij|door|in|mee|na|om|op|over|terug|toe|uit|voor|weg)(.{4,}n)$/);
        return Boolean(verb) && text.includes(stem(verb[1]));
    };
    const terms = new Map();
    for (const [from, to] of await ollamaBatchGlossary(item, opts)) {
        const key = from.trim().toLowerCase();
        if (/^(?:you|your|yours|yourself)$/.test(key)) continue;   // depends on the tone (je/u)
        terms.set(key, Boolean(terms.get(key)) || found(to));
    }
    return [...terms].filter(([, ok]) => !ok).map(([key]) => key);
}

/** Wait and try again when Ollama (online) is rate limited or overloaded. */
async function ollamaBatchSendWithRetry(text, prompt, maxTokens, opts, maxRetries = 3) {
    for (let attempt = 0; ; attempt++) {
        const response = await ollamaBatchSend(text, prompt, maxTokens, opts);
        const busy = response && !response.success &&
            /\b(429|503)\b|rate.?limit|too many requests|overloaded/i.test(String(response.error || ""));
        if (!busy || attempt >= maxRetries) return response;
        const seconds = (attempt + 1) * 2;
        console.warn(`[Ollama] ${response.error} - waiting ${seconds}s`);
        await new Promise(r => setTimeout(r, seconds * 1000));
    }
}

/** Same message as translateWithOllama(), plus num_ctx. Resolves undefined without an answer. */
function ollamaBatchSend(text, prompt, maxTokens, opts) {
    const model = (typeof opts.ollamaModel === "string" && opts.ollamaModel.trim())
        ? opts.ollamaModel.trim()
        : "gemma3:27b";
    return new Promise(resolve => {
        chrome.runtime.sendMessage({
            action: "ollama_translate",
            data: {
                text: text,
                apiKey: opts.apikeyOllama,
                systemPrompt: prompt,
                model: model,
                temperature: 0,
                max_tokens: maxTokens,
                num_ctx: OLLAMA_BATCH_NUM_CTX,
                useLocal: opts.LocalOllama,
                repeat_penalty: 1.0,
                do_not_complete: 1,
                Top_p,
                Top_k,
                keep_alive: -1
            }
        }, response => {
            if (chrome.runtime.lastError) {
                console.debug("Ollama batch:", chrome.runtime.lastError.message);
            }
            resolve(response);
        });
    });
}

/** Returns Map(number -> translation). Duplicate or unfinished segments are left out. */
function ollamaBatchParse(raw, count) {
    // Tolerant: also "Segment @@1@@:", "**@@1@@**", "@@1@" and markers halfway a line
    const markers = [...raw.matchAll(
        /(?:^[ \t]*(?:[-*#>]+[ \t]*)?(?:segment[ \t]*)?|\*\*)?@@[ \t]*(\d+|END)[ \t]*@{1,2}(?:\*\*)?:?[ \t]*/gim
    )];
    const parsed = new Map();
    const seen = new Set();
    markers.forEach((marker, i) => {
        const nr = Number(marker[1]);          // NaN for END
        if (!(nr >= 1 && nr <= count)) return;
        if (seen.has(nr)) {
            parsed.delete(nr);                 // ambiguous
            return;
        }
        seen.add(nr);
        if (i === markers.length - 1) return;  // no marker after it: possibly cut off
        const text = raw.slice(marker.index + marker[0].length, markers[i + 1].index).trim();
        if (text) parsed.set(nr, text);
    });
    return parsed;
}

/**
 * For models that translate every line in order but leave out the numbers.
 * Only used when the number of lines is exactly right and all placeholders are in
 * the expected row; otherwise nothing is accepted, so a missing line cannot shift rows.
 */
function ollamaBatchParseByLine(raw, chunk) {
    const toLines = s => s.split(/\r?\n/).filter(line => line.trim());
    if (/@@[ \t]*\d+[ \t]*@/.test(raw)) return new Map();   // numbers are there, but not reliable
    const answerLines = toLines(raw.replace(/@@[ \t]*END[ \t]*@{1,2}/gi, ""));
    const counts = chunk.map(item => toLines(item.text).length);
    if (answerLines.length !== counts.reduce((a, b) => a + b, 0)) return new Map();

    const parsed = new Map();
    let at = 0;
    for (const [i, item] of chunk.entries()) {
        const answer = answerLines.slice(at, at + counts[i]).join("\n").trim();
        at += counts[i];
        const ratio = answer.length / item.text.trim().length;
        if (!ollamaBatchSamePlaceholders(item.text, answer) ||
            (item.text.length > 20 && (ratio < 0.4 || ratio > 2.5))) return new Map();
        parsed.set(i + 1, answer);
    }
    return parsed;
}

/** Same closing punctuation as the source, and not much shorter. */
function ollamaBatchLooksComplete(source, translation) {
    const end = s => (s.trim().match(/[.!?:;>)\]…]$/) || [""])[0];
    return end(source) === end(translation) && translation.length >= source.trim().length * 0.6;
}

/** %s, %d, %1$s and <x id="var0"/> must be the same in source and translation (order may differ). */
function ollamaBatchSamePlaceholders(source, translation) {
    const find = s => (s.match(/%(?:\d+\$)?[sdfu]|<x\b[^>]*>/g) || []).sort().join(" ");
    return find(source) === find(translation);
}

/** Same post-processing as translateWithOllama(). */
async function ollamaBatchStoreRow(item, answer, opts) {
    const normalized = await normalizeExtraNewlines(item.original, answer);
    const translation = await postProcessTranslation(
        item.original,
        normalized,
        replaceVerb,
        item.text,
        "Ollama",
        opts.convertToLower,
        opts.spellCheckIgnore,
        opts.destlang
    );
    await processTransl(
        item.original,
        translation,
        opts.destlang,
        item.record,
        item.rowId,
        item.transtype,
        item.plural_line,
        opts.locale,
        opts.convertToLower,
        item.current ?? "untranslated"
    );
}

/****************************************************
 * OLLAMA BULK TRANSLATE PAGE
 * Same row scanning and local handling as translatePageClaude().
 * ollamaPrompt is the normal line-by-line Ollama prompt.
 * The batch size follows from LocalOllama, see OLLAMA_BATCH_LIMITS.
 * Returns 'OK' or 'STOPPED'.
 ****************************************************/
async function translatePageOllama(
    apikeyOllama,
    LocalOllama,
    ollamaModel,
    ollamaPrompt,
    destlang,
    preTranslationReplace,
    postTranslationReplace,
    formal,
    convertToLower,
    spellCheckIgnore,
    OpenAITone,
    openAiGloss
) {
    setPostTranslationReplace(postTranslationReplace, formal);
    setPreTranslationReplace(preTranslationReplace);

    const spellIgnoreStr = Array.isArray(spellCheckIgnore)
        ? spellCheckIgnore.join(',')
        : (typeof spellCheckIgnore === 'string' ? spellCheckIgnore : '');
    const getBubble = rowId =>
        document.querySelector('#editor-' + rowId + ' span.panel-header__bubble');

    try {
        if (!(await ollamaPageCheckSelection())) return 'STOPPED';

        const { localRows, batchRows } = await ollamaPageScan();
        if (!localRows.length && !batchRows.length) {
            messageBox("info", __("No records are processed, as you did not select them! "));
            return 'STOPPED';
        }

        // Names, URLs and pretranslated rows do not need Ollama
        for (const row of localRows) {
            for (const form of row.forms) {
                const preprocessed = await preProcessOriginal(form.original, replacePreVerb, 'Ollama');
                const finalText = await postProcessTranslation(
                    form.original, form.translation, replaceVerb,
                    preprocessed, 'Ollama', convertToLower, spellIgnoreStr, locale
                );
                await processTransl(
                    form.original, finalText, destlang, row.record,
                    row.rowId, row.transtype, form.line,
                    locale, convertToLower, getBubble(row.rowId)
                );
            }
            if (row.label) ollamaPageLocalLabel(row.rowId, row.forms.length);
        }

        if (batchRows.length) {
            const result = await translateBatchWithOllama(
                batchRows.map(row => ({ ...row, current: getBubble(row.rowId) })),
                {
                    destlang, locale, ollamaPrompt, convertToLower,
                    preverbs: replacePreVerb,
                    spellCheckIgnore: spellIgnoreStr,
                    OpenAITone, openAiGloss,
                    apikeyOllama, LocalOllama, ollamaModel
                }
            );
            if (result.error) return 'STOPPED';      // message is already shown
            if (result.failed.length) {
                console.warn('[Ollama] Rows not translated:', result.failed);
                messageBox("error", __("Translation is ready") + ". " +
                    __("Rows not translated: ") + result.failed.length);
                return 'OK';
            }
        }
        messageBox("info", __("Translation is ready"));
        return 'OK';
    } finally {
        const progressbar = document.querySelector('.indeterminate-progress-bar');
        if (progressbar) progressbar.style.display = 'none';
    }
}

/** Selector of the row checkbox inside tr.preview; a PTE has the GlotPress checkboxes. */
function ollamaPageCheckboxSelector() {
    const is_pte = document.querySelector("#bulk-actions-toolbar-top") !== null;
    return is_pte ? '.checkbox input' : '.myCheckBox input';
}

/** Nothing selected: ask to select all, as translatePage() does. False means cancelled. */
async function ollamaPageCheckSelection() {
    const boxes = document.querySelectorAll('tr.preview ' + ollamaPageCheckboxSelector());
    if ([...boxes].some(box => box.checked)) return true;

    const answer = await cuteAlert({
        type: "question",
        title: __("Translatepage"),
        message: __("There are no records selected, <br>are you sure you want to select all records?"),
        confirmText: __("Confirm"),
        cancelText: __("Cancel"),
        myWindow: window.self
    });
    if (answer !== "confirm") {
        messageBox("info", __("Translatepage cancelled"));
        return false;
    }
    await setcheckBox();
    await setToonDiff({ toonDiff: false });
    return true;
}

/** Classify every selected row: handled locally, or to be sent to Ollama. */
async function ollamaPageScan() {
    const localRows = [];
    const batchRows = [];
    const checkboxSelector = ollamaPageCheckboxSelector();
    const stripPluralLabel = text => {
        const lines = (text || '').split('\n');
        return (lines.length > 1 ? lines.slice(1).join('\n') : lines[0]).trim();
    };

    for (const record of document.querySelectorAll('tr.editor div.editor-panel__left div.panel-content')) {
        const rowId = record.closest('tr.editor')?.id?.match(/^editor-(\d+(?:-\d+)?)$/)?.[1];
        const original = record.querySelector('span.original-raw')?.innerText;
        if (!rowId || !original) continue;

        const checkbox = document.querySelector('#preview-' + rowId + ' ' + checkboxSelector);
        if (!checkbox?.checked) continue;

        const plural1 = document.querySelector('#preview-' + rowId + ' .original li:nth-of-type(1)');
        const plural2 = document.querySelector('#preview-' + rowId + ' .original li:nth-of-type(2)');

        if (plural2) {
            const forms = [];
            for (const [i, li] of [plural1, plural2].entries()) {
                const text = stripPluralLabel(li?.innerText);
                forms.push({
                    original: text,
                    translation: await findTransline(text, checkLocale()),
                    line: String(i + 1)
                });
            }
            if (forms.every(form => form.translation !== 'notFound')) {
                localRows.push({ rowId, record, transtype: 'plural', forms, label: true });
            } else {
                for (const form of forms) {
                    batchRows.push({
                        rowId, record, original: form.original,
                        transtype: 'plural', plural_line: form.line
                    });
                }
            }
            continue;
        }

        const [type, pretranslated] = await determineType(rowId, record);
        if (type === 'name' || type === 'URL' || type === 'pretranslated') {
            const isPretranslated = type === 'pretranslated';
            localRows.push({
                rowId, record, transtype: 'single', label: isPretranslated,
                forms: [{ original, translation: isPretranslated ? pretranslated : original, line: '' }]
            });
        } else {
            batchRows.push({ rowId, record, original, transtype: 'single', plural_line: '1' });
        }
    }
    return { localRows, batchRows };
}

/** "Local" label in the preview row; for plurals wait until all forms are filled. */
function ollamaPageLocalLabel(rowId, expectedForms) {
    const td = document.querySelector('#preview-' + rowId + ' td.translation');
    if (!td) return;

    const insertLabel = () => {
        if (td.querySelector('.trans_local_div')) return;
        const div = document.createElement('div');
        div.setAttribute('class', 'trans_local_div');
        div.setAttribute('id', 'trans_local_div');
        div.appendChild(document.createTextNode(__('Local')));
        const ul = td.querySelector('ul.ul-plural');
        if (ul) ul.insertAdjacentElement('afterend', div);
        else td.appendChild(div);
    };

    if (expectedForms < 2) {
        insertLabel();
        return;
    }
    const observer = new MutationObserver(() => {
        const spans = [...td.querySelectorAll('span.translation-text')];
        if (spans.length >= expectedForms &&
            spans.every(s => !['', 'empty'].includes(s.innerHTML.trim()))) {
            observer.disconnect();
            insertLabel();
        }
    });
    observer.observe(td, { childList: true, subtree: true, characterData: true });
    setTimeout(() => { observer.disconnect(); insertLabel(); }, 2000);
}