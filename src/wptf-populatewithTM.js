// Translation Memory: fetch suggestions directly from translate.wordpress.org,
// without opening the editor of each row.
//
// The nonce needed for the request is already present in the (closed) editor row:
//   <details class="suggestions__translation-memory" data-nonce="...">
//   <details class="suggestions__other-languages"    data-nonce="...">

const TM_MAX_PARALLEL = 3;      // simultaneous requests, keep this low to spare the server
const TM_FETCH_TIMEOUT = 15000; // ms per request
const TM_MAX_RETRIES = 2;       // only for 429 / 5xx / network errors
const TM_CHECKBOX = ".checkbox input, .myCheckBox input"; // PTE and non PTE

// Limits the number of simultaneously running tasks
function createTMQueue(limit) {
    let active = 0;
    const waiting = [];
    const next = () => {
        if (active >= limit || waiting.length === 0) return;
        active++;
        const { task, resolve, reject } = waiting.shift();
        task().then(resolve, reject).finally(() => {
            active--;
            next();
        });
    };
    return (task) => new Promise((resolve, reject) => {
        waiting.push({ task, resolve, reject });
        next();
    });
}

// Reads the first suggestion from a container or parsed response.
// Returns null if there is neither a suggestion nor a "no suggestions" message.
function parseTMSuggestion(root, otherLanguages) {
    const selector = otherLanguages
        ? ".translation-suggestion.with-tooltip"
        : ".translation-suggestion.with-tooltip.translation"; // excludes .openai and .deepl
    const suggestion = root.querySelector(selector);
    if (suggestion) {
        const scoreText = suggestion.querySelector(".translation-suggestion__score")?.textContent.trim();
        return {
            status: "found",
            score: scoreText ? parseInt(scoreText, 10) || 0 : 0,
            text: suggestion.querySelector(".translation-suggestion__translation-raw")?.textContent.trim() ?? ""
        };
    }
    return root.querySelector(".no-suggestions") ? { status: "nosuggestions" } : null;
}

// Fetches the suggestion for one row.
// Result: {status: "found", score, text} | {status: "nosuggestions"} | {status: "error", code}
async function fetchTM(rowId, otherLanguages) {
    const container = document.querySelector(
        `#editor-${rowId} ${otherLanguages ? ".suggestions__other-languages" : ".suggestions__translation-memory"}`
    );
    if (!container) return { status: "error", code: "no_container" };

    // GlotPress already loads the first row, and marks originals > 420 characters as "no suggestions"
    if (container.classList.contains("initialized")) {
        const loaded = parseTMSuggestion(container, otherLanguages);
        if (loaded) return loaded;
    }

    // rowId is "originalId" or "originalId-translationId"
    const [originalId, translationId = "0"] = rowId.split("-");
    const endpoint = otherLanguages ? "-get-other-language-suggestions" : "-get-tm-suggestions";
    const url = new URL(`${location.pathname.replace(/\/+$/, "")}/${endpoint}`, location.origin);
    url.search = new URLSearchParams({
        original: originalId,
        translation: translationId,
        nonce: container.dataset.nonce ?? ""
    });

    for (let attempt = 0; ; attempt++) {
        let code;
        let delay = 1000 * (attempt + 1);
        try {
            const response = await fetch(url, {
                credentials: "include",
                cache: "no-store",
                signal: AbortSignal.timeout(TM_FETCH_TIMEOUT)
            });
            if (response.ok) {
                const json = await response.json();
                if (!json.success) return { status: "error", code: String(json.data ?? "unknown") };
                const doc = new DOMParser().parseFromString(json.data, "text/html");
                return parseTMSuggestion(doc, otherLanguages) ?? { status: "nosuggestions" };
            }
            code = `http_${response.status}`;
            if (response.status !== 429 && response.status < 500) return { status: "error", code };
            const retryAfter = parseInt(response.headers.get("Retry-After"), 10);
            if (retryAfter > 0) delay = Math.min(retryAfter, 30) * 1000;
        } catch (error) {
            // A SyntaxError means that we got HTML instead of JSON, e.g. a login page
            if (error.name === "SyntaxError") return { status: "error", code: "invalid_json" };
            code = error.name;
        }
        if (attempt >= TM_MAX_RETRIES) return { status: "error", code };
        await sleep(delay);
    }
}


