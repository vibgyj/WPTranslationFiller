// strips quotes from the output if the source was not quoted. This is to avoid translators adding quotes unnecessarily.
// helper functie zodat innerHTML niet wordt gebruikt en de quotes behouden blijven
function setPriorityValue(cell, value) {
    if (!cell) return;
    let span = cell.querySelector(".priority-value");
    if (!span) {
        span = document.createElement("span");
        span.className = "priority-value";
        span.style.color = "white";          // wit, zoals de oude <span style="color:white">
        cell.insertBefore(span, cell.firstChild);
    }
    span.textContent = value;
}
// here we define all regexes
    //new RegExp(/%(\d{1,2})?\$?[sdl]{1}|&#\d{1,4};|&#x\d{1,4};|&\w{2,6};|%\w*%| # /gi);
    // const placeHolderRegex = new RegExp(/%(\d{1,2})?\$?[sdl]{1}|&#\d{1,4};|&#x\d{1,4};|&\w{2,6};|%\w*%/gi);
    //const placeHolderRegex = /%(\d+\$?)?[a-z]|&#\d{1,4};|&#x[\da-fA-F]{1,4};|&\w{2,6};|%\w+%/gi; <- this one does work 
    const placeHolderRegex = /%%|%(\d+\$)?[-+0#]*\d*(\.\d+)?[a-z]|&#\d{1,4};|&#x[\da-f]{1,4};|&\w{2,6};|%\w+%/gi;
    const placeholderRegex = /<x\s+id\s*=\s*"(special_var\d+)"\s*(?:\/>|><\/x>)/gi;
    // 07-10 const linkRegex = /((https?|ftp|file):\/\/[^\s]+|\bwww\.[^\s]+)/gi;
    const linkRegex = /\b(?:(?:https?|ftp|file):\/\/|www\.)[^\s"'<>]+[^\s"'<>.,;:!?)\]]/gi;
    const codeRegex = /<code[^>]*>[\s\S]*?<\/code>/gi;
    // the below regex did not work for links
    //const linkRegex = /(\b(https?|ftp|file):\/\/[-A-Z0-9+&@#\/%?=~_|!:,.;]*[-A-Z0-9+&@#\/%=~_|]<a[^>]*>|<span[^>]*>)/ig;
    // the below regex is to prevent DeepL to crash or make no sence of the translation
    const markupRegex = /<span[^>]*>|<a[^>]*>|&#[0-9]+;|&[a-zA-Z0-9]+;|&|<ul[^>]*>|<li[^>]*>/g;
    const specialChar = /<[^>]*>|&#[0-9]+;|&[a-z]+;|\r\n|\r|\n|\t|#|[\u2018\u2019\u201C\u201D\u2026]/g;
    const GoogleRegex = /%(\d{1,2})?\$?[sdl]/gi;

// old regexes for special characters, kept for reference

//const specialChar = new RegExp(/ # | #|\#|\t|\r\n|\r|\n|&#->/ig);
//const specialChar = /<[^>]+>|&#[0-9]+;|&[a-z]+;|\r\n|\r|\n|\t|\#|#/gi;
//const specialChar = /<[^>]*>|&#[0-9]+;|&[a-z]+;|[\r\n\t#]/gi;
//const specialChar = /<[^>]*>|&#[0-9]+;|&[a-z]+;|\r\n|\r|\n|\t|[#?]/g;
// 18-07 const specialChar = /<[^>]*>|&#[0-9]+;|&[a-z]+;|\r\n|\r|\n|\t|#/g;
//const specialChar = /<[^>]*>|&#[0-9]+;|&[a-z]+;|\r\n|\r|\n|\t|#|[\u2013\u2014\u2018\u2019\u201C\u201D\u2026]/g;
// removed replacing '-' special char because it is causing problems in translation result from Deepl
//const specialChar = /<[^>]*>|&#[0-9]+;|&[a-z]+;|\r\n|\r|\n|\t|#|[\u2018\u2019\u201C\u201D\u2026]/g;
//const GoogleRegex = /%(\d{1,2})?\$?[sdl]/gi;


// true als het woord na de eerste positie nog een hoofdletter bevat (bijv. WPConsent, iPhone, PayPal)
function hasInnerCapital(word) {
    return /\p{Lu}/u.test(word.slice(1));
}

async function stripWrappingQuotes(output, source) {
   // console.debug("stripWrappingQuotes called with output:", output, "source:", source);
  const t = output.trim();
  if (t.length < 2) return t;

  const first = t[0], last = t[t.length - 1];
  const isWrapped =
    (first === '"' && last === '"') || (first === "'" && last === "'");
  if (!isWrapped) return t;

  // If the source is wrapped in the SAME quote char, the quotes are
  // legitimate content — keep them.
  const s = source.trim();
  const sourceWrapped =
    s.length >= 2 && s[0] === first && s[s.length - 1] === first;

  if (sourceWrapped) return t;
    //console.debug("Stripping wrapping quotes from output:", t.slice(1, -1));
    return t.slice(1, -1);
}
function buildWordRegex(searchWord) {
    const safeWord = escapeRegex(searchWord);

    // \b alleen gebruiken als de term aan die kant met een woordteken begint/eindigt.
    // Anders matcht een term als "[ya16]" nooit (geen woordgrens tussen spatie en "[").
    const startsWithWordChar = /^\w/.test(searchWord);
    const endsWithWordChar   = /\w$/.test(searchWord);

    const leadingBoundary = startsWithWordChar ? '\\b' : '';

    // Dutch vormt samenstellingen ("site" -> "sitebezoekers"), dus woorden van
    // 3+ tekens mogen als prefix van een samenstelling matchen (alleen leidende \b).
    // Korte woorden zoals "u" houden beide boundaries zodat ze niet binnen
    // "uw" of "uit" matchen.
    const trailingBoundary = (endsWithWordChar && searchWord.length < 3) ? '\\b' : '';

    return new RegExp(
        `${leadingBoundary}(?<!\\[[^\\]]*|\\{[^}]*)${safeWord}${trailingBoundary}(?![^\\[]*\\]|[^{]*\\})`,
        'gi'
    );
}
// Geeft de replace-tekst voor de gevraagde locale.
// Werkt met zowel het oude platte-string formaat als het nieuwe object-per-locale.
function getReplaceForLocale(stored, localeUpper) {
    if (stored == null) return "";
    if (typeof stored === "string") return stored;        // oud formaat: gold globaal
    if (typeof stored === "object") return stored[localeUpper] || "";
    return "";
}
async function removeLegacyGlossaryStorage() {
    // Verwijdert alleen de oude glossary-DATA: glossary, glossary1,
    // glossaryA..Z en glossary1A..Z.
    // Laat bewust staan: DefGlossary, OpenAiGloss (instellingen) en
    // glossaryFile / glossaryFileSecond (bestandsnamen, nog in gebruik).
    const legacyPattern = /^glossary(1)?[A-Z]?$/;

    const all = await chrome.storage.local.get(null);
    const toRemove = Object.keys(all).filter(k => legacyPattern.test(k));

    if (toRemove.length === 0) {
        return;   // niets legacy aanwezig, storage ongemoeid laten
    }

    console.log("Legacy glossary-data verwijderd:", toRemove.length, toRemove);
    await chrome.storage.local.remove(toRemove);
}
function isSingleWord(str) {
  return str.trim().split(/\s+/).length === 1;
}
// This is to make sure for Dutch we don't capitalize months and days in the translation.
const CALENDAR_TERMS = new Set([
  'january','february','march','april','may','june','july',
  'august','september','october','november','december',
  'monday','tuesday','wednesday','thursday','friday','saturday','sunday',
]);

/**
 * Lowercase a standalone month/day translation for Dutch.
 * Assumes the caller has already scoped to nl / nl-be.
 * Matches on the SOURCE word so only the 19 known terms are touched.
 */
function fixCalendarCase(source, translation) {
  if (!CALENDAR_TERMS.has(source.trim().toLowerCase())) {
    return translation; // not a calendar term — leave untouched
  }
  return translation.toLowerCase();
}
// Guillemets used as quotation marks in Russian/Ukrainian output.
//   «  U+00AB  LEFT-POINTING DOUBLE ANGLE QUOTATION MARK
//   »  U+00BB  RIGHT-POINTING DOUBLE ANGLE QUOTATION MARK
// Matched by CODE POINT, never by a pasted glyph, so encoding can't fool us.
const OPEN_GUILLEMET  = /\u00AB ?/g; // « plus an optional following space
const CLOSE_GUILLEMET = / ?\u00BB/g; // » plus an optional preceding space

/**
 * Remove guillemets from a translated string, keeping the wrapped text.
 * No-op unless `active` is true, so it's safe to call unconditionally.
 * @param {string}  text    translated string to clean
 * @param {boolean} active  toggle; when false the input is returned unchanged
 * @returns {string}
 */
// Placeholder forms: %s %d %1$s %2$d %f ... (tune the trailing set if needed)
const PLACEHOLDER_RE = /%\d*\$?[a-zA-Z]/;

function sourceHasQuotes(sourceText) {
    if (typeof sourceText !== 'string') return false;
    const straightPair = (sourceText.match(/"/g) || []).length >= 2;
    const curlyPair = /\u201C/.test(sourceText) && /\u201D/.test(sourceText);
    return straightPair || curlyPair;
}

function stripGuillemets(text, active, sourceText) {
    if (!active || typeof text !== 'string') return text;
    // Source already quoted -> leave everything (translator wants those quotes).
    if (sourceHasQuotes(sourceText)) return text;
    // Otherwise remove guillemets pair by pair, but KEEP any pair that wraps a
    // placeholder -> the runtime value it stands for should stay quoted.
    return text.replace(/\u00AB ?(.*?) ?\u00BB/g, (match, inner) =>
        PLACEHOLDER_RE.test(inner) ? match : inner
  );
}

/****************************************************
 * SHARED PARAM BUILDER  (used by getTransOpenAI AND translatePageOpenAI)
 *
 * Builds the request `data` object for one OpenAI / Cerebras API call.
 * This is the ONLY place that knows about model-family params, so both
 * the OpenAI and Cerebras 400-guards live here.
 *
 *   Step 1  build dataNew (GPT-5 family vs legacy chat params)
 *   Step 2  strip OpenAI-only params for Cerebras
 *   Step 3  apply Cerebras per-model reasoning control
 *
 * Cerebras reasoning notes:
 *   gpt-oss-120b : only low|medium|high  ("none" => HTTP 400) -> low
 *   zai-glm-4.7  : reasoning on by default, "none" disables   -> none
 *   gemma-4-31b  : NOT a reasoning model — send no reasoning params
 *
 * Reads global Top_p for legacy models (typeof-guarded for safety).
 ****************************************************/

function buildRequestParams(mymodel, translator, messages, max_Tokens, auth, opts = {}) {
    const { OpenAItemp = 0 } = opts;

    // OpenAI direct — GPT-5 family
    const GPT5_REASONING_EFFORT = {
        "gpt-5.4": "none",
        "gpt-5.5": "none",
        "gpt-5.6": "none",
        "gpt-5.6-luna": "none",
        "gpt-5.6-sol": "none",
        "gpt-5.6-terra": "none",
    };

    // OpenRouter reasoning models
    const OPENROUTER_REASONING = {
        "openai/gpt-5.5": "none",
        "openai/gpt-5.6-luna": "none",
        "openai/gpt-5.6-terra": "none",
        "openai/gpt-oss-120b": "low",
        "anthropic/claude-sonnet-5.5": "low",
        "anthropic/claude-opus-5.5": "low",
    };

    
    // ── Meta Muse Ember ──
    if (translator === 'meta') {
        return {
            model: mymodel,
            messages,
            max_tokens: max_Tokens + 1024,
            reasoning_effort: 'low',
            ...auth,
        };
    }

    // ── OpenRouter: reasoning models get their own body ──
    if (translator === 'openrouter') {
        const effort = OPENROUTER_REASONING[mymodel];
        if (effort) {
            const dataNew = {
                model: mymodel,
                messages,
                max_tokens: max_Tokens,
                reasoning: { effort, exclude: true },
                ...auth,
            };
            if (effort !== 'none') dataNew.max_tokens += 1024;
            return dataNew;
        }
    }

    // ── OpenAI direct / Cerebras / other OpenRouter models ──
    const isNewStyle =
        mymodel in GPT5_REASONING_EFFORT ||
        (translator === 'openai' && /^(gpt-5|gpt-6|o\d)/.test(mymodel));

    let dataNew;
    if (isNewStyle) {
        dataNew = {
            model: mymodel,
            messages,
            max_completion_tokens: max_Tokens,
            verbosity: 'low',
            prompt_cache_key: 'WPTF translation',
            ...auth,
        };
        const effort = GPT5_REASONING_EFFORT[mymodel];
        if (effort) dataNew.reasoning_effort = effort;
    } else {
        dataNew = {
            model: mymodel,
            messages,
            max_tokens: max_Tokens,
            n: 1,
            temperature: OpenAItemp,
            top_p: (typeof Top_p !== "undefined") ? Number(Top_p) : 1,
            frequency_penalty: 0,
            presence_penalty: 0,
            ...auth,
        };
    }

    // ── Cerebras-only adjustments ──
    if (translator === 'cerebras') {
        for (const key of ['verbosity', 'prompt_cache_key']) {
            delete dataNew[key];
        }
        const CEREBRAS_REASONING = {
            "gpt-oss-120b": "low",
            "zai-glm-4.7": "none",
        };
        const effort = CEREBRAS_REASONING[mymodel];
        if (effort) {
            dataNew.reasoning_effort = effort;
        } else {
            delete dataNew.reasoning_effort;
            delete dataNew.reasoning_format;
        }
        if (dataNew.reasoning_effort && dataNew.reasoning_effort !== 'none') {
            dataNew.max_tokens = (dataNew.max_tokens ?? max_Tokens) + 1024;
        }
    }

    return dataNew;
}



/****************************************************
 * PROMPT COMMENTS
 * Lines that START with [[COMMENT]] are notes for you (e.g. which
 * model/API the prompt is for). They are stripped before the prompt
 * is sent to the model, so they never influence the translation.
 * The marker only counts at the start of a line, so [[COMMENT]]
 * appearing mid-text is left untouched.
 ****************************************************/
if (typeof stripPromptComments === "undefined") {
    function stripPromptComments(prompt) {
        if (!prompt) return prompt;
        return prompt.replace(/^[ \t]*\[\[COMMENT\]\].*(?:\r?\n|$)/gm, "");
    }
}

function adjustLayoutScreen() {
    // Retrieve value from chrome local storage
    chrome.storage.local.get(['WPTFscreenWidth'], function (result) {
        // Access the stored value
        var myScreenWidth;
        myScreenWidth = result.WPTFscreenWidth;
        var screenWidth = window.innerWidth;
        //console.debug("screenWidth:", screenWidth)
        var gpContentElement = document.querySelector('.gp-content');
        //console.debug("found setting:",myScreenWidth)
        // Perform actions based on the stored value
        if (myScreenWidth === null) {
            // set the deafault value
            if (screenWidth == 1455) {
                myScreenWidth = '90%';
                // Apply the new max-width style with !important
                gpContentElement.style.setProperty('max-width', myScreenWidth, 'important');
                chrome.storage.local.set({
                    WPTFscreenWidth: '90'
                });
            }
            else {
                myScreenWidth = '90%';
                // Apply the new max-width style with !important
                gpContentElement.style.setProperty('max-width', myScreenWidth, 'important');
                chrome.storage.local.set({
                    WPTFscreenWidth: '90'
                });
            }

        } else if (typeof myScreenWidth == 'undefined') {
            if (screenWidth == 1455) {
                myScreenWidth = '90%';
                // Apply the new max-width style with !important
                gpContentElement.style.setProperty('max-width', myScreenWidth, 'important');
                chrome.storage.local.set({
                    WPTFscreenWidth: '90'
                });
            }
            else {
                myScreenWidth = '90%';
                // Apply the new max-width style with !important
                gpContentElement.style.setProperty('max-width', myScreenWidth, 'important');
                chrome.storage.local.set({
                    WPTFscreenWidth: '90'
                });
            }

        }
        else {
            // Generate the new max-width style based on the stored value
            // Apply the new max-width style with !important
            myScreenWidth = myScreenWidth + "%"
            if (gpContentElement != null) {
                gpContentElement.style.setProperty('max-width', myScreenWidth, 'important');
            }
        }
    });
}

function createProgressBar() {
    const outer = document.createElement('div');
    outer.className = 'indeterminate-progress-bar';

    const progress = document.createElement('div');
    progress.className = 'indeterminate-progress-bar__progress';
    outer.appendChild(progress);

    //console.debug("Created progress bar:", outer);
    return outer;   // ← this line
}
function checkLocale() {
    // 30-11-2022 PSS If the stats button is used within a project then the locale is not determined properly #261
    const localeString = window.location.href;
    let local = localeString.split("/");
    //console.debug("length locale:",local.length,local)
    if (local.length == 8) {
        locale = local[4];
    }
    else if (local.length == 9) {
        // if we are not within the tanslation table, the locale is at a different position
        if (local.includes("locale")) {
            locale = local[4];
            //console.debug("we found 4")
        }
        else {
            locale = local[6];
        }
    }
    else if (local.length == 10) {
        if (local.includes("import-translations")) {
            locale = local[6];
        }
        else {
            locale = local[7];
        }
    }
    else if (local.length == 11) {
        if (local.includes("import-translations")) {
            locale = local[7];
        }
        else {
            locale = local[8];
        }
    }
    else {
       // console.debug("Locale string:", localeString)
        locale = "en-gb";
    }
    return locale;
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
// --- Hoofdfunctie ---
function fixUILabelSmart(text, maxWords = 6) {
    if (!text || typeof text !== "string") return text;
    const debug = toBoolean(DebugMode);
    if (debug) console.debug("fixUILabelSmart start:", text, "maxWords:", maxWords);

    // Scheidbare werkwoorden: infinitief = partikel + basis (in + schakelen)
    const separableVerbs = {
        schakel: { base: "schakelen", parts: ["in", "uit"] },
        zet: { base: "zetten", parts: ["aan", "uit"] },
        voer: { base: "voeren", parts: ["uit", "in"] },
        voeg: { base: "voegen", parts: ["toe"] }
    };

    const infinitives = {
        activeer: "activeren", kies: "kiezen", volg: "volgen", maak: "maken",
        selecteer: "selecteren", bekijk: "bekijken", verhoog: "verhogen",
        verwijder: "verwijderen", wijzig: "wijzigen", ondersteun: "ondersteunen"
    };

    const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
    const clean = w => (w || "").toLowerCase().replace(/[^\p{L}]/gu, "");

    // --- Zinnen splitsen ---
    const sentences = [];
    const re = /([^.!?]+)([.!?]+)?(\s*)/g;
    let m;
    while ((m = re.exec(text)) !== null) {
        sentences.push({ content: m[1], punct: m[2] || "", space: m[3] || "" });
    }
    if (!sentences.length) return text;

    const words = sentences[0].content.trim().split(/\s+/).filter(Boolean);
    if (!words.length) return text;
    if (words.length > maxWords) {
        if (debug) console.debug("fixUILabelSmart skipped (too long):", words.length, "words");
        return text;
    }

    const verb = clean(words[0]);
    const rest = words.slice(1);
    let result;

    const sep = separableVerbs[verb];
    if (sep) {
        // Voorkeur: partikel aan het eind van de zin, anders het eerste voorkomen
        const last = rest.length - 1;
        const idx = sep.parts.includes(clean(rest[last]))
            ? last
            : rest.findIndex(w => sep.parts.includes(clean(w)));
        if (idx === -1) return text;

        const part = clean(rest[idx]);
        result = [...rest.slice(0, idx), part + sep.base, ...rest.slice(idx + 1)].join(" ");
    } else if (infinitives[verb]) {
        const inf = infinitives[verb];
        const remainder = rest.join(" ");
        // "Selecteer [object] als|wanneer|om …" → infinitief direct achter het object
        const special = verb === "selecteer" && remainder.match(/^(.+?)\s+(als|wanneer|om)\b(.*)$/i);
        result = special
            ? `${special[1]} ${inf} ${special[2]}${special[3]}`
            : `${remainder} ${inf}`;
    } else {
        return text;
    }

    sentences[0].content = cap(result.replace(/\s+/g, " ").trim());

    // Overige zinnen capitalizen (content begint nooit met whitespace)
    for (let i = 1; i < sentences.length; i++) {
        sentences[i].content = cap(sentences[i].content);
    }

    const finalResult = sentences.map(s => s.content + s.punct + s.space).join("");
    if (debug) console.debug("fixUILabelSmart final result:", finalResult);
    return finalResult;
}
function capitalizeFirstLetter(str) {
    if (!str) return "";
    return str.charAt(0).toUpperCase() + str.slice(1);
}

// Start de listener voor Ctrl + Shift + S
function startToggleListener() {
    document.addEventListener('keydown', function(event) {
        if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 's') {
            Rearrange_Sentences = !Rearrange_Sentences;
           // console.log("Rearrange_Sentences is now:", Rearrange_Sentences);
            toastbox("info", `Rearrange sentences is now: ${Rearrange_Sentences}`, "3500");

            updatePanelCheckmarks();
            event.preventDefault();
        }
    });
}
function updatePanelCheckmarks() {
    document.querySelectorAll('.panel-header').forEach(header => {

        let checkmark = header.querySelector('.checkmark');

        // Maak checkmark altijd aanwezig
        if (!checkmark) {
            checkmark = document.createElement('span');
            checkmark.className = 'checkmark';
            checkmark.textContent = '✓';
            header.appendChild(checkmark);
        }

        const isActive = Boolean(Rearrange_Sentences);

        // Toggle class
        checkmark.classList.toggle('active', isActive);
        checkmark.classList.toggle('inactive', !isActive);

        // Tooltip tekst aanpassen
        checkmark.setAttribute(
            'data-check-tooltip',
            isActive
                ? 'Rearrange sentences is ACTIVE\nClick to disable'
                : 'Rearrange sentences is INACTIVE\nClick to enable'
        );
    });
}
function addCheckmarkClickListener() {
    document.addEventListener('click', function(event) {
    const checkmark = event.target.closest('.panel-header .checkmark');
    if (!checkmark) return;

    Rearrange_Sentences = !Rearrange_Sentences;

   // console.log("Rearrange_Sentences toggled:", Rearrange_Sentences);

    updatePanelCheckmarks();
   });
}

function getRowIdFromTarget(target) {
    const editorElement = target.closest('[id^="editor-"]');
    if (!editorElement) return null;

    return editorElement.id.replace('editor-', '');
}

async function isLibreTranslateRunning({
    host = "http://127.0.0.1",
    port = 5000,
    timeoutMs = 1500
} = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const response = await fetch(`${host}:${port}/languages`, {
            method: "GET",
            signal: controller.signal
        });

        clearTimeout(timeout);

        // LibreTranslate returns JSON array of languages
        if (!response.ok) return false;

        const data = await response.json();
        return Array.isArray(data) && data.length > 0;

    } catch (err) {
        // fetch failed / timeout / connection refused
        return false;
    }
}



async function checkModelAndContinue(modelName) {
    try {
        const isLoaded = await new Promise((resolve, reject) => {
            chrome.runtime.sendMessage(
                { action: "CheckModelLMs", model: modelName },
                (response) => {
                    if (chrome.runtime.lastError) {
                        reject(chrome.runtime.lastError);
                        return;
                    }
                    resolve(response); // true of false
                }
            );
        });

        if (!isLoaded) {
             messageBox("error", __(`The model: "${modelName}" is not loaded.<br>Please load the model first`));
            //alert(`Het model "${modelName}" is niet geladen!`);
            return false; // 🔹 signaleren aan de aanroepende functie
        }

        // Model is geladen, de functie kan verder
        //console.debug(`Het model "${modelName}" is geladen. Verder gaan...`);
       return true

        return true; // 🔹 resultaat teruggeven
    } catch (err) {
       // console.debug("Fout bij check:", err.message);
         messageBox("error", __(`The model: "${modelName}" is not loaded.<br>Or server is not running<br>Please load the model first`));
       // alert("Er is een fout opgetreden bij het controleren van het model.");
        return false; // fout signaleren
    }
}

function generateTranslateID() {
    const now = new Date();
    const timestamp = now.toISOString().replace(/[-:.TZ]/g, ""); // 20260128T084512 -> 20260128084512
    const random = Math.floor(Math.random() * 1000); // kleine random voor zekerheid
    return `translate-${timestamp}-${random}`;
}

async function initPublicVars() {
   var result = await chrome.storage.local.get('showHistory') 
   showHistory = result.showHistory; // Assign the value to the global variable
   result = await  chrome.storage.local.get('transsel')
   translator = result.transsel; // Assign the value to the global variable
   result = await chrome.storage.local.get('noPeriod')
   no_period = result.noPeriod; // Assign the value to the global variable
   result = await chrome.storage.local.get('DefGlossary')
   DefGlossary = result.DefGlossary; // Assign the value to the global variable will be 'true' or 'false' as string
   result = await chrome.storage.local.get('AI_Top_p');
   Top_p = result.AI_Top_p;
   result = await chrome.storage.local.get('AI_Top_k');
   Top_k = result.AI_Top_k;
   result = await chrome.storage.local.get('autoCopyClip')
   autoCopyClipBoard = result.autoCopyClip; // Assign the value to the global variable
   result = await chrome.storage.local.get('DisableAutoClose')
   DisableAutoClose = await result.DisableAutoClose
   result = await chrome.storage.local.get('strictValidate')
   strictValidation = result.strictValidate; // Assign the value to the global variable
    result = await chrome.storage.local.get('DebugMode')
    DebugMode = result.DebugMode; // Assign the value to the global variable
    result = await chrome.storage.local.get('noChevrons')
    noChevrons = result.noChevrons; // Assign the value to the global variable

}

//async function loadTopP() {
//    const result = await chrome.storage.local.get('AI_Top_p');
//    Top_p = result.AI_Top_p;
//}
//async function loadTopK() {
//    const result = await chrome.storage.local.get('AI_Top_k');
//    Top_k = result.AI_Top_k;
//}

/**
 * Vervangt alle blokken van 2 of meer spaties in de tekst door unieke placeholders.
 * @param {string} original - de originele tekst waarin spatieblokken vervangen moeten worden
 * @returns {object} - { original: tekst met placeholders, spaceMap: mapping van placeholders naar spatieblokken }
 */
function replaceMultiSpaces(original) {
    const spaceMap = {};
    let index = 0;

    original = original.replace(/ {2,}/g, match => {
        const key = `[[placeholder2_${index}]]`; // unieke key
        spaceMap[key] = match;
        index++;
        return key;
    });

    return { original, spaceMap };
}

function restorePlaceholders(translatedText, placeholderMap) {
    if (!placeholderMap || Object.keys(placeholderMap).length === 0) {
        return translatedText;
    }

    // Sorteer DESC (belangrijk!)
    const tokens = Object.keys(placeholderMap).sort((a, b) => {
        const ai = Number(a.match(/\d+/)[0]);
        const bi = Number(b.match(/\d+/)[0]);
        return bi - ai;
    });

    for (const token of tokens) {
        const originalValue = placeholderMap[token];

        // Match uitsluitend [[mVar_N]] met optionele whitespace
        // ✔ [[mVar_5]]
        // ✔ [[ mVar_5 ]]
        // ✘ mVar_5
        // ✘ %7$s
        const safeRegex = new RegExp(
            "\\[\\[\\s*" +
            token.replace("[[", "").replace("]]", "") +
            "\\s*\\]\\]",
            "g"
        );

        translatedText = translatedText.replace(safeRegex, originalValue);
    }

    return translatedText;
}

function restoreMultiSpaces(text, spaceMap) {
    for (const key in spaceMap) {
        text = text.replaceAll(key, spaceMap[key]);
    }
    return text;
}





/**
 * Applies a flat glossary mapping to a string.
 * Matches exact words (case-insensitive) and replaces them.
 *
 * @param {string} text - de input string
 * @param {Object} glossary - format: { "Website": "site", "appearance": "weergave", ... }
 * @returns {string} - string met glossary toegepast
 */
function applyGlossaryMap(text, glossaryText) {
  if (typeof text !== "string") text = "";
    if (!glossaryText || typeof glossaryText !== "string") return text;

    // Parse glossary lines
    const glossary = {};
    const lines = glossaryText.split(/\r?\n/);
    for (const line of lines) {
        // Match "key": "value"
        const match = line.match(/"([^"]+)"\s*:\s*"([^"]+)"/);
        if (match) {
            const key = match[1];
            const value = match[2];
            glossary[key] = value;
        }
    }

    // Nu kan je dezelfde replace logic gebruiken
    let result = text;

    const keys = Object.keys(glossary).sort((a, b) => b.length - a.length);

    for (const key of keys) {
        const value = glossary[key];
        if (!value) continue;

        // Exact word match, case-insensitive
        const regex = new RegExp(`\\b${escapeRegexKey(key)}\\b`, "gi");
        result = result.replace(regex, value);
    }

    return result;
}

/**
 * Escapes regex special characters in glossary keys
 */
function escapeRegexKey(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}


/**
 * Escapes regex metacharacters in glossary keys
 */
function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function escapeRegExpForPronouns(word) {
  return word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}


function replaceAt(text, searchValue, replacementValue) {
    if (!text || !searchValue) return text;

    const index = text.indexOf(searchValue);
    if (index === -1) return text;

    return (
        text.slice(0, index) +
        replacementValue +
        text.slice(index + searchValue.length)
    );
}
function removeTrailingNewline(text) {
    return text.replace(/\n+$/, "");
}
function convertGlossaryListToWordsFormat(glossaryString) {
  let id = 1;
  const lines = glossaryString.split(',').map(line => line.trim());

  const words = lines
    .map(line => {
      const match = line.match(/"(.+?)"\s*->\s*"(.+?)"/);
      if (!match) return null;
      const [, source, target] = match;

      // Handmatig JSON string maken met exacte volgorde
      return `{
  "word_id": "${id++}",
  "word_specification": "${source}",
  "meanings": ["${target}"]
}`;
    })
    .filter(Boolean);

  // Plaats alle woorden in "words" array
  return `{ "words": [\n${words.join(',\n')}\n] }`;
}

function normalizeExtraNewlines(originalText, translatedText) {
    // 1️⃣ Bepaal maximale opeenvolgende newlines in de originele tekst
    const matches = originalText.match(/\n+/g) || [];
    const maxNewlines = Math.max(0, ...matches.map(m => m.length)); // 0 is toegestaan

    // 2️⃣ Collapse teveel newlines in de vertaling
    const limitRegex = new RegExp(`\\n{${maxNewlines + 1},}`, "g");
    translatedText = translatedText.replace(limitRegex, "\n".repeat(maxNewlines));

    // 3️⃣ Verwijder eventuele trailing punt + alle trailing newlines
    translatedText = translatedText.replace(/[.]\n*$/s, "");
    translatedText = translatedText.replace(/\n+$/s, ""); // verwijder alles achteraan

    return translatedText;
}


// check centences for all caps words
function enforceAllCaps(source, translated) {
    const sourceWords = source.split(/\s+/);

    // Vind alle echte ALL CAPS woorden in het origineel
    const allCapsWords = Array.from(new Set(
        sourceWords.filter(w => /^[A-Z0-9]+(?:[-_][A-Z0-9]+)*$/.test(w))
    ));

    // 1. Masker URLs en placeholders (alles tussen < en >)
    const masks = [];
    let masked = translated.replace(/<[^>]+>|(?:https?:\/\/|www\.)[^\s]+/gi, match => {
        masks.push(match);
        return `__MASK_${masks.length - 1}__`;
    });

    // 2. Enforce ALL CAPS buiten masks
    allCapsWords.forEach(word => {
        const escapedWord = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`\\b${escapedWord}\\b`, 'gi');
        masked = masked.replace(re, m => m.toUpperCase());
    });

    // 3. Restore masks
    let result = masked.replace(/__MASK_(\d+)__/g, (_, i) => masks[i]);

    return result;
}
function convertGlossaryForOllama(input) {
    if (!input) return '';

    return input
        .split(',')                          // split by comma
        .map(pair => pair.trim())             // remove leading/trailing spaces
        .filter(pair => pair.length > 0)      // remove empty entries
        .map(pair => pair.replace(/['"]/g, '')) // remove all quotes
        .sort((a, b) => a.localeCompare(b))   // sort alphabetically A-Z
        .join('\n');                          // join into lines
}
/**
 * Convert a string glossary in 'key -> value' format into an array of pairs
 * Example input:
 *   "appearance -> weergave, array -> array, backend -> back-end"
 * Output:
 *   [
 *     ["appearance", "weergave"],
 *     ["array", "array"],
 *     ["backend", "back-end"]
 *   ]
 */
function convertArrowGlossaryToArray(glossaryString) {
    if (!glossaryString) return [];

    const result = [];

    // split on comma first
    const entries = glossaryString.split(/\s*,\s*/);

    for (const entry of entries) {
        // split on '->'
        const parts = entry.split(/\s*->\s*/);
        if (parts.length === 2) {
            // trim en verwijder eventuele aanhalingstekens
            const key = parts[0].trim().replace(/^"|"$/g, '');
            const value = parts[1].trim().replace(/^"|"$/g, '');
            if (key) result.push([key, value]);
        }
    }

    return result;
}



function applyOpenAiGlossary(text, Gloss) {
    //console.debug("Applying glossary:", text);
    //console.debug("Glossary:", Gloss);
    if (!text || !Gloss) return text;

    // Zet HTML-entiteiten (zoals &#235;) om naar gewone tekens (ë)
    const decoder = document.createElement("textarea");
    const decodeEntities = (s) => {
        decoder.innerHTML = s;
        return decoder.value;
    };

    let result = text;

    const applyPair = ([source, target]) => {
        if (!source || !target) return;
        source = decodeEntities(String(source));
        target = decodeEntities(String(target));
        if (source.toLowerCase() === target.toLowerCase()) return; // skip if same

        // Woordgrenzen die ook werken met ë, é, ï enz.
        const regex = new RegExp(
            `(?<![\\p{L}\\p{N}_])${escapeRegExp(source)}(?![\\p{L}\\p{N}_])`,
            "giu"
        );
        result = result.replace(regex, (match) => {
            // alleen vervangen als match niet gelijk is aan target
            if (match.toLowerCase() === target.toLowerCase()) return match;
            return target;
        });
    };

    if (Array.isArray(Gloss)) {
        for (const pair of Gloss) {
            if (!Array.isArray(pair) || pair.length < 2) continue;
            applyPair(pair);
        }
    } else if (typeof Gloss === "object") {
        for (const [source, target] of Object.entries(Gloss)) {
            applyPair([source, target]);
        }
    }

    return result;
}


const toBoolean = (value) => {
    if (typeof value === "boolean") return value;
    if (typeof value === "string") {
        return value.toLowerCase() === "true" || value === "1";
    }
    if (typeof value === "number") return value === 1;
    return false;
};

// function to introduce a delay
function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms))
}
/**
 * Convert comma-separated glossary to Ollama-friendly line format (sorted A-Z)
 * Example input: 
 *   `"appearance" -> "weergave", "array" -> "array", "backend" -> "back-end",`
 * Output:
 *   `'appearance' -> 'weergave'
 *    'array' -> 'array'
 *    'backend' -> 'back-end'`
 */
function convertGlossaryForOllamaMerged(input) {
    if (!input) return '';

    return input
        .split(/\r?\n|,/)                 // split on newlines or commas
        .map(line => line.trim())          // trim spaces
        .filter(line => line.length > 0)   // skip empty lines
        .map(line => {
            // Convert from -> to if needed
            if (line.includes('->')) {
                let [from, to] = line.split('->').map(p => p.trim());
                // Only add quotes if not already present
                if (!/^".*"$/.test(from)) from = `"${from}"`;
                if (!/^".*"$/.test(to)) to = `"${to}"`;
                return `${from}: ${to}`;
            }
            // If already in "key": "value" format, just remove trailing comma
            return line.replace(/,$/, '');
        })
        .filter(line => line.length > 0)
        .join('\n');                       // join as separate lines
}


/**
 * Convert comma-separated glossary to Ollama-friendly line format (sorted A-Z)
 * Each line starts with "- "
 */
function convertGlossaryForOllama(input) {
    if (!input) return '';

    return input
        .split(',')                       // split op komma
        .map(pair => pair.trim())          // verwijder spaties
        .filter(pair => pair.length > 0)   // verwijder lege entries
        .map(pair => pair.replace(/,$/, '')) // verwijder trailing comma als die er nog is
        .join('\n');                       // plak samen per regel
}


function convertGlossaryToQuoted(glossaryText) {
    return glossaryText
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(line => line && line.includes('->'))
        .map(line => {
            const [from, to] = line.split('->').map(p => p.trim());
            // Zet om naar JSON-stijl: "key": "value"
            return `"${from}": "${to}"`;
        })
        .join(',\n'); // komma en nieuwe regel zodat het als JSON object kan worden geplakt
}


function moveDutchVerbToEndWithCase(translated, glossary) {
   // console.debug("glossary:", glossary);
    const words = translated.split(/\s+/).filter(Boolean);
    if (words.length < 2) return translated;

    const firstWord = words[0];

    // Maak array van tweede waarden van de glossary
    const glossaryValues = Object.values(glossary).map(v => v.trim());
    const glossaryValuesLower = glossaryValues.map(v => v.trim().replace(/^"|"$/g, '').toLowerCase());

    console.log("First word:", firstWord);
    console.log("Glossary values:", glossaryValues);
    console.log("Glossary values lowercased (quotes removed):", glossaryValuesLower);

    // Zoek index van eerste woord (case-insensitive)
    const matchIndex = glossaryValuesLower.indexOf(firstWord.toLowerCase());
    if (matchIndex !== -1) {
        console.log("Match found in glossary at index:", matchIndex, "value:", glossaryValues[matchIndex]);

        // Verwijder eerste woord
        words.shift();

        // Zet eerste woord van resterende woorden naar hoofdletter
        words[0] = words[0].charAt(0).toUpperCase() + words[0].slice(1);

        return words.join(' ');
    } else {
        console.log("No match found in glossary for:", firstWord);
    }

    return translated;
}






function showTranslationSpinner(text = "Translating…") {
    if (document.getElementById("wpft-translation-spinner")) return;

    const spinner = document.createElement("div");
    spinner.id = "wpft-translation-spinner";

    const box = document.createElement("div");
    box.className = "wpft-spinner-box";

    const spin = document.createElement("div");
    spin.className = "wpft-spinner";

    const textDiv = document.createElement("div");
    textDiv.className = "wpft-spinner-text";
    textDiv.textContent = text;              // ${text} → veilig via textContent

    box.append(spin, textDiv);
    spinner.appendChild(box);
    document.body.appendChild(spinner);
}

function hideTranslationSpinner() {
    const spinner = document.getElementById("wpft-translation-spinner");
    if (spinner) spinner.remove();
}

function estimateTokens(text) {
                const extraBuffer = 200; // safety buffer for full response
                const estimated = Math.ceil(text.length / 4) + extraBuffer; // 1 token ≈ 4 chars
                return Math.max(estimated, 200); // minimum 500 tokens
            }
// Helper function to check if a word is inside <button> tags or URLs
//# This function checks if a text contains an URL
/**
 * Returns true if `searchword` occurs inside any href/src/class attribute or any raw URL
 * inside the provided HTML/text `translated`.
 */

function isProtected(translatedText, searchWord) {
    if (!translatedText || !searchWord) return false;
    const lowerWord = searchWord.toLowerCase();

    const patterns = [
        // URLs
        /\b((https?|ftp|file):\/\/|(www|ftp)\.)[-a-z0-9+&@#\/%?=~_|!:,.;]*[a-z0-9+&@#\/%=~_|]/gi,
        // <a ...> opening tags (link markup, incl. href)
        /<a[^>]*>/gi,
        // class attributes
        /class="[^"]*"/gi,
        // <span ...> opening tags
        /<span[^>]*>/gi,
        // <code> content
        /<code[^>]*>[\s\S]*?<\/code>/gi
    ];

    for (const regex of patterns) {
        const matches = translatedText.match(regex);
        if (!matches) continue;
        for (const m of matches) {
            const lower = m.toLowerCase();
            // normalize dashes/underscores for detection (from CheckUrl),
            // so 'header' is also found inside class="header-menu"
            if (lower.includes(lowerWord) || lower.replace(/[-_]/g, ' ').includes(lowerWord)) {
                return true;
            }
        }
    }
    return false;
}

function isInsideButtonOrUrl(translatedText, searchWord) {
    // Match <button> tags and URLs
    const buttonRegex = /<button[^>]*>[\s\S]*?<\/button>/gi;
    const codeRegex = /<code[^>]*>[\s\S]*?<\/code>/gi;
    const urlRegex = /\b((https?|ftp|file):\/\/|(www|ftp)\.)[-a-z0-9+&@#\/%?=~_|!:,.;]*[a-z0-9+&@#\/%=~_|]/ig;

    // Check if the word is inside a <button> tag
    const buttonMatches = translatedText.match(buttonRegex);
    if (buttonMatches) {
        for (const match of buttonMatches) {
            if (match.toLowerCase().includes(searchWord.toLowerCase())) {
                return true;  // Found word inside <button>
            }
        }
    }
    // Check if the word is inside a <code> tag
    const codeMatches = translatedText.match(codeRegex);
    if (codeMatches) {
        for (const match of codeMatches) {
            if (match.toLowerCase().includes(searchWord.toLowerCase())) {
                return true;  // Found word inside <code>
            }
        }
    }

    // Check if the word is inside a URL
    const urlMatches = translatedText.match(urlRegex);
    if (urlMatches) {
        for (const match of urlMatches) {
            if (match.toLowerCase().includes(searchWord.toLowerCase())) {
                return true;  // Found word inside URL
            }
        }
    }

    return false;  // Word is not inside button or URL
}

function CheckUrl(translated, searchword) {
    if (!translated || !searchword) return false;

    const lowerWord = searchword.toLowerCase();
    const lowerText = translated.toLowerCase();

    // Match URLs, href/src, class attributes, span, and exclude <button> tags
    const urlRegex = /\b((https?|ftp|file):\/\/|(www|ftp)\.)[-a-z0-9+&@#\/%?=~_|!:,.;]*[a-z0-9+&@#\/%=~_|]|<a[^>]*>|class="[^"]*"|<span[^>]*>|<button[^>]*>/ig;
    const mymatches = lowerText.match(urlRegex);

    if (!mymatches) return false;

    for (const match of mymatches) {
        // Skip if the match is a <button> tag
        if (match.toLowerCase().includes('<button')) {
            continue;
        }

        // Only normalize dashes/underscores in the URL part for detection, **do not modify the original text**
        const normalized = match.replace(/[-_]/g, ' ');  
        if (normalized.includes(lowerWord)) {
            return true;
        }
    }

    return false;
}


function estimateMaxTokens(text) {
    const extraBuffer = 300; // safety buffer for full response
    const estimated = Math.ceil(text.length / 4) + extraBuffer; // 1 token ≈ 4 chars
   //console.debug("In function estimateMaxTokens - estimated tokens:", estimated)
    return Math.max(estimated, 300); // minimum 200 to
}


function enableInterceptSuggestions() {
    localStorage.setItem('interSuggestions', 'true');
}

function disableInterceptSuggestions() {
    localStorage.setItem('interSuggestions', 'false');
}

function insertAlstublieftIfPlease(original, dutch) {
    // Split into sentences (keeping punctuation)
    const engSentences = original.split(/(?<=[.?!])\s+/);
    const dutchSentences = dutch.split(/(?<=[.?!])\s+/);

    for (let i = 0; i < engSentences.length; i++) {
        if (/please/i.test(engSentences[i])) {
            let words = dutchSentences[i].split(/\s+/);

            if (words.length >= 1 && !/\balstublieft\b/i.test(dutchSentences[i])) {
                // Insert AFTER the first word (index 0)
                words.splice(1, 0, "alstublieft");
                dutchSentences[i] = words.join(" ");
            }
        }
    }
    return dutchSentences.join(" ");
}


// v4 - strip brackets from English words so "(You" matches "You"
function replaceVerbInTranslation(english, dutch, replaceVerbs, debug = true, formal = false) {
    //console.debug("Starting replaceVerbInTranslation with:", { english, dutch, replaceVerbs, debug, formal });
    const markerBase = "__REPLACE_";
    let markerIndex = 0;

    const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    // Sentence splitter (keeps punctuation + newlines)
    const sentenceSplitRegex = /(.*?)([.?!,;:](?:\s+|\r\n|\r|\n)|\s–\s|\r\n|\r|\n|$)/gs;

    // Initial splitting
    let engMatches = [...english.matchAll(sentenceSplitRegex)].filter(m => m[1].trim() || m[2].trim());
    let dutMatches = [...dutch.matchAll(sentenceSplitRegex)].filter(m => m[1].trim() || m[2].trim());

    let engSentences = engMatches.map(m => m[1] + m[2]);
    let dutchSentences = dutMatches.map(m => m[1] + m[2]);

    if (toBoolean(DebugMode)) {
        console.debug("English split:", engSentences);
        console.debug("Dutch split:", dutchSentences);
    }

    // --- Adjust English commas if sentence counts differ ---
    if (engSentences.length !== dutchSentences.length) {
        let engCommaCount = (english.match(/,/g) || []).length;
        const dutCommaCount = (dutch.match(/,/g) || []).length;

        let adjustedEnglish = english;
        let adjustedEngMatches = engMatches;
        let adjustedEngSentences = engSentences;

        while (adjustedEngSentences.length !== dutchSentences.length && engCommaCount > dutCommaCount) {
            adjustedEnglish = adjustedEnglish.replace(',', '');
            adjustedEngMatches = [...adjustedEnglish.matchAll(sentenceSplitRegex)].filter(m => m[1].trim() || m[2].trim());
            adjustedEngSentences = adjustedEngMatches.map(m => m[1] + m[2]);

            let newEngCommaCount = (adjustedEnglish.match(/,/g) || []).length;
            if (newEngCommaCount === engCommaCount) break;
            engCommaCount = newEngCommaCount;
        }

        engSentences = adjustedEngSentences;
        english = adjustedEnglish;

        if (toBoolean(DebugMode)) {
            console.debug("Adjusted English split:", engSentences);
            console.debug("Adjusted English text:", english);
        }
    }

    const updatedSentences = [];
    const markerReplacements = [];

    // Keep only valid 3-item entries, normalize: trim + lowercase the formal value
    const validReplacements = replaceVerbs
        .filter(entry => Array.isArray(entry) && entry.length === 3)
        .map(([en, inf, form]) => [
            typeof en === 'string' ? en.trim() : en,
            typeof inf === 'string' ? inf.trim() : inf,
            typeof form === 'string' ? form.trim().toLowerCase() : form
        ]);

    // Helper: determine if a position in text is at a sentence start
    const isAtSentenceStart = (text) => {
        return /^\s*$/.test(text) ||
               /[.?!]\s*$/.test(text) ||
               /[.?!]\s*\(\s*$/.test(text);
    };

    // === Step 1: Global positional pronoun replacement ===
    // We work across the FULL text rather than per sentence, because the comma-adjustment
    // heuristic can misalign English/Dutch sentence pairs. By collecting all English pronoun
    // entries and all Dutch informal occurrences globally in order, then matching them 1:1,
    // we get correct positional mapping regardless of how sentences are aligned.

    // 1a. Collect all English pronoun entries in order across all sentences
    const globalEngPronouns = [];
    for (let i = 0; i < engSentences.length; i++) {
        const eng = engSentences[i] || "";
        const words = eng.trim().split(/\s+/);
        const firstWord = words[0] || "";
        const rest = words.slice(1).map(w => w.toLowerCase());
        const normalizedEnglish = [firstWord, ...rest].map(w => w.replace(/^[()\[\]{}"']+|[()\[\]{}"']+$/g, ''));

        if (toBoolean(DebugMode)) {
            console.debug(`\n--- Sentence ${i + 1} ---`);
            console.debug("English words (normalized):", normalizedEnglish);
            console.debug("Dutch:", dutchSentences[i] || "");
        }

        normalizedEnglish.forEach((word) => {
            const matchEntry = validReplacements.find(([en]) => typeof en === 'string' && en === word);
            if (!matchEntry) return;
            const [, informal, formalWord] = matchEntry;
            if (toBoolean(DebugMode)) {
                console.debug(`Match found for "${word}" → looking for Dutch informal "${informal}" → will replace with "${formalWord}"`);
            }
            globalEngPronouns.push({ informal, formalWord, engWord: word });
        });
    }

    // 1b. Join all Dutch sentences into one full string for global matching
    let dutchFull = dutchSentences.join("");

    // 1c. Find all Dutch informal occurrences across the full text, sorted by position
    const uniqueInformals = [...new Set(globalEngPronouns.map(e => e.informal.toLowerCase()))];
    const allDutchOccurrences = [];
    for (const inf of uniqueInformals) {
        const regex = new RegExp(`\\b${escapeRegex(inf)}\\b([.,!?:]?)(\\s|$)`, 'gi');
        let m;
        while ((m = regex.exec(dutchFull)) !== null) {
            allDutchOccurrences.push({
                informal: inf,
                matchIndex: m.index,
                matchText: m[0],
                punct: m[1] || '',
                space: m[2] || ''
            });
        }
    }
    allDutchOccurrences.sort((a, b) => a.matchIndex - b.matchIndex);

    // 1d. Group by informal, match English pronouns to Dutch occurrences positionally
    const dutchByInformal = {};
    for (const d of allDutchOccurrences) {
        const key = d.informal.toLowerCase();
        if (!dutchByInformal[key]) dutchByInformal[key] = [];
        dutchByInformal[key].push(d);
    }

    const informalAssignCursor = {};
    const replacementSchedule = [];
    for (const ep of globalEngPronouns) {
        const key = ep.informal.toLowerCase();
        const available = dutchByInformal[key] || [];
        const cursor = informalAssignCursor[key] || 0;
        if (cursor < available.length) {
            replacementSchedule.push({ occ: available[cursor], formalWord: ep.formalWord, engWord: ep.engWord });
            informalAssignCursor[key] = cursor + 1;
        } else {
            if (debug) console.debug(`No Dutch occurrence left for English "${ep.engWord}" → "${ep.informal}"`);
        }
    }

    // 1e. Apply scheduled replacements to dutchFull in reverse order (to preserve offsets)
    replacementSchedule.sort((a, b) => b.occ.matchIndex - a.occ.matchIndex);
    for (const { occ, formalWord } of replacementSchedule) {
        const precedingText = dutchFull.slice(0, occ.matchIndex);
        const informalFound = occ.matchText.match(new RegExp(`^${escapeRegex(occ.informal)}`, 'i'))[0];
        const isCap = isAtSentenceStart(precedingText) ||
            (informalFound[0] !== informalFound[0].toLowerCase() &&
             informalFound[0] === informalFound[0].toUpperCase());
        const replacementFinal = isCap
            ? formalWord.charAt(0).toUpperCase() + formalWord.slice(1)
            : formalWord;

        const marker = `${markerBase}${markerIndex}_0__`;
        markerReplacements.push({ marker, replacement: replacementFinal + occ.punct });
        markerIndex++;

        dutchFull = dutchFull.slice(0, occ.matchIndex) + marker + occ.space + dutchFull.slice(occ.matchIndex + occ.matchText.length);
    }

    // 1f. Re-split dutchFull back into sentences and push to updatedSentences
    const resplit = [...dutchFull.matchAll(sentenceSplitRegex)].filter(m => m[1].trim() || m[2].trim());
    const resplitSentences = resplit.map(m => m[1] + m[2]);
    if (resplitSentences.length === dutchSentences.length) {
        for (const s of resplitSentences) updatedSentences.push(s);
    } else {
        updatedSentences.push(dutchFull);
    }

    // === Step 2: Apply all marker replacements ===
    let finalResult = updatedSentences.join("");
    markerReplacements.forEach(({ marker, replacement }) => {
        finalResult = finalResult.replace(marker, replacement);
    });

    // === Step 3b: Extra pass ONLY when formal mode is active ===
    if (formal === true) {
        // Anything still left over here is almost always reflexive, subject, or object use
        // with no direct English counterpart. Default to "you" → "u" mapping.
        const sortedPool = [...validReplacements].sort((a, b) => {
            const aIsYou = /^you$/i.test(a[0]) ? 0 : 1;
            const bIsYou = /^you$/i.test(b[0]) ? 0 : 1;
            return aIsYou - bIsYou;
        });

        const leftoverInformals = sortedPool
            .map(([, informal]) => escapeRegex(informal))
            .join("|");

        const leftoverRegex = new RegExp(
            `\\b(${leftoverInformals})\\b([.,!?:]?)(\\s|$)`,
            "gi"
        );

        finalResult = finalResult.replace(
            leftoverRegex,
            (match, informal, punct, space, offset) => {
                const replacementPair = sortedPool.find(
                    ([, inf]) => inf.toLowerCase() === informal.toLowerCase()
                );
                if (!replacementPair) return match;

                const formalWord = replacementPair[2];
                const before = finalResult.slice(0, offset);
                const isSentenceStart = isAtSentenceStart(before);

                const replacementFinal = isSentenceStart
                    ? formalWord.charAt(0).toUpperCase() + formalWord.slice(1)
                    : formalWord;

                return replacementFinal + (punct || '') + (space || '');
            }
        );
    }

    // === Step 4: Polite word insertion (HTML-safe) ===
    const politeEntry = replaceVerbs.find(entry =>
        Array.isArray(entry) && entry.length === 2 && /please/i.test(entry[0])
    );

    if (politeEntry) {
        if (engSentences.length !== dutchSentences.length) {
            if (debug) console.debug("Skipping polite word insertion because sentence counts differ.");
        } else {
            const politeEnglish = politeEntry[0].trim();
            const politeTarget = politeEntry[1].trim();

            const finalEngSentences = engSentences;
            const finalDutchSentences = [...finalResult.matchAll(sentenceSplitRegex)]
                .filter(m => m[1].trim() || m[2].trim())
                .map(m => m[1] + m[2]);

            for (let i = 0; i < finalEngSentences.length; i++) {
                if (new RegExp(`\\b${escapeRegex(politeEnglish)}\\b`, 'i').test(finalEngSentences[i])) {
                    let sentence = finalDutchSentences[i];

                    if (new RegExp(`\\b${escapeRegex(politeTarget)}\\b`, 'i').test(sentence)) continue;

                    const htmlTagPattern = /^(\s*<[^>]+>\s*)+/;
                    const match = sentence.match(htmlTagPattern);
                    const insertPos = match ? match[0].length : 0;

                    const leadingTags = sentence.slice(0, insertPos);
                    const textPart = sentence.slice(insertPos).trim();
                    const words = textPart.split(/\s+/);

                    if (words.length > 0) {
                        let insertAfterIndex = 0;
                        if (words.length > 1 && words[1].toLowerCase() === "het") {
                            insertAfterIndex = 1;
                        }
                        words.splice(insertAfterIndex + 1, 0, politeTarget);
                        sentence = leadingTags + words.join(" ");
                    }

                    finalDutchSentences[i] = sentence;
                    if (debug) console.debug(`Inserted "${politeTarget}" in sentence ${i + 1}:`, sentence);
                }
            }

            finalResult = finalDutchSentences.join("");
        }
    } else {
        if (debug) console.debug("No polite word mapping found in replaceVerbs, skipping polite insertion.");
    }

    if (toBoolean(DebugMode)) {
        console.debug("\n=== FINAL RESULT ===");
        console.debug(finalResult);
    }

    //console.debug("Finished replaceVerbInTranslation:", finalResult);
    return finalResult;
}
function preparePlaceholdersForTranslation(input, replaceVerbs) {
  const placeholderTagMap = {};
  let output = input;

  output = output.replace(/<x id="([^_]+)_(\d+)">(.+?)<\/x>/g, (match, baseWord, indexStr, innerText) => {
    const index = Number(indexStr);
    const isUpper = /^[A-Z]/.test(innerText);
    const token = (isUpper ? "X_" : "x_") + index;
    placeholderTagMap[token] = baseWord;
    return `<x id="${baseWord}_${index}">${token}</x>`;
  });

  return { cleanedText: output, placeholderTagMap };
}

function replaceOneByOne(text, from, to, maxCount) {
    if (!to || maxCount <= 0) return { text, count: 0 };

    const pattern = new RegExp(`\\b${from}\\b`);
    let count = 0;

    const newText = text.replace(pattern, (match) => {
        if (count < maxCount) {
            count++;
            return to;
        }
        return match;
    });

    return { text: newText, count };
}
function convertToNumber(text) {
    const num = Number(text);
    return (!isNaN(num) && text !== null && text !== '') ? num : 0;
}

function buildTooltipFromGlossaryArray(missingEntries) {
    const words = missingEntries.map(entry => entry.word[0]); // get first word from each entry
    return words.join(', ');
}

function whoCalledMe() {
    const err = new Error();
    const stackLines = err.stack.split('\n');

    // stackLines[0] is "Error"
    // stackLines[1] is this function (whoCalledMe)
    // stackLines[2] is the caller
    const callerLine = stackLines[2] || '';
    console.log("Caller line:", callerLine);

    const match = callerLine.match(/at (\w+)/);
    return match ? match[1] : 'unknown';
}
function setupTooltipHandler() {
    document.addEventListener("mouseover", (event) => {
        const tooltip = document.querySelector(".ui-tooltip");

        // Only act if hovering over an element that has a tooltip
        if (event.target.closest(".has-tooltip") && tooltip) {
            tooltip.style.display = "block";
            setTimeout(() => {
                if (!tooltip.matches(":hover") && !event.target.matches(":hover") && !event.target.closest(".dropdown")) {
                    tooltip.style.display = "none";
                }
            }, 2000);
        }
    });

    document.addEventListener("mouseout", (event) => {
        const tooltip = document.querySelector(".ui-tooltip");

        // Only act if the mouse left a tooltip-related element and not a dropdown
        if (tooltip && !event.relatedTarget?.closest(".ui-tooltip") && !event.relatedTarget?.closest(".has-tooltip") && !event.relatedTarget?.closest(".dropdown")) {
            tooltip.style.display = "none";
            tooltip.style.position = "";
            tooltip.style.background = "transparent";
            tooltip.style.border = "none";
            tooltip.style.boxShadow = "none";
            tooltip.style.left = "";
            tooltip.style.top = "";
            tooltip.innerHTML = "";

            if (tooltip.parentElement) {
                tooltip.parentElement.style.position = "";
            }

            tooltip.remove();
        }
    });
}

function oldcountOccurrences(text, term) {
    // Handle contractions and count occurrences correctly
    const pattern = new RegExp(`(?:\\b|')${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
    const matches = text.match(pattern);

    // Debugging output
    // console.debug(`Searching for term: "${term}", found ${matches ? matches.length : 0} occurrences in text: "${text}"`);

    return (matches || []).length;
}



// This function shows the amount of records present in the local translation table
function Show_RecCount() {
    let count_locale = checkLocale();
    DispCount = document.createElement("a");
    DispCount.href = "#";
    DispCount.className = "DispCount-button";
    countTable(count_locale).then(count => {
        var divPaging = document.querySelector("div.paging");
        if (divPaging != null) {
            DispCount.innerText = count
            if (count == 1) {
                DispCount.style.background = 'yellow'
            }
            divPaging.insertBefore(DispCount, divPaging.childNodes[0]);

        }
    });
}

function getGlotDictStat() {
        var scripts = document.getElementsByTagName('script');
        //console.debug("scripts:", scripts)
        for (var i = 0; i < scripts.length; i++) {
            var src = scripts[i].getAttribute('src');
            if (src && src.includes('glotdict.js')) {
                //console.debug("we found glotdict")
                return true;
            }
        }
        return false;
}

function check_untranslated() {
    var preview_list;
    // select all untranslated, if they are not present we can go on
    preview_list = document.querySelectorAll("tr.preview.no-translations");
    if (preview_list.length > 0) {
        return true;
    }
    else {
        return false;
    }
}
 
function findFirstBlankAfter(text, startPosition) {
    // this function finds the first word after the semi colon
    for (let i = startPosition; i < text.length; i++) {
        if (text[i] === ' ' || text[i] === '.' || text[i] === '"') {
            switch (text[i]) {
                case ".":
                    //console.debug("found period")
                    i = i - 1
                case '"':
                    i = i - 1
            }
            return i; // Found a blank, ".", or '"' character, return its position
        }
    }
    return -1; // Blank not found after startPosition
}

function unEscape(htmlStr) {
    // function is a fix for issue #300 remove those chars from innerHTML result
    htmlStr = htmlStr.replace(/&lt;/g, "<");
    htmlStr = htmlStr.replace(/&gt;/g, ">");
    htmlStr = htmlStr.replace(/&quot;/g, "\"");
    htmlStr = htmlStr.replace(/&#39;/g, "\'");
    htmlStr = htmlStr.replace(/&amp;/g, "&");
    return htmlStr;
}


function checkDiscussion() {
    // This function checks if we are on the discussion table
    const locString = window.location.href;
    if (locString.includes("discussions")) {
        return true;
    }
    else {
        return false;
    }
}

function findArrayLine(allrows, original, transtype, plural_line) {
    // this function searches for the translation of an original within the loaded array
    var myorg;
    var res = 'notFound';
    var trans = " ";
    var result;
    //console.debug("transtype: ", transtype,original,plural_line)
    if (transtype === "single") {
        myorg = "msgid " + '"' + original + '"';
    }
    if (transtype === "plural" && plural_line == 1) {
        myorg = "msgid " + '"' + original + '"';
    }
    if (transtype === "plural" && plural_line == 2) {
        myorg = "msgid_plural " + '"' + original + '"';
    }
    //console.debug("in findArray orginal: ",original,myorg)

    result = allrows.indexOf(myorg);
    // console.debug("Did we find: ",myorg+" ",result)
    //console.debug("found:", result)
    if (transtype == "single") {
        if (result != -1) {
            trans = allrows.find((el, idx) => typeof el === "string" && idx === result + 1);
            //console.debug("Translation:", trans)
            res = trans.replace("msgstr ", "");
            res = res.slice(1, -1);
        }
        else {
            res = 'notFound';
        }
    }
    //console.debug("transtype = plural and plural_line =1:", result)
    if (transtype == "plural" && plural_line == 1) {
        // console.debug("transtype = plural and plural_line =1:",result)
        if (result != -1) {
            trans = allrows.find((el, idx) => typeof el === "string" && idx === result + 2);
            if (trans != -1) {
                res = trans.replace("msgstr[0] ", "");
                res = res.slice(1, -1);
                // console.debug("first line of plural: ", res);
            }
            else {
                res = "notFound";
            }
        }
        else {
            res = 'notFound';
        }
    }
    if (transtype == "plural" && plural_line == 2) {
        if (result != -1) {
            trans = allrows.find((el, idx) => typeof el === "string" && idx === result + 2);
            if (trans != -1) {
                res = trans.replace("msgstr[1] ", "");
                res = res.slice(1, -1);
                //console.debug("second line of plural:", res);
            }
            else {
                res = "notFound";
            }
        }
        else {
            res = 'notFound';
        }
    }

    return res;
}


function addtoClipBoardClicked(event) {
    // This function copies the original to the clipboard
    if (event != undefined) {
        event.preventDefault();
        copyToClipBoard(detailRow);
    }
}

async function copyToClipBoard(detailRow) {
    const e = document.querySelector(
        `#editor-${detailRow} div.editor-panel__left div.panel-content`
    );

    if (!e) {
        toastbox("error", "No text found to copy", "1200", "Error");
        return;
    }

    const span = e.querySelector("span.original-raw");
    if (!span || !span.innerText) {
        toastbox("error", "No text found to copy", "1200", "Error");
        return;
    }

    const content = span.innerText;

    try {
        await navigator.clipboard.writeText(content);
        toastbox(
            "info",
            "Copy original to clipboard<br>" + content,
            "2500"
            
        );
    } catch (err) {
        console.error("Clipboard write failed:", err);

        toastbox(
            "error",
            "Clipboard blocked by browser or policy",
            "2000",
            "Error"
        );
    }
}


function addCheckBox() {
    var BulkButton;
    // 18-10-2022 Fix for issue #253 table header wrong within tab discussions
    var discussion = checkDiscussion();
    if (!discussion) {
        var is_pte = document.querySelector("#bulk-actions-toolbar-top") !== null;
        // if the translator is a PTE than we do not need to add the extra checkboxes
        if (!is_pte) {
            tablehead = document.getElementById("translations");
            BulkButton = document.createElement("button");
            BulkButton.id = "tf-bulk-button";
            BulkButton.className = "tf-bulk-button";
            BulkButton.onclick = startBulkSave;
            BulkButton.innerText = "Start";

            if (tablehead != null) {
                hoofd = tablehead.rows[0];
                var y = hoofd.insertCell(0);

                y.outerHTML = "<th class= 'thCheckBox' display:'table-cell'>Bulk</th>";
                var blkButton = document.querySelector("th.thCheckBox");
                //console.debug("bulk:", blkButton)
                // if (blkButton == null) {
                if (typeof blkButton != null) {
                    blkButton.appendChild(BulkButton);
                }
                //}
                for (let e of document.querySelectorAll("tr.preview")) {
                    //let mycheckBox = e.querySelector("td input");
                    //console.debug("mycheckbox:", mycheckBox)
                    var x = e.insertCell(0);
                    x.className = "myCheckBox";
                }
            }
        }
    }
}
function setcheckBox() {
    var is_pte = document.querySelector("#bulk-actions-toolbar-top") !== null;
    // if the translator is a PTE than we do not need to add the extra checkboxes
    if (!is_pte) {
        //document.getElementsByClassName("myCheckBox").checked = true;

        document.querySelectorAll("tr.preview").forEach((preview, i) => {
            rowchecked = preview.querySelector('td.myCheckBox');
            if (rowchecked != null) {
                rowChecked = rowchecked.querySelector("input")
                if (rowChecked.checked != null) {
                    if (!rowChecked.checked) {
                        if (preview.classList.contains("untranslated")) {
                            rowChecked.checked = true;
                        }
                    }
                    else {
                        rowChecked.checked = false;
                    }
                }
            }
        });
    }
    else {
        document.querySelectorAll("tr.preview").forEach((preview, i) => {
            // if (!is_pte) {
            let rowchecked = preview.querySelector("th.checkbox");
            if (rowchecked != null) {
                if (!rowchecked.checked) {
                    if (preview.classList.contains("untranslated") || preview.classList.contains("status-fuzzy")) {
                        preview.querySelector("th input").checked = true;
                    }
                }
                else {
                    if (preview.classList.contains("untranslated")){
                        preview.querySelector("th input").checked = false;
                    }
                }

            }
            // }
        });
    }
}


function setmyCheckBox(event) {
     //if (event) {
     //   event.preventDefault();
    //   }
   // console.debug("setmyCheckBox called, event:", event);
    var is_pte = document.querySelector("#bulk-actions-toolbar-top") !== null;
    // if the translator is a PTE than we do not need to add the extra checkboxes
    if (!is_pte) {
        //document.getElementsByClassName("myCheckBox").checked = true;
        document.querySelectorAll("tr.preview").forEach((preview, i) => {
            // if (!is_pte) {
            rowchecked = preview.querySelector("td input");
            if (rowchecked != null) {
                if (!rowchecked.checked) {
                    prevtext = preview.querySelector("td.translation").innerText;
                    // Do not tick the box if preview contaings "No suggestions" issue #221
                    // Do not tick the box if preview has no translatione.g. "Double-click to add" issue #223
                    if (prevtext.search("No suggestions") == -1 && prevtext.search("Double-click to add") == -1) {
                        preview.querySelector("td input").checked = true;
                    }
                }
                else {
                    prevtext = preview.querySelector("td.translation").innerText;
                    if (prevtext.search("No suggestions") == -1 && prevtext.search("Double-click to add") == -1) {
                        preview.querySelector("td input").checked = false;
                    }
                }
            }
            // }
        });
    }
    else {
        document.querySelectorAll("tr.preview").forEach((preview, i) => {
            // if (!is_pte) {
            rowchecked = preview.querySelector("th input");
            if (rowchecked != null) {
                if (!rowchecked.checked) {
                    prevtext = preview.querySelector("td.translation").innerText;
                    // Do not tick the box if preview contaings "No suggestions" issue #221
                    // Do not tick the box if preview has no translatione.g. "Double-click to add" issue #223
                    if (prevtext.search("No suggestions") == -1 && prevtext.search("Double-click to add") == -1) {
                        preview.querySelector("th input").checked = true;
                    }
                }
            }
            // }
        });
    }

}

function deselectCheckBox() {
    const is_pte = document.querySelector("#bulk-actions-toolbar-top") !== null;

    // Loop through all preview rows
    document.querySelectorAll("tr.preview").forEach((preview) => {
        let rowchecked = null;

        if (is_pte) {
            // PTE users: checkbox inside .checkbox td
            rowchecked = preview.querySelector(".checkbox input[type='checkbox']");
        } else {
            // Non-PTE users: checkbox inside .myCheckBox td
            rowchecked = preview.querySelector(".myCheckBox input[type='checkbox']");
        }

        // Uncheck if it exists and is checked
        if (rowchecked && rowchecked.checked) {
            rowchecked.checked = false;
        }
    });
}


async function validateOld(showDiff) {
    var counter = 0;
    var vartime = 20000;
    var timeout = 0;
    var row;
    var rowfound;
    var newrow
    var startTime;
    var records = {};
    var textareaElem;
   // console.debug("we are checking for old strings");
   
   // const template = `
   // <div class="indeterminate-progress-bar">
   //     <div class="indeterminate-progress-bar__progress"></div>
  //  </div>
   // `;
    var myheader = document.querySelector('header');
    // setPostTranslationReplace(postTranslationReplace, formal);
    records = await document.querySelectorAll("tr.preview")
    // we do not want to show the progress bar outside of the project table list
    //console.debug("lengte:",records.length,typeof records.length)
    if ((records.length) > 1) {
        let progressbar = document.querySelector(".indeterminate-progress-bar");
        if (progressbar == null) {
             progressbar = createProgressBar();
             myheader.after(progressbar);
             progressbar.style.display = 'block';
        }
        else {
            progressbar.style.display = 'block';
        }
        
        // 12 - 06 - 2021 PSS added project to url so the proper project is used for finding old translations
        let f = document.getElementsByClassName("breadcrumb");

        if (f[0] != null) {
            if (typeof f[0].firstChild != 'undefined') {
                let url = f[0].firstChild.baseURI;
                newurl = url.split("?")[0];
            }
            else {
                let url = ""
                newurl = ""
            }
        }
        else {
            let url = ""
            newurl = ""
        }
        // console.debug("newurl:", newurl)
        let single = "False";
        window.scrollTo({ top: 0, behavior: 'smooth' });
        const processRecordWithDelay = async (record, delay,processed) => {
            try {
                const startTime = Date.now(); // Record the start time
                // Simulate processing the record
                let myrow = record.getAttribute("row");
                row = myrow
                rowId = row
                //   }
                let originalElem = record.querySelector(".original");
                counter++;
                current = document.querySelector("#editor-" + row + " div.editor-panel__left div.panel-header span.panel-header__bubble");
                textareaElem = await record.querySelector(".translation.foreign-text");
                //console.debug("current:", current.innerText)
                console.debug("textareaElem:", textareaElem)
                let showName = false;
                //let showDiff = true;
                if (textareaElem != null) {
                    let prev_trans = textareaElem.innerText;
                    //console.debug("translation:", prev_trans)
                    // we need to set default values, otherwise errors will popup
                    let currcount = 0;
                    let wordCount=0;
                    let foundCount = 0;
                    let percent =100
                    let toolTip="";
                    let newText=""
                    let result = { wordCount, foundCount, percent, toolTip, newText }

                    checkElem = record.querySelector(".priority");
                    if (current.innerText != 'untranslated' && current.innerText != null) {
                        await fetchOld(checkElem, result, newurl + "?filters%5Bstatus%5D=either&filters%5Boriginal_id%5D=" + row + "&sort%5Bby%5D=translation_date_added&sort%5Bhow%5D=asc", single, originalElem, row, rowId, showName, current.innerText, prev_trans, currcount, showDiff);
                    }
                }
                else {console.debug("we could not fetch the text of the record, probably de to 429 error")}
                const endTime = Date.now(); // Record the end time
                const timeDifference = endTime - startTime; // Calculate the time difference
                //console.log('Time taken for processing this record:', timeDifference, 'milliseconds');
                //console.debug("record!:",record)
                return record; // Return the processed record (if needed)
            } catch (error) {
                console.error('Error processing record:', error.message);
                console.debug("record!:", record)
                if (progressbar) {
                    progressbar.style.display = "none";
                }
                throw error;
            }
        };

        const delayBetweenProcessing = 200; // Delay between processing each record in milliseconds

        const processRecordsSequentially = async () => {
            try {
                for (let i = 0; i < records.length; i++) {
                    await processRecordWithDelay(records[i], delayBetweenProcessing);
                    if (i < records.length - 1) {
                        await new Promise(resolve => setTimeout(resolve, delayBetweenProcessing))
                    }
                    else {
                        if ((records.length) > 1) {
                            let check = __("Check old is ready")
                            toastbox("info", check, "2500", "Checked");
                            //  let check=__("Check old is ready")
                            //      messageBox("info", check)

                            // checking old records done
                            progressbar = document.querySelector(".indeterminate-progress-bar");
                            let progressbarStyle = document.querySelector(".indeterminate-progress-bar__progress");

                            progressbarStyle.style.animation = 'none'
                            progressbar.style.display = "none";
                        }
                    }
                }
            } catch (error) {
                console.error('Error processing records:', error.message);
            }
        };

        processRecordsSequentially();
    }
}

// PSS -------------------------------------------------------------------------------
function stripQuotes(str) {
    return str.replace(/^["']|["']$/g, '');
}
function oldmatchesWithDutchVerbPrefix(baseWord, tokens, locale = 'nl') {
    const localePrefixes = {
        'nl': ['ge', 'her', 'ver', 'be', 'ont', 'op'],
        'nl-be': ['ge', 'her', 'ver', 'be', 'ont', 'op']
    };

    const prefixes = localePrefixes[locale] || [];

    return tokens.some(token => {
        for (const prefix of prefixes) {
            if (
                token.startsWith(prefix) &&
                token.endsWith(baseWord) &&
                token.length > baseWord.length + 1
            ) {
                return true;
            }
        }
        return false;
    });
}
function normalizeText(text) {
    return (typeof text === 'string' ? text : '')
        .toLowerCase()
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .replace(/<[^>]*>/g, '')         // Remove HTML tags
        .replace(/%[\d\$]*[a-z]/gi, '')  // Remove placeholder tokens like %s, %1$s
        .replace(/[^\w\s]/g, ' ')        // Replace non-word chars with space
        .replace(/\s+/g, ' ')            // Collapse spaces
        .trim();
}

function oldnormalizeText(text) {
    return (typeof text === 'string' ? text : '')
        .toLowerCase()
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .replace(/<[^>]*>/g, '')   // Remove HTML tags
        .replace(/%[\d\$]*[a-z]/gi, '')  // Remove placeholder tokens like %s, %1$s
        .replace(/[^\w\s]/g, ' ') // Replace non-word chars with space
        .replace(/\s+/g, ' ')     // Collapse spaces
        .trim();
}





async function validatePage(language, showHistory, locale, showDiff, DefGlossary) {
    // This function checks the quality of the current translations
    // added timer to slow down the proces of fetching data
    // without it we get 429 errors when fetching old records
    var translation;
    var prev_trans;
    var rowcount = 0;
    var checkbox;
    var my_line_counter;
    var myGlotDictStat;
    var newurl;
    var old_status;
    let formal = checkFormal(false);
    var myglossary = ""
    //console.debug("Is formal:",formal)
    if (formal == true) {
       // console.debug("we have formal")
        DefGlossary == false
        myglossary = glossary1
    }
    else {
        DefGlossary == true
        myglossary = glossary
    }
    //console.debug("validatePage glossary:",myglossary)
    // html code for counter in checkbox

//    const line_counter = `
//    <div class="line-counter">
//        <span class="text-line-counter"></span>
//    </div>
//    `;

    // 12-06-2021 PSS added project to url so the proper project is used for finding old translations
    let f = document.getElementsByClassName("breadcrumb");
    //console.debug("breadcrumb:",f)
    if (f[0] != null) {
        if (typeof f[0].firstChild != 'undefined') {
            let url = f[0].firstChild.baseURI;
            newurl = url.split("?")[0];
        }
        else {
            let url = ""
            newurl = ""
        }
    }
    else {
        let url = ""
        newurl = ""
    }
    var divProjects = document.querySelector("div.projects");
    // We need to set the priority column only to visible if we are in the project 
    // PSS divProjects can be present but trhead is empty if it is not a project
    var tr = document.getElementById("translations");
    // 18-10-2022 Fix for issue #253 table header wrong within tab discussions
    //console.debug("Trows:",tr)
    var discussion = checkDiscussion();
    if (!discussion) {
        if (tr != null) {
            trhead = tr.tHead.children[0]
            // 26-06-2021 PSS set  the visibillity of the Priority column back to open
            trprio = trhead.children[1];
            trprio.style.display = "table-cell";
            trprio.innerHTML = "Qual";
            var all_col = document.getElementsByClassName("priority");
            for (var i = 0; i < all_col.length; i++) {
                all_col[i].style.display = "table-cell";
            }
        }
    }
    
    myGlotDictStat = await set_glotdict_style();

    // 2. Determine timeout based on result
    let timeout = 0;
    if (myGlotDictStat) {
        timeout = 1000; // or 50, 200, etc.
    }
    else {
        timeout = 0
    }

    // 3. Wait for that timeout
    await sleep(timeout);

    // 4. Now run your loop


    for (let e of document.querySelectorAll("tr.editor div.editor-panel__left div.panel-content")) {
        // setTimeout(async function() {
        rowcount++
        let original = e.querySelector("span.original-raw").innerText;
        let textareaElem = e.querySelector("textarea.foreign-text");
        let rowId = textareaElem.parentElement.parentElement.parentElement
            .parentElement.parentElement.parentElement.parentElement.getAttribute("row");

        // we need to fetch the status of the record to pass on
        let preview = document.querySelector("#preview-" + rowId)
        old_status = document.querySelector("#preview-" + rowId);
        /// checkbox = old_status.querySelector('input[type="checkbox"]'
        if (old_status != null) {
            checkbox = old_status.getElementsByClassName("checkbox")
            glossary_word = old_status.getElementsByClassName("glossary-word")
        }
        if (checkbox[0] != null) {

            my_line_counter = checkbox[0].querySelector("div.line-counter");

            if (glossary_word.length != 0) {
                checkbox[0].style.background = "LightSteelBlue";
                checkbox[0].title = "Has glossary word";
            }

            if (my_line_counter == null) {
                // Build <div class="line-counter"><span class="text-line-counter">rowcount</span></div>
                const counterDiv = document.createElement("div");
                counterDiv.className = "line-counter";

                const counterSpan = document.createElement("span");
                counterSpan.className = "text-line-counter";
                counterSpan.innerText = rowcount;          // dynamic value, set safely

                counterDiv.appendChild(counterSpan);
                checkbox[0].insertBefore(counterDiv, checkbox[0].firstChild);  // = 'afterbegin'
            }
        }
        else {
            // if not a PTE it must be put in a different checkbox
            if (old_status != null) {
                let mycheckbox = old_status.getElementsByClassName("myCheckBox");

                if (mycheckbox[0]) {
                    // zelfde dubbel-invoeg-guard als de PTE-tak
                    let my_line_counter = mycheckbox[0].querySelector("div.line-counter");

                    if (my_line_counter == null) {
                        const counterDiv = document.createElement("div");
                        counterDiv.className = "line-counter";

                        const counterSpan = document.createElement("span");
                        counterSpan.className = "text-line-counter";
                        counterSpan.innerText = rowcount;

                        counterDiv.appendChild(counterSpan);
                        mycheckbox[0].insertBefore(counterDiv, mycheckbox[0].firstChild);
                    }

                    if (glossary_word.length != 0) {
                        mycheckbox[0].style.background = "LightSteelBlue";
                        mycheckbox[0].title = "Has glossary word";
                    }
                }
            }
        }
        let element = e.querySelector(".source-details__comment");
        let toTranslate = false;
        let showName = false;
        if (element != null) {
            // Fetch the comment with name
            let comment = e.querySelector("#editor-" + rowId + " .source-details__comment p").innerText;
            if (comment != null) {
                toTranslate = checkComments(comment.trim());
            }
            else {
                toTranslate = true;
            }
        }
        else {
            toTranslate = true;
        }
        if (toTranslate == false) {
            showName = true;
        }
        else {
            showName = false;
        }
        if (textareaElem.innerText != "") {
            translation = textareaElem.innerText;
            // console.debug("we do have a innerText")
        }
        else {
            translation = textareaElem.textContent
        }
        //console.debug("showname:",showName)
        if (showName == true) {
            // We need to check if the translation is exactly the same as the original
            nameDiff = isExactlyEqual(original, translation)
            if (nameDiff == true) {
                // we are equal
                nameDiff = false;
            }
            else {
                nameDiff = true
            }
        }
        else {
            // it is not a name, so we do not show the label
            nameDiff = false;
        }
        //console.debug("ValidatePage nameDiff:", nameDiff+" "+rowId)
        // console.debug("ValidatePage showName:",showName)
        var result = validate(language, original, translation, locale, false, rowId, false, DefGlossary);
        //console.debug("validate in validatepage line 2353:",original,result,result.toolTip)
        let record = e.previousSibling.previousSibling.previousSibling
        // this is the start of validation, so no prev_trans is present      
        prev_trans = translation
        // PSS this is the one with orange
        updateStyle(textareaElem, result, newurl, showHistory, showName, nameDiff, rowId, record, false, false, translation, [], prev_trans, old_status, showDiff);
        mark_preview(preview, result.toolTip, textareaElem.textContent, rowId, false)
        //}, waiting);
        if (rowcount == 1) {
            //console.debug(" we are starting observer")
            // console.debug("e:",e)
            mytextarea = e.getElementsByClassName('foreign-text')

            // 30-06-2021 PSS set fetch status from local storage
            chrome.storage.local.set({ "noOldTrans": "False" }, function () {
                // Notify that we saved.
                // alert("Settings saved");
            });
        }
    }
}

function countWordsinTable() {
    var counter = 0;
    var wordCount = 0;
    var pluralpresent;
    var original;
    // toastbox("info", "Counting started", "1000", "Counting");
    for (let record of document.querySelectorAll("tr.preview")) {
        counter++;
        pluralpresent = record.querySelector(`.translation.foreign-text li:nth-of-type(1) span.translation-text`);
        if (pluralpresent != null) {
            wordCount = wordCount + countWords(pluralpresent.innerText);
            pluralpresent = record.querySelector(`.translation.foreign-text li:nth-of-type(2) span.translation-text`).innerText;
            wordCount = wordCount + countWords(pluralpresent);
        }
        else {
           // console.debug('record:', record)
            myClassList = record.classList
           // console.debug("classlist:",myClassList)
            if (myClassList.contains('status-current') || myClassList.contains('untranslated')) {
                original = record.querySelector("span.original-text");
                //console.debug("original:", original)
                if (original != null) {
                    wordCount = wordCount + countWords(original.innerText);
                }
            }
            //else {console.debug("not found!") }
        }
    }
    // console.debug("records counted:", counter, wordCount);
    messageBox("info", "Records counted: " + counter+ " Words counted:" + wordCount);
}

async function set_glotdict_style() {
    // this function sets the color of the box for glossary words present within a single line
    return new Promise(function (resolve) {
        let myTimeout = 100;
        setTimeout(() => {
            chrome.storage.local.get(["glotDictGlos"],
                function (data) {
                    let myGlotDictStat = getGlotDictStat()
                    //console.debug("is GlotDict active:", myGlotDictStat)
                    if (myGlotDictStat) {
                        var is_pte = document.querySelector("#bulk-actions-toolbar-top") !== null;
                        //if (showGlosLine==true) {
                        // 09-09-2021 PSS added fix for issue #137 if GlotDict active showing the bar on the left side of the prio column
                        showGlosLine = data.glotDictGlos;
                        //console.debug("showGlosLine", showGlosLine)
                        // Do not show the GlotDict
                        if (showGlosLine == 'false') {
                            //console.debug("showGlosLine:", showGlosLine)
                          //  console.debug("pte:", is_pte)
                            if (is_pte) {
                                //console.debug("We are PTE")
                                const style = document.createElement("style");
                                style.innerHTML = `
                              table.translations tr.preview.has-glotdict .original::before {
                              display: none !important;
                            }
                            `;
                                document.head.appendChild(style);
                            }
                            else {
                                const style = document.createElement("style");
                                style.innerHTML = `
                             table.translations tr.preview.has-glotdict .original::before {
                              display: none !important;
                        }
                        `;
                                document.head.appendChild(style);
                            }
                        }
                        else {
                            // show GlotDoct is active
                            //console.debug("are we PTE:", is_pte)
                            if (is_pte) {
                                //console.debug("we are showing the GlotDict")
                                const style = document.createElement("style");
                                style.innerHTML = `
                               table.translations tr.preview.has-glotdict .original::before {
                               width: 3px !important;
                               position: inline !important;
                               margin-left: -14px !important;
                               top: calc(-0.5em + 17px) !important;
                               height:100% !important;
                              /**display: none !important;*/
                            }
                            `;
                                document.head.appendChild(style);
                            }
                            else {
                                const style = document.createElement("style");
                                style.innerHTML = `
                              tr.preview.has-glotdict .original::before {
                              width: 3px !important;
                              height 100% !important;
                              position: inline !important;
                              top: calc(-0.5em + 17px) !important;
                              margin-left: -14px !important;
                    }
                      `;
                                document.head.appendChild(style);
                            }
                        }
                        resolve(myGlotDictStat)
                    }
                    else {
                        resolve(myGlotDictStat)
                    }
                });
        }, myTimeout);
    });
}


function getToastContainer() {
    let container = document.getElementById("toastContainer");
    if (!container) {
        container = document.createElement("div");
        container.id = "toastContainer";
        container.style.position = "fixed";
        container.style.top = "20px";
        container.style.left = "50%";
        container.style.transform = "translateX(-50%)";
        container.style.zIndex = "99999";
        container.style.display = "flex";
        container.style.flexDirection = "column";
        container.style.alignItems = "center";
        container.style.pointerEvents = "none"; // clicks pass through
        document.body.appendChild(container);
    }
    return container;
}
async function toastbox(type = "info", title = "", duration = 2000, message = "") {
    const container = getToastContainer();

    const toast = document.createElement("div");
    toast.style.background = type === "error" ? "#f56260" : "#88cef7"; // red for error, green otherwise
    toast.style.color = "#fff";
    toast.style.padding = "10px 20px";
    toast.style.marginTop = "5px";
    toast.style.borderRadius = "5px";
    toast.style.minWidth = "200px";
    toast.style.boxShadow = "0 2px 6px rgba(0,0,0,0.2)";
    toast.style.pointerEvents = "auto"; // allow hover if needed
    toast.style.opacity = "0";
    toast.style.transform = "translateY(-10px)";
    toast.style.transition = "opacity 0.3s ease, transform 0.3s ease";

    //toast.innerHTML = `<strong>${title}</strong> ${message}`;
    const strong = document.createElement('strong');
    strong.textContent = title;
    toast.replaceChildren(strong, ` ${message}`);
    container.appendChild(toast);

    // Fade in
    requestAnimationFrame(() => {
        toast.style.opacity = "1";
        toast.style.transform = "translateY(0)";
    });

    // Auto-remove after duration
    setTimeout(() => {
        toast.style.opacity = "0";
        toast.style.transform = "translateY(-10px)";
        setTimeout(() => container.removeChild(toast), 300);
    }, duration);
}

function close_toast() {
  // Close all individual toast messages
  const toasts = document.querySelectorAll('.toast-content');
  toasts.forEach(t => t.remove());

  // Remove the container if empty
  const container = document.querySelector('.toast-container');
  if (container) {
    container.remove();
  }
}


async function messageBox(type, message) {
    //console.debug("messageBox called:", type, message);
    currWindow = window.self;
    let title = __("Message");
    try {
        await cuteAlert({
            type: type,
            title: title,
            message: message,
            buttonText: "OK",
            myWindow: currWindow,
            closeStyle: "alert-close",
        });
        //console.debug("cuteAlert resolved normally");
    } catch (err) {
        console.error("cuteAlert FAILED:", err);
    }
}

async function messageBox_reload(type, message) {
    currWindow = window.self;
    await cuteAlert({
        type: type,
        title: "Message",
        message: message,
        buttonText: "OK",
        myWindow: currWindow,
        closeStyle: "alert-close",
    });
    window.location.href = window.location.href;
}
function sleep(milliseconds) {
    return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

function getPreview(rowId) {
    preview = document.querySelector(`#preview-${rowId}`)
    return preview
}


function exportGlossaryForOpenAi(locale = "NL") {
    const request = indexedDB.open("DeeplGloss", 1);

    request.onupgradeneeded = function (event) {
        const dbDeepL = event.target.result;
        if (!dbDeepL.objectStoreNames.contains("glossary")) {
            const store = dbDeepL.createObjectStore("glossary", { keyPath: "id", autoIncrement: true });
            store.createIndex("locale_original", ["locale", "original"], { unique: true });
        }
    };

    request.onsuccess = function (event) {
        const db = event.target.result;
        if (!db.objectStoreNames.contains("glossary")) {
            console.warn("Glossary store not found after upgrade.");
            return;
        }

        const transaction = db.transaction(["glossary"], "readonly");
        const store = transaction.objectStore("glossary");
        const glossaryMap = new Map();

        store.openCursor().onsuccess = function (event) {
            const cursor = event.target.result;
            if (cursor) {
                const { locale: entryLocale, original, translation } = cursor.value;
                if (entryLocale?.toLowerCase() === locale.toLowerCase()) {
                    glossaryMap.set(original, translation);
                }
                cursor.continue();
            } else {
                /* 1️⃣ OpenAiGloss EXACT laten zoals voorheen */
                const openAiGlossString = Array.from(glossaryMap.entries())
                    .map(([k, v]) => `"${k}" -> "${v}"`)
                    .join(", ");

                chrome.storage.local.set({ OpenAiGloss: openAiGlossString });

                /* 2️⃣ Parallel GLOBAL_GLOSSARY vullen (geconverteerd) */
                GLOBAL_GLOSSARY = Array.from(glossaryMap.entries())
                    .map(([k, v]) => [k.trim(), v.trim()])
                    .filter(([k, v]) => k && v);

               // console.debug("GLOBAL_GLOSSARY ready:", GLOBAL_GLOSSARY);
            }
        };
    };

    request.onerror = function (event) {
        console.error("Failed to open IndexedDB:", event);
    };
}


//# This function checks if a text contains only an URL
function isOnlyURL(text) {
    // Trim and compare the full match to the text
    const trimmed = text.trim();
    const urlRegex = /^(https?|ftp|file):\/\/[^\s<>"]+$/i;
    return urlRegex.test(trimmed);
}

function isURL(text) {
    // 17-03-2024 PSS improved regex as it did not find an URL within the sentence
    const urlRegex = /(https?|ftp|file):\/\/[^\s<>"]+/gi;
    return urlRegex.test(text.trim());
}

async function isWordInUrl(word,translation) {
       // console.debug("isWordInUrl:", word)
        is_in_URL = wptf_check_for_URL(word, translation)
       // console.debug("is in URL changed:", is_in_URL)
    if (is_in_URL == true) {
           // console.debug("1336 is in url",word)
            return true
        }
    else {
       // console.debug("1336 is in url",word)
            return false
       }

        if (!word || !urlLikeSegments || !Array.isArray(urlLikeSegments)) return false;

        const lowerWord = word.toLowerCase();

        return urlLikeSegments.some(segment => {
            // Strip HTML tags like <code>...</code> if present
            const cleaned = segment.replace(/<[^>]*>/g, '').toLowerCase();
            return cleaned.includes(lowerWord);
        });
    }
function wptf_check_for_URL(word, translation) {
    if (!word || !translation) return false;

    const lowerWord = word.toLowerCase();

    // Step 1: Remove HTML tags (like <code>) to expose inner content
    const textWithoutTags = translation.replace(/<[^>]*>/g, '');

    // Step 2: Match full URLs
    const fullURLRegex = /\b(?:https?|ftp):\/\/[^\s"'<>]+/gi;

    // Step 3: Match common plugin paths (also match plugins or plugin-name)
    const partialPathRegex = /\b(?:[\w./-]*wp-content\/plugins?\/[^\s"'<>]*)/gi;

    const matches = [
        ...(textWithoutTags.match(fullURLRegex) || []),
        ...(textWithoutTags.match(partialPathRegex) || []),
    ];
   
    return matches.some(url => url.toLowerCase().includes(lowerWord));
}




//# this function determines if a text is equal for capitals or text
function isExactlyEqual(text1, text2) {
    return text1 === text2;
}

// Version 2025.05.02b - Fix inner capitalization and URL safety


function restoreCase(original, translated, locale, ignoreList = '', debug = false) {
    if (debug) console.debug("[restoreCase] Original:", original);
    if (!translated || typeof translated !== 'string') return translated;

    let trimmed = translated.trim();
    if (debug) console.debug("[restoreCase] Translated:", translated);
    if (debug) console.debug("[restoreCase] Trimmed:", trimmed);

    const ignoreArray = ignoreList.split(/\r?\n/).map(w => w.trim()).filter(Boolean);
    const ignoreSet = new Set(ignoreArray.map(w => w.toLowerCase()));
    if (debug) console.debug("[restoreCase] Ignore list:", ignoreArray);

    // === Step 1: Protect URLs ===
    const urls = [];
    trimmed = trimmed.replace(/\bhttps?:\/\/[^\s]+/gi, match => {
        urls.push(match);
        return `{{url${urls.length - 1}}}`;
    });

    // === Step 2: Protect placeholders (like %s, [%s], etc.) ===
    const placeholders = [];
    let placeholderIndex = 0;
    trimmed = trimmed.replace(/(\[%?\d*\$?[sd]\])|(%\d*\$?[sd])/gi, match => {
        const token = `__PLACEHOLDER_${placeholderIndex}__`;
        placeholders.push({ token, original: match });
        placeholderIndex++;
        return token;
    });

    // === Step 3: Capitalize sentence starts after ., !, ? ===
    trimmed = trimmed.replace(/(^|[.?!]\s+)([a-zà-ÿ])/g, (match, p1, p2) => {
        return p1 + p2.toUpperCase();
    });

    // === Step 4: Heuristic lowercase if needed ===
    const words = trimmed.split(/\b/);
    let capitalizedCount = 0, totalWords = 0;

    const updatedWords = words.map((word) => {
        if (/^\w{2,}/.test(word) &&
            !ignoreSet.has(word.toLowerCase()) &&
            !/^__PLACEHOLDER_\d+__$/.test(word)) {
            totalWords++;
            if (/^[A-ZÀ-Ý]/.test(word)) capitalizedCount++;
        }
        return word;
    });

    const majorityCapitalized = totalWords > 0 && capitalizedCount > totalWords / 2;

    if (majorityCapitalized) {
        trimmed = words.map((word, idx) => {
            if (
                /^\w{2,}/.test(word) &&
                !ignoreSet.has(word.toLowerCase()) &&
                !/^__PLACEHOLDER_\d+__$/.test(word) &&
                !/^{{url\d+}}$/.test(word)
            ) {
                // Skip if fully uppercase (likely acronym)
                if (/^[A-ZÀ-Ý0-9]{2,}$/.test(word)) return word;

                const prev = words[idx - 1] || '';
                const isAfterPunctuation = /[.?!]\s*$/.test(prev);

                // If locale is nl or nl-be, allow casing after ':' unless it's all-uppercase
                const isAfterColon = /[:：]\s*$/.test(prev);
                if (
                    isAfterColon &&
                    (locale === 'nl' || locale === 'nl-be') &&
                    /^[A-ZÀ-Ý0-9]{2,}$/.test(word)
                ) {
                    return word; // leave all-uppercase alone
                }

                if (!isAfterPunctuation) {
                    if (debug) console.debug("[restoreCase] Lowercasing inner word:", word);
                    return word.charAt(0).toLowerCase() + word.slice(1);
                }
            }
            return word;
        }).join('');
    }

    // === Step 5: Restore placeholders ===
    placeholders.forEach(({ token, original }) => {
        trimmed = trimmed.replace(token, original);
    });

    // === Step 6: Restore URLs ===
    urls.forEach((url, index) => {
        trimmed = trimmed.replace(`{{url${index}}}`, url);
    });

    return trimmed;
}
async function handlePlural1(row,translatedText) {
  //  console.debug("We handle plural 1:", row, translatedText)
    previewElem = document.querySelector(`#preview-${row} .ul-plural li:nth-of-type(1) .translation-text`);
  //  console.debug("in plural first line:", previewElem)
    previewElem.innerText = translatedText
}

async function handlePlural2() {
    console.debug("We handle plural 2:", row, translatedText)

}

async function replacePlaceholdersBeforeTranslation(text) {
    let counter = 0;
    return text.replace(/%(\d{1,2})?\$?[sdl]/gi, (match) => {
        return `__PH_${counter++}__`;
    });
}

function restorePlaceholdersAfterTranslation(text, originalText) {
    const placeholders = [...originalText.matchAll(/%(\d{1,2})?\$?[sdl]/gi)].map(m => m[0]);
    let counter = 0;
    return text.replace(/__PH_(\d+)__/g, () => {
        return placeholders[counter++] || '';
    });
}

function checkFormal(formal) {
    const locString = window.location.href;
    formal = (!locString.includes("default"));
    return formal
}

/**
 * Geeft een eenvoudige diff tussen twee strings:
 * Verschillen worden gemarkeerd met [expected|actual]
 */
function logStringDiff(expected, actual) {
    const expectedWords = expected.split(/\s+/);
    const actualWords = actual.split(/\s+/);

    const maxLen = Math.max(expectedWords.length, actualWords.length);
    const result = [];

    for (let i = 0; i < maxLen; i++) {
        const e = expectedWords[i] ?? "";
        const a = actualWords[i] ?? "";

        if (e === a) {
            result.push(e);
        } else {
            result.push(`[${e}|${a}]`);
        }
    }

    //console.debug("Diff:", result.join(" "));
}

    function extractPlaceholders(text) {
    const pattern = /%(?:\d+\$)?[sd]/g;
    return text.match(pattern) || [];
}

function countOccurrences(arr) {
    return arr.reduce((acc, val) => {
        acc[val] = (acc[val] || 0) + 1;
        return acc;
    }, {});
}

function extractPlaceholders(text) {
    const pattern = /%(?:\d+\$)?[sd]/g;
    return text.match(pattern) || [];
}

function countOccurrences(arr) {
    return arr.reduce((acc, val) => {
        acc[val] = (acc[val] || 0) + 1;
        return acc;
    }, {});
}

function checkPlaceholders(original, translation, lang = "translation", LineNo) {
    if (translation != null && translation.trim() != "" && translation != "No suggestions") {
        const origPlaceholders = extractPlaceholders(original);
        const transPlaceholders = extractPlaceholders(translation);

        const origCount = countOccurrences(origPlaceholders);
        const transCount = countOccurrences(transPlaceholders);

        const allKeys = new Set([...Object.keys(origCount), ...Object.keys(transCount)]);

        const missing = [];
        const extra = [];

        for (const key of allKeys) {
            const oCount = origCount[key] || 0;
            const tCount = transCount[key] || 0;

            if (tCount < oCount) {
                for (let i = 0; i < oCount - tCount; i++) missing.push(key);
            } else if (tCount > oCount) {
                for (let i = 0; i < tCount - oCount; i++) extra.push(key);
            }
        }

        // if (!missing.length && !extra.length) {
        //     PlaceholderLog.push({ type: "ok",   text: `[${lang}] ✓ Placeholders match.` });
        //     return true;
        // }

        if (missing.length) {
            PlaceholderLog.push({ type: "error", text: `[${lang}] ✗ Missing placeholder(s) in translation: [${missing.join(", ")}]` });
            PlaceholderLog.push({ type: "info", text: `  Original:    ${original}` });
            PlaceholderLog.push({ type: "info", text: `  Translation: ${translation}` });
        }
        if (extra.length) {
            PlaceholderLog.push({ type: "error", text: `[${lang}] ✗ Extra placeholder(s) in translation: [${extra.join(", ")}]` });
            PlaceholderLog.push({ type: "info", text: `  Original:    ${original}` });
            PlaceholderLog.push({ type: "info", text: `  Translation: ${translation}` });
        }
    }
    return false;
}
function showPlaceholderLog(position = "top-right") {
    const existing = document.getElementById("placeholder-log-panel");
    if (existing) existing.remove();

    const positionStyles = {
        "top-left": "top: 20px; left: 20px;",
        "top-right": "top: 20px; right: 20px;",
        "bottom-left": "bottom: 20px; left: 20px;",
        "bottom-right": "bottom: 20px; right: 20px;",
    };

    const posStyle = positionStyles[position] || positionStyles["top-right"];

    // Create the panel
    const panel = document.createElement("div");
    panel.id = "placeholder-log-panel";
    panel.style.cssText = `
        position: fixed;
        ${posStyle}
        width: 560px;
        height: 400px;
        border: 2px solid #1565c0;
        border-radius: 6px;
        box-shadow: 0 4px 16px rgba(0,0,0,0.25);
        z-index: 999999;
        background: white;
        display: flex;
        flex-direction: column;
        font-family: sans-serif;
    `;

    // --- Header (built as nodes, no innerHTML) ---
    const header = document.createElement("div");
    header.id = "placeholder-log-header";
    header.style.cssText = "display:flex; justify-content:space-between; align-items:center; padding:8px 12px; background:#1565c0; color:#fff; font-size:14px; font-weight:bold; cursor:move; user-select:none; border-radius:3px 3px 0 0; flex-shrink:0;";
    header.appendChild(document.createTextNode("📋 Placeholder Check Results"));

    const closeBtn = document.createElement("button");
    closeBtn.style.cssText = "background:transparent; border:1px solid #fff; color:#fff; cursor:pointer; padding:2px 8px; border-radius:3px; font-size:13px;";
    closeBtn.textContent = "✕ Close";
    header.appendChild(closeBtn);

    // --- Body container ---
    const body = document.createElement("div");
    body.style.cssText = "overflow-y:auto; flex:1; padding:4px 0;";

    // --- Rows (per entry a node, text via textContent) ---
    if (PlaceholderLog.length > 0) {
        PlaceholderLog.forEach(entry => {
            const color =
                entry.type === "ok" ? "#2e7d32" :
                    entry.type === "error" ? "#c62828" : "#555";

            const rowDiv = document.createElement("div");
            rowDiv.style.cssText = `padding:4px 6px; font-family:monospace; font-size:13px; color:${color}; border-bottom:1px solid #eee; white-space:pre;`;
            rowDiv.textContent = entry.text;
            body.appendChild(rowDiv);
        });
    } else {
        const empty = document.createElement("div");
        empty.style.cssText = "padding:10px; color:#888;";
        empty.textContent = "No entries logged.";
        body.appendChild(empty);
    }

    panel.append(header, body);
    document.body.appendChild(panel);

    // Close button — use the node directly, no querySelector needed
    closeBtn.addEventListener("click", () => panel.remove());

    // Drag support — header is already a variable
    let isDragging = false, startX, startY, origLeft, origTop;

    header.addEventListener("mousedown", (e) => {
        isDragging = true;
        startX = e.clientX;
        startY = e.clientY;
        const rect = panel.getBoundingClientRect();
        origLeft = rect.left;
        origTop = rect.top;
        panel.style.right = "auto";
        panel.style.bottom = "auto";
    });

    document.addEventListener("mousemove", (e) => {
        if (!isDragging) return;
        panel.style.left = (origLeft + e.clientX - startX) + "px";
        panel.style.top = (origTop + e.clientY - startY) + "px";
    });

    document.addEventListener("mouseup", () => { isDragging = false; });
}
function pruneGlossary(openAiGloss, originalPreProcessed, original) {
    const isArrayFormat = Array.isArray(openAiGloss);

    // STEP 1: NORMALIZE INPUT
    let entries = [];

    if (isArrayFormat) {
        entries = openAiGloss.map(([k, v]) => ({
            source: String(k).toLowerCase(),
            rawSource: String(k),
            target: String(v),
            rawTarget: String(v)
        }));
    } else {
        const entryRegex = /"([^"]*?)"\s*->\s*"([^"]*?)"/g;
        let match;
        while ((match = entryRegex.exec(openAiGloss || "")) !== null) {
            const rawSource = match[1];
            const rawTarget = match[2];
            entries.push({
                source: rawSource.trim().toLowerCase(),
                rawSource: rawSource,
                target: rawTarget.trim(),
                rawTarget: rawTarget
            });
        }
    }

    // Sort longest phrases first so "block patterns" matches before "block"
    entries.sort((a, b) => b.source.length - a.source.length);

    const text = (originalPreProcessed || "").toLowerCase();

    const escapeRegExp = (str) =>
        str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const matchesText = (key) => {
        if (key.includes(' ')) {
            return text.toLowerCase().includes(key.toLowerCase());
        }
        return new RegExp(`\\b${escapeRegExp(key)}\\b`, 'i').test(text);
    };

    // STEP 2: FIND MATCHES
    const result = [];
    const matchedKeys = new Set();

    for (const entry of entries) {
        if (matchesText(entry.source) && !matchedKeys.has(entry.source)) {
            result.push(entry);
            matchedKeys.add(entry.source);
        }
    }

    // STEP 3: ONLY IF NEEDED → DOM
    let domMap = new Map();

    if (original) {
        const container =
            original?.getElementsByClassName?.("source-string__singular")?.[0]
            || new DOMParser().parseFromString(original || "", "text/html");

        const nodes = container?.querySelectorAll?.(".glossary-word") || [];

        nodes.forEach(node => {
            const key = node.textContent.trim().toLowerCase();
            const raw = node.getAttribute("data-translations");
            if (!raw) return;
            try {
                const data = JSON.parse(raw.replace(/&quot;/g, '"'));
                const translation = data?.[0]?.translation;
                if (translation) domMap.set(key, translation);
            } catch (e) {}
        });
    }

    // STEP 4: ADD MISSING FROM DOM
    for (const [key, value] of domMap.entries()) {
        if (matchedKeys.has(key)) continue;
        if (matchesText(key)) {
            result.push({ source: key, rawSource: key, target: value, rawTarget: value });
        } else {
            console.debug(`[DOM SKIP - NOT IN TEXT] ${key}`);
        }
    }

    // STEP 5: RETURN SAME FORMAT
    if (isArrayFormat) {
        return result.flatMap(e => {
            if (!e.rawTarget.includes("/")) return [[e.rawSource, e.rawTarget]];
            return e.rawTarget.split("/").map(v => [e.rawSource, v.trim()]);
        });
    }

    return result
        .flatMap(e => {
            if (!e.rawTarget.includes("/")) return [`"${e.rawSource}" -> "${e.rawTarget}"`];
            return e.rawTarget.split("/").map(v => `"${e.rawSource}" -> "${v.trim()}"`);
        })
        .join(", ");
}
function decodeEntities(str) {
    if (typeof str !== "string" || str.indexOf("&") === -1) return str;
    const named = {
        "&nbsp;": "\u00A0",
        "&amp;": "&",
        "&lt;": "<",
        "&gt;": ">",
        "&quot;": '"',
        "&#39;": "'",
        "&apos;": "'",
        "&eacute;": "é",
        "&egrave;": "è",
        "&euml;": "ë",
        "&iuml;": "ï",
        "&ouml;": "ö",
        "&uuml;": "ü",
        "&hellip;": "\u2026"
    };
    return str
        // named entities
        .replace(/&[a-z]+;/gi, m => named[m] ?? m)
        // numerieke entities: &#123; en &#x1F;
        .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(parseInt(n, 10)))
        .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}