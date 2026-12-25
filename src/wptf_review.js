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
// FIX: added openAiGloss parameter, removed double comma in reviewTransAI call
async function AIreview(original, destlang, record, apikeyKimi, OpenAIPrompt, reviewPrompt, preverbs, rowId, transtype, plural_line, formal, locale, convertToLower, editor, translatedText, preview, openAiGloss, model, apikeyOpenRouter, translator, OpenRouterModel) {
    //console.debug("AIreview called for rowId:", rowId, "original:", original, "translatedText:", translatedText); 
    var originalPreProcessed = original;
    if (apikeyKimi != "") {
        var result = await reviewTransAI(original, destlang, record, apikeyKimi, OpenAIPrompt, reviewPrompt, originalPreProcessed, rowId, transtype, plural_line, formal, locale, convertToLower, editor, translatedText, preview, openAiGloss, model, apikeyOpenRouter, translator, OpenRouterModel);
    }
    else {
        errorstate = "No apikey provided!"
    }
    return errorstate;
}

async function reviewPage(apikeyOpenAI, destlang, OpenAIPrompt, reviewPrompt, openAiGloss, model, apikeyOpenRouter, translator,OpenRouterModel) {
    var countrows = 0;
    var progressbar;
    console.debug("data.OpenAISelect:", model);
    //console.debug("Reviewing page with translator:", translator);
    // --- START progress bar setup ---
   // const template = `
   // <div class="indeterminate-progress-bar">
   // <div class="indeterminate-progress-bar__progress"></div>
   // </div>`;
    const myheader = document.querySelector('header');
    progressbar = document.querySelector(".indeterminate-progress-bar");
    if (progressbar == null) {
       progressbar = createProgressBar();
       myheader.after(progressbar);
       progressbar.style.display = 'block';
    }
    if (progressbar) {
        progressbar.style.display = 'block';
        // Remove and re-add the inner progress div to restart the CSS animation
        const oldProgress = progressbar.querySelector('.indeterminate-progress-bar__progress');
        if (oldProgress) oldProgress.remove();
        const newProgress = document.createElement('div');
        newProgress.className = 'indeterminate-progress-bar__progress';
        progressbar.appendChild(newProgress);
    }
    // --- END progress bar setup ---

    var checkButton = document.querySelector(".wptfNavBarCont a.check_translation-button");
    checkButton.innerText = "Reviewing";
    if (checkButton.className == "check_translation-button") {
        checkButton.className += " started";
    } else {
        checkButton.classList.remove("started", "translated", "restarted");
        checkButton.className = "check_translation-button restarted";
    }

    const rows = document.querySelectorAll("tr.editor div.editor-panel__left div.panel-content");
    const rowArray = Array.from(rows);

    // Helper to process a single row, extracted so it can be called in parallel
    async function processRow(e) {
        let original = e.querySelector("span.original-raw").innerText;
        //console.debug("original:",original)
        // Parse row ID (same logic as checkPage)
        let rowfound = e.parentElement.parentElement.parentElement.parentElement.id;
        let row = rowfound.split("-")[1];
        let newrow = rowfound.split("-")[2];
        if (typeof newrow !== "undefined") {
            row = row.concat("-", newrow);
        } else {
            rowfound = e.querySelector(`div.translation-wrapper textarea`).id;
            row = rowfound.split("_")[1];
        }

        // Skip untranslated records
        let mypreview = document.querySelector("#preview-" + row);
        if (!mypreview || mypreview.classList.contains('no-translations')) {
            return;
        }

        // Check comments for translate flag
        let toTranslate = true;
        let precomment = e.querySelector(".source-details__comment p");
        //console.debug("precomment:", precomment);
        if (precomment !== null) {
            let comment = precomment.innerText.replace(/(\r\n|\n|\r)/gm, "");
            toTranslate = checkComments(comment.trim());
        }
        //console.debug("toTranslate:", toTranslate);
        if (!toTranslate) return;

        // Only review rows that have a translation status
        let currec = document.querySelector(
            `#editor-${row} div.editor-panel__left div.panel-header span.panel-header__bubble`
        );
        if (!currec || (currec.innerText !== "transFill" && currec.innerText !== "current" && currec.innerText !== "waiting")) {
            return;
        }

        // Check singular vs plural
        let pluralpresent = document.querySelector(
            `#preview-${row} .translation.foreign-text li:nth-of-type(1) span.translation-text`
        );
        let transtype = pluralpresent ? "plural" : "single";

        if (transtype === "single") {
            
            let textareaElem = document.querySelector(`#preview-${row} .translation.foreign-text`)
            let translatedText = textareaElem ? textareaElem.innerText : "";
            let preview = document.querySelector("#preview-" + row + " td.translation");
            
            if (translatedText !== "" && translatedText !== "No suggestions") {
                //console.debug("translatedText:", translatedText)
                let result = await AIreview(
                    original, destlang, e, apikeyOpenAI,
                    OpenAIPrompt, reviewPrompt, replacePreVerb,
                    row, transtype, "", false, locale,
                    false, true, translatedText, preview, openAiGloss, model, apikeyOpenRouter, translator, OpenRouterModel
                );
                //console.debug("result:",result)
            }
        } else {
            // Plural — review first line only
            let previewElem = document.querySelector(
                `#preview-${row} .translation.foreign-text li:nth-of-type(1) span.translation-text`
            );
            let translatedText = previewElem ? previewElem.innerText : "";
            let preview = document.querySelector("#preview-" + row + " td.translation");

            if (translatedText !== "" && translatedText !== "No suggestions") {
                let result = await AIreview(
                    original, destlang, e, apikeyOpenAI,
                    OpenAIPrompt, reviewPrompt, replacePreVerb,
                    row, "single", "", false, locale,
                    false, true, translatedText, preview, openAiGloss, model, apikeyOpenRouter, translator, OpenRouterModel
                );
            }
        }
    }

    // Process rows in batches of 20
    const batchSize = 10;
    for (let i = 0; i < rowArray.length; i += batchSize) {
        const batch = rowArray.slice(i, i + batchSize);
        await Promise.all(batch.map(e => processRow(e)));
        // Small delay between batches to avoid rate limit errors
        await delay(1000);
    }

    // Done
    checkButton = document.querySelector(".wptfNavBarCont a.check_translation-button");
    checkButton.classList.remove("started", "restarted");
    checkButton.className = "check_translation-button ready";
    checkButton.innerText = "Reviewed";

    document.querySelector(".indeterminate-progress-bar").style.display = "none";

    toastbox("info", "OpenAI review completed!", "2000", "OpenAI review");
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
            //console.debug(`Review regel ${rowId}: onverwacht antwoord:`, text);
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