// Main function: handle intercept and start TM processing
// The parameter order is unchanged. The _unused ones were duplicates, of which JS only used the last.
async function populateWithTM(
    apikey,
    apikeyDeepl,
    apikeyMicrosoft,
    transsel,
    destlang,
    _unusedPostTranslationReplace,
    _unusedPreTranslationReplace,
    formal,
    _unusedConvertToLower,
    DeeplFree,
    TMwait,
    postTranslationReplace,
    preTranslationReplace,
    convertToLower,
    spellCheckIgnore,
    TMtreshold,
    interCept
) {
    setPostTranslationReplace(postTranslationReplace);
    setPreTranslationReplace(preTranslationReplace);
    const myrecCount = document.querySelectorAll("tr.preview").length;
    if (myrecCount === 0) {
        console.debug("No records found to process.");
        return;
    }
    const GlotPressBulkButton = document.getElementById("bulk-actions-toolbar-bottom");
    // 19-06-2021 PSS added animated button for translation at translatePage
    const translateButton = document.querySelector(".wptfNavBarCont a.tm-trans-button");
    translateButton.innerText = __("Translate");
    // 30-10-2021 PSS fixed issue #155 let the button spin again when page is already translated
    if (translateButton.className == "tm-trans-button") {
        translateButton.className += " started";
    }
    else {
        translateButton.className = "tm-trans-button restarted";
    }
    interCept = localStorage.getItem("interXHR");

    if (interCept === "false") {
        const answer = await cuteAlert({
            type: "question",
            title: __("Auto translate"),
            message: __("Auto translate is on, do you want to continue?"),
            confirmText: "Confirm",
            cancelText: "Cancel",
            myWindow: window.self
        });

        if (answer === "cancel") {
            translateButton.className += " translated";
            translateButton.innerText = __("Translated");
            messageBox("info", __("TM is stopped!"));
            StartObserver = true;
            return;
        }
    }

    await processTM(
        myrecCount,
        destlang,
        TMwait,
        postTranslationReplace,
        preTranslationReplace,
        convertToLower,
        formal,
        spellCheckIgnore,
        TMtreshold,
        transsel,
        GlotPressBulkButton,
        100,
        interCept
    );
}


// Collects what we need to know of a row, before anything is fetched or changed
async function collectTMRow(preview) {
    const rowId = preview.getAttribute("row");
    // 18-07-2025 PSS we need to check if the row is not null
    if (!rowId) return null;
    const editor = document.querySelector(`#editor-${rowId}`);
    if (!editor) return null;

    const original = editor.querySelector("span.original-raw").innerText;
    const row = {
        rowId,
        preview,
        editor,
        original,
        rowchecked: preview.querySelector(TM_CHECKBOX),
        previewName: preview.querySelector("td.translation"),
        textareaElem: editor.querySelector("textarea.foreign-text"),
        current: editor.querySelector("div.editor-panel__left div.panel-header span.panel-header__bubble"),
        type: "tm"
    };

    // Plurals are not processed within TM, as the server only looks up the singular
    if (preview.querySelector(".original li:nth-of-type(1) .original-text")) {
        row.type = "plural";
        return row;
    }
    // Names of plugins, themes and authors, and URLs are copied, so we do not need to fetch TM
    const comment = editor.querySelector(".source-details__comment p")?.innerText;
    const toTranslate = comment == null || checkComments(comment.replace(/(\r\n|\n|\r)/gm, "").trim());
    if (!toTranslate || await isOnlyURL(original) == true) {
        row.type = "copy";
    }
    else if (!preview.querySelector("td.actions .edit")) {
        row.type = "noedit";
    }
    return row;
}

// 10-05-2022 PSS added population of status
function setTMStatus(row) {
    const status = row.editor.querySelector("div.editor-panel__right div.panel-content .meta dd");
    if (status) {
        status.innerText = "transFill";
        status.value = "transFill";
    }
}


async function processTM(myrecCount, destlang, TMwait, postTranslationReplace, preTranslationReplace, convertToLower, formal, spellCheckIgnore, TMtreshold, transsel, GlotPressBulkButton, FetchLiDelay, interCept) {
    await sleep(500); // wait a bit for populating the table

    const isFormal = toBoolean(formal);
    const otherLanguages = localStorage.getItem("switchTM") === "true";
    const translatedRows = new Set(); // previews that did get a translation
    const transtype = "single";
    const plural_line = "0";
    let foundTM = 0;
    let failed = 0;
    let lastError = "";

    // Do not copy to the clipboard while we are populating, it is restored when we are finished
    const copyClip = toBoolean(autoCopyClipBoard);
    autoCopyClipBoard = false;

    let progressbar = document.querySelector(".indeterminate-progress-bar");
    if (progressbar == null) {
        progressbar = createProgressBar();
        document.querySelector("header").after(progressbar);
    }
    else {
        // we need to remove the style of inprogress to see the animation again
        const inprogressbar = document.querySelector(".indeterminate-progress-bar__progress");
        if (inprogressbar) inprogressbar.style = "";
    }
    progressbar.style.display = "block";

    // Show why a row did not get a translation, and deselect it
    async function rejectRow(row, label) {
        if (!row.previewName) return;
        const result = await validateEntry(destlang, row.textareaElem, false, false, row.rowId, locale, row.editor, false, DefGlossary);
        row.previewName.innerText = label;
        row.previewName.value = label;
        await updateStyle(row.textareaElem, result, "", false, false, false, row.rowId, row.editor, false, false, label, [], "transFill", "old", false);
        // This needs to be done after updateStyle, as that can select the row again
        if (row.rowchecked) row.rowchecked.checked = false;
    }

    // The original is a name or URL, so we add a copy of the original
    async function copyRow(row) {
        const { rowId, preview, editor, original, textareaElem, previewName, current } = row;
        textareaElem.innerText = original;
        textareaElem.value = original;
        if (previewName) {
            previewName.innerText = original;
            previewName.value = original;
            setTMStatus(row);
            showNameLabel(preview.querySelector(".original"), rowId);
        }
        const transname = preview.querySelector(".original div.trans_name_div_true");
        if (transname) {
            transname.className = "trans_name_div";
            transname.innerText = __("URL, name of theme or plugin or author!");
        }
        const replaced = await replaceVerbInTranslation(original, original, replaceVerb, false, formal);
        const translatedText = await postProcessTranslation(original, replaced, replaceVerb, replaced, "populateWithTM", convertToLower, spellCheckIgnore, locale);
        await processTransl(original, translatedText, locale, editor, rowId, transtype, plural_line, locale, false, current);
        const result = await validateEntry(destlang, textareaElem, false, false, rowId, locale, editor, false, DefGlossary);
        await mark_preview(preview, result.toolTip, textareaElem.textContent, rowId, false, 0);
        await mark_as_translated(rowId, current, true, preview);
    }

    async function applySuggestion(row, suggestion) {
        const { rowId, preview, editor, original, textareaElem, current } = row;
        let textFound = suggestion.text;
        if (convertToLower == true) {
            textFound = convert_lower(textFound, spellCheckIgnore);
        }
        if (convertToLower != true || otherLanguages) {
            textFound = check_hyphen(textFound, spellCheckIgnore);
        }
        if (toBoolean(DebugMode)) {
            console.debug("TM suggestion for record:", rowId, "score:", suggestion.score, "raw:", suggestion.text, "textFound:", textFound);
        }
        setTMStatus(row);
        if (current) current.innerText = "transFill";

        // We need to replace non formal with formal verbs if populating formal with local records
        let newText = textFound;
        if (otherLanguages && isFormal) {
            newText = await replaceVerbInTranslation(original, textFound, replaceVerb, false, formal);
        }
        const translatedText = await postProcessTranslation(original, newText, replaceVerb, newText, "populateWithTM", convertToLower, spellCheckIgnore, locale);
        await processTransl(original, translatedText, locale, editor, rowId, transtype, plural_line, locale, false, current);

        if (otherLanguages) {
            await mark_as_translated(rowId, current, true, preview);
            const result = await validateEntry(destlang, textareaElem, false, false, rowId, locale, editor, false, DefGlossary);
            await updateStyle(textareaElem, result, "", false, false, false, rowId, editor, false, false, textFound, [], "transFill", "old", false);
        }
    }

    try {
        setPostTranslationReplace(postTranslationReplace, isFormal);

        const rows = [];
        for (const preview of document.querySelectorAll("tr.preview")) {
            const row = await collectTMRow(preview);
            if (row) rows.push(row);
        }

        // Start fetching; the rows below are processed in order while the next ones are being fetched
        const enqueue = createTMQueue(TM_MAX_PARALLEL);
        let fatal = null;
        for (const row of rows) {
            if (row.type !== "tm") continue;
            row.request = enqueue(async () => {
                if (fatal) return fatal;
                const answer = await fetchTM(row.rowId, otherLanguages);
                // Expired page or no rights: the other rows will fail as well
                if (["invalid_nonce", "forbidden", "invalid_json", "http_403"].includes(answer.code)) fatal = answer;
                return answer;
            });
        }

        for (const row of rows) {
            // One failing row must not stop the others
            try {
                if (row.type === "copy") {
                    await copyRow(row);
                    translatedRows.add(row.preview);
                    foundTM++;
                }
                else if (row.type !== "tm") {
                    if (row.rowchecked) row.rowchecked.checked = false;
                }
                else {
                    const suggestion = await row.request;
                    if (suggestion.status === "error") {
                        failed++;
                        lastError = suggestion.code;
                        await rejectRow(row, __("TM error: ") + suggestion.code);
                    }
                    else if (suggestion.status === "nosuggestions" || suggestion.text === "") {
                        await rejectRow(row, "No suggestions");
                    }
                    else if (!otherLanguages && suggestion.score < Number(TMtreshold)) {
                        await rejectRow(row, __("Below threshold: ") + suggestion.score);
                    }
                    else {
                        await applySuggestion(row, suggestion);
                        translatedRows.add(row.preview);
                        foundTM++;
                    }
                }
            } catch (error) {
                failed++;
                lastError = error.message;
                if (row.rowchecked) row.rowchecked.checked = false;
                console.error("TM failed for record:", row.rowId, error);
            }
        }
    } finally {
        // Only the rows that did get a translation are selected
        for (const preview of document.querySelectorAll("tr.preview")) {
            const checkbox = preview.querySelector(TM_CHECKBOX);
            if (checkbox) checkbox.checked = translatedRows.has(preview);
        }
        // Translation completed
        const translateButton = document.querySelector(".wptfNavBarCont a.tm-trans-button");
        translateButton.classList.remove("started", "restarted");
        translateButton.classList.add("translated");
        translateButton.innerText = __("Translated");
        progressbar.style.display = "none";
        const bulkButton = GlotPressBulkButton?.querySelector(".button");
        if (bulkButton) bulkButton.disabled = true;
        // We need to enable autoCopyClipBoard if it was active
        autoCopyClipBoard = copyClip;
    }

    toastbox("info", __("We have found: ") + foundTM, "3000", " TM records");
    if (failed > 0) {
        messageBox("info", __("TM failed for records: ") + failed + " (" + lastError + ")");
    }
}