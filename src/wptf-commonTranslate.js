/**
 * This file includes all functions for translating commonly used
 */
var currWindow = "";
//document.addEventListener('DOMContentLoaded', setupEvents);
// This array is used to replace wrong words in translation
// PSS version 12-05-2021
let replaceVerb = [];
// This array is used to replace verbs before translation
// It is also used to force google to translate informal
// This is done by replacing the formal word for a informal word
let replacePreVerb = [];
// 06-05-2021 PSS These vars can probably removed after testing
//let youPlaceholderMap = {}; // Will store mapping like { __YOU_0__: "you", __YOUR_0__: "your" }
const placeholderTagMap = {};  
let originalReplaceCounter = 0;
let placeholderMap = {}

function getCallerDetails() {
    const error = new Error();
    const stack = error.stack.split('\n').map(line => line.trim());

    // Make sure there are enough lines in the stack trace
    if (stack.length >= 4) {
        // The 3rd line (index 3) usually contains the calling function information
        const callerLine = stack[3];

        // Patterns to match stack traces with or without function names
        const match = callerLine.match(/at (.+?) \((.+):(\d+):(\d+)\)/) ||
            callerLine.match(/at (.+):(\d+):(\d+)/);

        if (match) {
            const functionName = match[1] || 'Anonymous function';
            const fileName = match[2] || 'Unknown file';
            const lineNumber = match[3] || 'Unknown line';
            return `Caller: ${functionName}, File: ${fileName}, Line: ${lineNumber}`;
        }
    }

    return 'Unknown caller';
}


// Count words in a given string
function countWords(str) {
    const arr = str.split(' ');
    return arr.filter(word => word !== '').length;
}

function setPreTranslationReplace(preTranslationReplace) {
    replacePreVerb = [];
    if (preTranslationReplace != undefined) {
        let lines = preTranslationReplace.split("\n");
        lines.forEach(function (item) {
            // Handle blank lines
            if (item != "") {
                replacePreVerb.push(item.split(","));
            }
        });
    }
}


function setPostTranslationReplace(postTranslationReplace, formal) {
    // PSS 21-07-2022 Currently when using formal, the translation is still default #225
    //console.debug("in setpost:",postTranslationReplace)
    
    replaceVerb = [];
    if (postTranslationReplace != undefined) {
        let lines = postTranslationReplace.split("\n");
        lines.forEach(function (item) {
            // Handle blank lines
            if (item != "") {
                if (formal) {
                    item = item.replace(/^##form:/, '')
                }
                else {
                    item = item.replace(/^##def:/, '')
                }
                if (item.startsWith("##") == false) {
                    replaceVerb.push(item.split(","));
                }
            }
        });
        return replaceVerb
    }
}


 

// Stores used to restore the originals after translation.
// placeholderMap and spaceMap are assumed to be declared elsewhere in your file, as before.
let codeStore = [];      // codevar1 -> codeStore[0], codevar2 -> codeStore[1], ...
let linkStore = [];      // linkvar1 / XXX1 / {linkvar1} -> linkStore[0], ...
let specialCharMap = {}; // "special_var1" -> original character(s), "YYY1" -> ...

// Placeholder regex shared by lingvanex, groq, Ollama and LMstudio
                                 /%(\d+\$?)?[a-z]|&#\d{1,4};|&#x[\da-fA-F]{1,4};|&\w{2,6};|%\w+%/gi;
const INLINE_PLACEHOLDER_REGEX = /%(\d{1,2})?\$?[sdl]{1}|&#\d{1,4};|&#x\d{1,4};|&\w{2,6};|%\w*%/gi;

// Replaces every match in one pass, so each match is replaced exactly where it was found.
// makeToken(n) builds the token for the n-th match (n starts at 0).
// store(token, match, n) is optional and lets you keep the original for restoring later.
function replaceWithTokens(text, regex, makeToken, store) {
    const re = regex.global ? regex : new RegExp(regex.source, regex.flags + "g");
    let n = 0;
    return text.replace(re, (match) => {
        const token = makeToken(n);
        if (store) store(token, match, n);
        n++;
        return token;
    });
}

async function preProcessOriginal(original, preverbs, translator) {
    //console.debug("translator:", translator);

    // 1. Protect <code>...</code> blocks once, before the preverbs are applied
    codeStore = [];
    original = replaceWithTokens(original, codeRegex, (n) => `codevar${n + 1}`,
        (token, match) => codeStore.push(match));

    // 2. Apply the preverbs, otherwise the APIs will not translate the text
    //    because of the presence of the formal words
    for (let i = 0; i < preverbs.length; i++) {
        const [search, replacement] = preverbs[i];
        if (!isProtected(original, search)) {
            if (search.startsWith("#remove")) {
                original = removeWord(original, replacement);
            }
            original = original.replaceAll(search, replacement);
        }
    }

    // 3. openRouter: protect links before the special characters are replaced
    if (translator === "openRouter") {
        linkStore = [];
        original = replaceWithTokens(original, linkRegex, (n) => `linkvar${n + 1}`,
            (token, match) => linkStore.push(match));
            //console.debug("preProcessOriginal openRouter after link protection:", original)
    }

    // 4. Shared step: special characters for every translator NOT in this list
    const noSpecialChar = ["lingvanex", "LMstudio", "NLPCLoud", "google", "Ollama", "openRouter"];
    if (!noSpecialChar.includes(translator)) {
        // Start with 1, otherwise translation APIs alter the zero value
        specialCharMap = {};
        original = replaceWithTokens(original, specialChar, (n) => `<x id="special_var${n + 1}"/>`,
            (token, match, n) => { specialCharMap[`special_var${n + 1}`] = match; });
    }

    // 5. Translator-specific step: exactly one case runs
    switch (translator) {
        case "alibaba":
            // No preprocessing needed
            break;
        case "cerebras":
            // Links already protected in step 3
            break;
        case "claude":
            // No preprocessing needed
            break;
        case "Kimi":
            // No preprocessing needed
            break;
        case "openRouter":
            // Links already protected in step 3
            break;

        case "google":
            original = replaceWithTokens(original, placeHolderRegex, (n) => `[${n}]`);
            break;

        case "NLPCLoud":
            // Start with 1, otherwise translation APIs alter the zero value
            specialCharMap = {};
            original = replaceWithTokens(original, specialChar, (n) => `YYY${n + 1}`,
                (token, match) => { specialCharMap[token] = match; });

            linkStore = [];
            original = replaceWithTokens(original, linkRegex, (n) => `XXX${n + 1}`,
                (token, match) => linkStore.push(match));
            break;

        case "deepl":
            // DeepL removes line feeds and tabs, so protect them
            original = original.replace(/\r\n|\n|\r/g, "<x>mylinefeed</x>");
            original = original.replaceAll("\t", "<x>mytb</x>");

            placeholderMap = {};
            original = replaceWithTokens(original, placeHolderRegex, (n) => `<x id="var${n}"/>`,
                (token, match) => { placeholderMap[token] = match; });

            // Markup containing & and ; makes the translation fail
            original = replaceWithTokens(original, markupRegex, (n) => `{mymark_var${n + 1}}`);
            break;
        case "meta":
            // No preprocessing needed
            break;

        case "microsoft":
            // No preprocessing needed
            break;

        case "lingvanex":
            break;
        case "groq":
            placeholderMap = {};
            original = replaceWithTokens(original, INLINE_PLACEHOLDER_REGEX, (n) => `<x id="var${n}"/>`,
                (token, match) => { placeholderMap[token] = match; });
            break;

        case "Ollama":
            placeholderMap = {};
            original = replaceWithTokens(original, INLINE_PLACEHOLDER_REGEX, (n) => `<x id="var${n}"/>`,
                (token, match) => { placeholderMap[token] = match; });

            linkStore = [];
            original = replaceWithTokens(original, linkRegex, (n) => `linkvar${n + 1}`,
                (token, match) => linkStore.push(match));

            // Markup containing & and ; makes the translation fail
            original = replaceWithTokens(original, markupRegex, (n) => `{mymark_var${n + 1}}`);
            break;

        case "LMstudio": {
            // Markup containing & and ; makes the translation fail
            original = replaceWithTokens(original, markupRegex, (n) => `{myymark_var${n + 1}}`);

            linkStore = [];
            original = replaceWithTokens(original, linkRegex, (n) => `{linkvar${n + 1}}`,
                (token, match) => linkStore.push(match));

            placeholderMap = {};
            original = replaceWithTokens(original, INLINE_PLACEHOLDER_REGEX, (n) => `[[mVar_${n + 1}]]`,
                (token, match) => { placeholderMap[token] = match; });

            // LMstudio removes line feeds and tabs, so protect them
            original = original.replace(/\r\n|\n|\r|\t/g,
                (match) => (match === "\t" ? "mytab" : "<code>placeholder1</code>"));

            const result = replaceMultiSpaces(original);
            original = result.original; // now contains the [[Space_X]] placeholders
            spaceMap = result.spaceMap;
            break;
        }

        case "OpenAI":
            original = replaceWithTokens(original, placeHolderRegex, (n) => `{var ${n + 1}}`);
            original = original.replaceAll(".{", ". {");
            break;

        default:
            console.warn(`preProcessOriginal: unknown translator "${translator}"`);
    }
    //console.debug("reProcessOriginal after processing:", original)
    return original;
}
function startsWithCapital(word) {
    return /[A-Z]/.test(word.charAt(0))
}


function replaceWord(str, target, replacement) {
   
    if (typeof replacement != 'undefined') {
        // Escape special characters in the target word to prevent regex issues
        const escapedTarget = target.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');

        // Adjusted regex to match even when the target has no spaces around it
        const regex = new RegExp(`\\b${escapedTarget}\\b|${escapedTarget}`, 'g');

        // Replace occurrences with the replacement word

        if (replacement.length != 0) {
            return str.replace(regex, replacement);
        }
        else {
            return str
        }
    }
    else {
        return str
    }
}
//# this function processes the translation after it has been received
function escapeRegex(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); // escapes all regex metacharacters
}

function postProcessTranslation(original, translatedText, replaceVerb, originalPreProcessed, translator, convertToLower, spellCheckIgnore, locale, replLog, mycontext="") {
    if (!replLog) replLog = []
    var pos;
    var index = 0;
    var foundIgnore;
    let formal = checkFormal(false);
    const verbMap = Object.fromEntries(replaceVerb.map(v => [v[0], v[1]]));
    const verbRegex = new RegExp(replaceVerb.map(v => escapeRegex(v[0])).join('|'), 'g');
    const traceDash = (stap, txt) => {
        if (txt && !txt.includes("\u2014")) console.warn("— VERDWENEN na:", stap, JSON.stringify(txt));
    };
    if (toBoolean(DebugMode)) {
        console.debug("postProc original: ", original);
        console.debug("postProc translatedText :",translatedText);
       // console.debug("postProc replaceVerb :", replaceVerb);
        console.debug("postProc originalPreProcessed :", originalPreProcessed);
       // console.debug("postProc spellCheckIgnore :", spellCheckIgnore);
        console.debug("postProc translator :", translator);
       // console.debug("postProc Formal: ",formal)
    }
    // if we have reasoning models then we need to remove the <think> tags and the content between them, because that is not part of the translation but only for reasoning
    translatedText= translatedText
   .replace(/<think>[\s\S]*?<\/think>\s*/gi, '')
        .trim();

    if (originalPreProcessed != "") {
        translatedText = processPlaceholderSpaces(originalPreProcessed, translatedText);
    }
    else {
        translatedText = translatedText 
    }
    if (toBoolean(DebugMode)) console.debug("postProcessTranslation after processPlaceholderSpaces" ,translatedText);


    // 09-05-2021 PSS fixed issue  #67 a problem where Google adds two blanks within the placeholder
    translatedText = translatedText.replaceAll("  ]", "]");
    // This section replaces the placeholders so they become html entities
    if (translator == "google") {
        
        const matches = original.matchAll(placeHolderRegex);
        if (matches != null) {
          let index = 0;
          for (const match of matches) {
             translatedText = translatedText.replaceAll(`[${index}]`, match[0]);  // <-- match[0] ipv match
            index++;
          }
        }
        //console.debug("we are in google post process after replacing", "'"+ translatedText + "'")
        //translatedText =  restorePlaceholdersAfterTranslation(translatedText, original)
    }
    else if (translator == "lingvanex" || translator == 'meta') {
        // We need to put back the %s etc
        // Vervang elk token terug door zijn originele waarde
        for (const [token, originalValue] of Object.entries(placeholderMap)) {
            const regex = new RegExp(escapeRegExp(token), "g"); // globale match
            translatedText = translatedText.replace(regex, originalValue);

        }
       // const matches = original.matchAll(placeHolderRegex);
       // if (matches != null) {
          //  let index = 0;
          //  for (const match of matches) {
            //    translatedText = translatedText.replaceAll(`<x id="var${index}"/>`, match[0]);  // <-- match[0] ipv match
             //   index++;
            //}
       // }
    }
    else if (translator == "groq" || translator == "cerebras") {
        //console.debug("we are in groq post process before replacing placeholders:", translatedText)
       // for (const [token, originalValue] of Object.entries(placeholderMap)) {
       //     translatedText = translatedText.replaceAll(token, originalValue);
       // }
        
        // placeholderRegex is defined in functions.js
        const matches = original.matchAll(placeHolderRegex);
        if (matches != null) {
            let index = 0;
            for (const match of matches) {
                translatedText = translatedText.replaceAll(`<x id="var${index}"/>`, match[0]);  // <-- match[0] ipv match
                index++;
            }
        }
        //console.debug("we are in groq post process after replacing placeholders:", translatedText)
    }

    else if (translator == "Ollama") {
        //console.debug("we are in Ollama post process before replacing placeholders:", translatedText)
        
        // We need to put back the %s etc
        for (const token in placeholderMap) {
            const originalValue = placeholderMap[token];
            // Make token safe for regex use
            const escapedToken = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            // Replace all occurrences in translatedText
            translatedText = translatedText.replace(new RegExp(escapedToken, 'g'), originalValue);
        }

        const markers = [
            { marker: "__TAB__", replacement: "\t" },
            { marker: "__CRLF__", replacement: "\r\n" },
            { marker: "__LF__", replacement: "\n" }
        ];

        markers.forEach(({ marker, replacement }) => {
            if (originalPreProcessed.includes(marker)) {
                // Restore the marker to real character
                translatedText = translatedText.replace(new RegExp(marker, "g"), replacement);
            } else {
                // Remove marker even if attached to other characters
                translatedText = translatedText.replace(new RegExp(marker + "(?=\\S|$)", "g"), "");
            }
        });
        // Controleer of het originele tekst eindigt met newline
       // const hasTrailingNewline = /\r?\n$/.test(original);

        translatedText = normalizeExtraNewlines(original, translatedText)
        translatedText = removeTrailingNewline(translatedText)

        const linkmatches = original.match(linkRegex);
        //console.debug("linkmatches:",linkmatches)
        if (linkmatches != null) {
            index = 1;
            for (const match of linkmatches) {
                translatedText = translatedText.replace(`linkvar${index}`, match);
                index++;
            }
        }
        const markupmatches = original.match(markupRegex);
        index = 1;
        if (markupmatches != null) {
            for (const markupmatch of markupmatches) {
                translatedText = translatedText.replace(`{mymark_var${index}}`, markupmatch);
                index++;
            }
        }
          const ollamamatches = original.matchAll(placeHolderRegex);
        if (ollamamatches != null) {
            let index = 0;
            for (const match of ollamamatches) {
                translatedText = translatedText.replaceAll(`<x id="var${index}"/>`, match[0]);  // <-- match[0] ipv match
                translatedText = translatedText.replaceAll(`<x id="var${index}">`, match[0]);  // <-- match[0] ipv match
                index++;
            }
        }
    }
    else if (translator == "deepl") {
        for (const token in placeholderMap) {
            const originalValue = placeholderMap[token];

            // Make token safe for regex use
            const escapedToken = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

            // Replace all occurrences in translatedText
            translatedText = translatedText.replace(new RegExp(escapedToken, 'g'), originalValue);
        }
        //console.debug("translated after replacing placeholders for deepl:", translatedText)
        // We need to replace & and ; before sending the string to DeepL, because DeepL does not hanle them but crashes
        const markupmatches = original.match(markupRegex);
        index = 1;
        if (markupmatches != null) {
            for (const markupmatch of markupmatches) {
                translatedText = translatedText.replace(`{mymark_var${index}}`, markupmatch);
                index++;
            }
        }

        // Deepl does remove crlf so we need to replace them after sending them to the API
        translatedText = translatedText.replaceAll("<x>mylinefeed</x>", "\n");
        // translatedText = translatedText.replaceAll("<x>mylinefeed</x>", "\n");
        // Deepl does remove tabs so we need to replace them after sending them to the API
        translatedText = translatedText.replaceAll("<x>mytb</x>", "\t");
        translatedText = translatedText.replaceAll("<x>semicolon</x>", ";");
        translatedText = translatedText.replaceAll(" &gt; ", " > ");
        translatedText = translatedText.replaceAll(" &gt", " >");
        const linkmatches = original.match(linkRegex);

        if (linkmatches != null) {
            index = 1;
            for (const match of linkmatches) {
                translatedText = translatedText.replace(`{linkvar${index}}`, match);
                index++;
            }
        }
        
        const matches = original.matchAll(placeHolderRegex);
        if (matches != null) {
          let index = 0;
          for (const match of matches) {
             translatedText = translatedText.replaceAll(`<x id="var${index}"/>`, match[0]);  // <-- match[0] ipv match
            index++;
          }
        }
        //console.debug("postProcess translated after replacing placeholders for deepl:", translatedText) 
    }
    else if (translator == "gemini") {
        let previewNewText = translatedText
        
    }
    else if (translator  == "LMstudio") {
        // We need to replace & back \
        // We need to restore multiple spaces first
        translatedText = restoreMultiSpaces(translatedText, spaceMap);
        
        //console.debug("we are in LMstudio:",translatedText)
        const markupmatches = original.match(markupRegex);
        index = 1;
        if (markupmatches != null) {
            for (const markupmatch of markupmatches) {
                translatedText = translatedText.replace(`{myymark_var${index}}`, markupmatch);
                index++;
            }
        }
        //console.debug("translated before replacing tabs chars LMstudio:", translatedText)
        translatedText = translatedText.replace(/__\[mytab\d+\]__/g, '\t');
        translatedText = translatedText.replace(/<code>placeholder\d+<\/code>/g, '\n');
        translatedText = translatedText.replace(/<mytab\d+>/g, '\t');
         translatedText = translatedText.replaceAll("mytab", "\t");
        //  translatedText = translatedText.replace(/<mylinefeed\d+>/g, '\n');
        const linkmatches = original.match(linkRegex);

        if (linkmatches != null) {
            index = 1;
            for (const match of linkmatches) {
                translatedText = translatedText.replace(`{linkvar${index}}`, match);
                index++;
            }
        }
        // placeholderMap = { token: origineleWaarde }
        translatedText = restorePlaceholders(translatedText, placeholderMap)
      
    }
    
    else if (translator == "NLPCLoud") {
       
       let charmatches = original.matchAll(specialChar);
        if (charmatches != null) {
            let index = 1;
            for (const charmatch of charmatches) {
                // Put back the original matched value
                translatedNewText = translatedNewText.replace(
                    `YYY${index}`,
                    charmatch
                );
                index++;
            }
        }
        const linkmatches = original.match(linkRegex);

        if (linkmatches != null) {
            index = 1;
            for (const match of linkmatches) {
                translatedNewText = translatedNewText.replace(`XXX${index}`, match);
                index++;
            }
        }
    }
    else if (translator == "OpenAI") {
        
        // 06-07-2023 PSS fix for issue #301 translation by OpenAI of text within the link

        if (translatedText.endsWith(".") == true) {
            if (original.endsWith(".") != true) {
                translatedText = translatedText.substring(0, translatedText.length - 1)
            }
        }
        // placeholderRegex is defined in functions.js
        var matches = original.matchAll(placeHolderRegex);
        if (matches != null) {
            let index = 0;
            for (const match of matches) {
                translatedText = translatedText.replaceAll(`<x id="var${index}"/>`, match[0]);  // <-- match[0] ipv match
                index++;
            }
        }
        matches = original.matchAll(placeHolderRegex);
        if (matches != null) {
            let index = 1;
            for (const match of matches) {
                translatedText = translatedText.replaceAll(`{var ${index}}`, match[0]);  // <-- match[0] ipv match
                //translatedText = translatedText.replaceAll(`<x id="var${index}"/>`, match[0]);  // <-- match[0] ipv match
                index++;
            }
        }
        // OpenAI adds sometimes a "'" due to the placeholder at te beginning of the line like '<x>1</x>'
        // So we need to remove the "'"
        if (translatedText.startsWith("'") == true) {
            if (original.startsWith("'") != true) {
                translatedText = translatedText.substring(1, translatedText.length)
            }
        }
        if (translatedText.endsWith("'") == true) {
            if (original.endsWith("'") != true) {
                translatedText = translatedText.substring(0, translatedText.length - 1)
            }
        }
        
        if (translatedText.startsWith('"') == true) {
            if (original.startsWith('"') != true) {
                translatedText = translatedText.substring(1, translatedText.length)
            }
        }
        if (translatedText.endsWith('"') == true) {
            if (original.endsWith('"') != true) {
                translatedText = translatedText.substring(0, translatedText.length - 1)
            }
        }
        if (translatedText.startsWith("'") == true && translatedText.endsWith('"') == true) {
            if (original.startsWith("'") != true && original.endsWith('"') != true)
                translatedText = translatedText.substring(1, translatedText.length)
                translatedText = translatedText.substring(0, translatedText.length - 1)
        }
    }
    if (toBoolean(DebugMode)) console.debug("before tag check:", translatedText);
    // check if there is a blank after the tag 
    pos = translatedText.indexOf("</a>");
    found = translatedText.substring(pos, pos + 5);
    if (found.substr(found.length - 1) != " ") {
        if (found.substr(found.length - 1) != "." && found.substr(found.length - 1) != "<" && found.length == 5) {
            translatedText = translatedText.replace("</a>", "</a> ");
        }
    }
    // check if there is a blank between end tag ">" and "." as Google ads that automatically
    // fix for issue #254
    pos = translatedText.indexOf("> .");
    if (pos != -1) {
        translatedText = translatedText.replace("> .", ">");
    }
    if (locale == "nl" || locale == "nl-be") {
         // reordering of the sentence
        if (toBoolean(Rearrange_Sentences)) {
            const beforeRearrange = translatedText;
            translatedText = fixUILabelSmart(translatedText, maxWords = 6);
          if (translatedText !== beforeRearrange) {
             replLog.push([beforeRearrange, translatedText]);
         }
        }
     }

    // for short sentences sometimes the Capital is not removed starting from the first one, so correct that if param is set
    //console.debug("Before replacement:", translatedText)
    if (toBoolean(DebugMode)) console.debug("before replacement 706:", translatedText);
    if (convertToLower == true) {
        //console.debug("conversion lowercase is on:",translatedText)
        translatedText = convert_lower(translatedText, spellCheckIgnore);
        // if the uppercase verbs are set to lower we need to reprocess the sentences otherwise you need to add uppercase variants as well!!

        // Build the ignore lookup once, from the newline-separated spellCheckIgnore text
        const ignoreWords = new Set(
            (spellCheckIgnore || '')
                .split(/\r?\n/)
                .map(w => w.trim().toLowerCase())
                .filter(w => w.length > 0)
        );

        // Shared replace callback: same casing rules for both sub-paths
        const makeReplacer = (replacement) => (match, offset, fullString) => {
            // Determine sentence position
            const before = fullString.slice(0, offset);
            const isSentenceStart =
                /^\s*$/.test(before) ||
                /[.?!]\s*$/.test(before) ||
                /[.?!]\s*\(\s*$/.test(before);

            // At sentence start, a word that already begins with a capital
            // is legitimately capitalized -> leave it untouched
            const startsWithCapital =
                match.charAt(0) !== match.charAt(0).toLowerCase();
            if (isSentenceStart && startsWithCapital) {
                return match;
            }

            // Normalize replacement to lowercase-first, regardless of how it's stored in the list
            const rep = typeof replacement === 'string' && replacement.length > 0
                ? replacement.charAt(0).toLowerCase() + replacement.slice(1)
                : replacement;

            return isSentenceStart
                ? rep.charAt(0).toUpperCase() + rep.slice(1)
                : rep;
        };

        for (let i = 0; i < replaceVerb.length; i++) {
            // 30-12-2021 PSS need to improve this, because Deepl does not accept '#' so for now allow to replace it

            if (replaceVerb[i][1] != '#' && replaceVerb[i][1] != '&') {
                // PSS solution for issue #291
                replaceVerb[i][0] = replaceVerb[i][0].replaceAll("&#44;", ",")
                const searchWord = replaceVerb[i][0];
                const replacement = replaceVerb[i][1];

                // Skip if inside URL or in the ignore list
                //let inUrl = CheckUrl(translatedText, searchWord);
                let inUrl = isProtected(translatedText, searchWord);
                let inIgnore = ignoreWords.has(searchWord.toLowerCase());

                if (!inUrl && !inIgnore) {
                    const wordRegex = buildWordRegex(searchWord);

                    const beforeReplace = translatedText;
                    translatedText = translatedText.replace(wordRegex, makeReplacer(replacement));

                    if (replLog && translatedText !== beforeReplace) {
                        replLog.push([searchWord, replacement]);
                    }
                }
            }
            else {
                // PSS solution for issue #291
                const searchWord = replaceVerb[i][0];
                const replacement = replaceVerb[i][1];

                // Skip if inside URL or in the ignore list
                //let inUrl = isInsideButtonOrUrl(translatedText, searchWord);
                let inUrl = isProtected(translatedText, searchWord);
                let inIgnore = ignoreWords.has(searchWord.toLowerCase());

                if (!inUrl && !inIgnore) {
                    const wordRegex = buildWordRegex(searchWord);

                    const beforeReplace = translatedText;
                    translatedText = translatedText.replace(wordRegex, makeReplacer(replacement));

                    if (replLog && translatedText !== beforeReplace) {
                        replLog.push([searchWord, replacement]);
                    }
                    // translatedText = correctSentence(translatedText, spellCheckIgnore);
                }
            }
        }
    }
    else {

        // we need to check if the word from the sentence is present in the ignorelist with capital, and the word does not have a capital

        // console.debug("ConvertoLower !=true we need to check the ignore list if the word is in the list")
        //console.debug("checkurl before:",translatedText)

        // Build the ignore lookup once, from the newline-separated spellCheckIgnore text
        const ignoreWords = new Set(
            (spellCheckIgnore || '')
                .split(/\r?\n/)             // handles both \n and \r\n line endings
                .map(w => w.trim().toLowerCase())
                .filter(w => w.length > 0)  // skip empty lines
        );
        if ((mycontext || '').trim().toLowerCase() !== 'short day name' && (mycontext || '').trim().toLowerCase() !== 'month name') {

            for (let i = 0; i < replaceVerb.length; i++) {
                const searchWord = replaceVerb[i][0];
                const replacement = replaceVerb[i][1];

                //let inUrl = isInsideButtonOrUrl(translatedText, searchWord);
                let inUrl = isProtected(translatedText, searchWord);
                let inIgnore = ignoreWords.has(searchWord.toLowerCase());

                if (!inUrl && !inIgnore) {
                    const wordRegex = buildWordRegex(searchWord);

                    // Remember the text so we can detect if this entry changed anything
                    const beforeReplace = translatedText;

                    translatedText = translatedText.replace(wordRegex, (match, offset, fullString) => {
                        // Normalize replacement to lowercase-first, regardless of how it's stored in the list
                        const rep = typeof replacement === 'string' && replacement.length > 0
                            ? replacement.charAt(0).toLowerCase() + replacement.slice(1)
                            : replacement;

                        // Determine sentence position
                        const before = fullString.slice(0, offset);
                        const isSentenceStart =
                            /^\s*$/.test(before) ||
                            /[.?!]\s*$/.test(before) ||
                            /[.?!]\s*\(\s*$/.test(before);

                        return isSentenceStart
                            ? rep.charAt(0).toUpperCase() + rep.slice(1)
                            : rep;
                    });

                    // Register this replacement in the log (if a collector was passed in)
                    if (replLog && translatedText !== beforeReplace) {
                        replLog.push([searchWord, replacement]);
                    }
                }
            }
        }
        else {
          //  console.debug("we have a context for:", translatedText, locale)
            if (locale == 'nl' || locale == 'nl-be'){
                translatedText = translatedText.toLowerCase()
            }
        }
    }
  if (toBoolean(DebugMode)) console.debug("After replacement 830:", translatedText);

    //console.debug("After replacement:", translatedText)
    //console.debug("replLog:", replLog)
    // check if a sentence has ": " and check if next letter is uppercase
    // maybe more locales need to be added here, but for now only Dutch speaking locales have this grammar rule
    if (locale == "nl" || locale == "nl-be") {
        pos = translatedText.indexOf(": ");
        let positionOfFirstBlank = findFirstBlankAfter(translatedText, pos + 2);
        if (positionOfFirstBlank !== -1) {
            if (typeof spellCheckIgnore != 'undefined') {
                lines = spellCheckIgnore.split("\n");
            }
            // we need the complete word to check if it is in the ignore list before setting it to lowercase
            let checkword = translatedText.substr(pos + 2, positionOfFirstBlank - (pos + 2))
            if (lines.indexOf(checkword) != -1) {
                foundIgnore = true
            }
            else {
                foundIgnore = false
            }
        } else {
            foundIgnore = false;
        }

        if (pos != -1) {
            // if we find the semicolon, then determine next char after the blank, and check if the word after semicolon is not all capitals
            let allUpper = false;
            upper = translatedText.substr(pos + 2, 2).toUpperCase();
            if ((translatedText.substr(pos + 2, 2) == upper) == true) {
                allUpper = true;
            }
            let mychar = translatedText.substr(pos + 2, 1)
            if (allUpper != true && foundIgnore == false) {
                translatedText = translatedText.substring(0, pos + 2) + mychar.toLowerCase() + translatedText.substring(pos + 3);
            }
        }
    }

    if (locale == "nl" || locale == "nl-be") {
        pos = translatedText.indexOf("; ");
        if (pos != -1) {
            // if we find the semicolon, then determine next char after the blank
            let mychar = translatedText.substr(pos + 2, 1)
            translatedText = translatedText.substring(0, pos + 2) + mychar.toLowerCase() + translatedText.substring(pos + 3);
        }
    }
    
    // We need to put back the links present within the original
    const linkmatches = original.match(linkRegex);
    
    if (linkmatches != null) {
        translatedText = translatedText.replace(/\{?linkvar(\d+)\}?/gi, (token, n) => {
            return linkmatches[parseInt(n, 10) - 1] ?? token;
        });
    }
    if (toBoolean(DebugMode)) console.debug("postProcessTranslation before check_start_end", translatedText);
    // we need to put back the code variables present within the original   
     const codematches = original.match(codeRegex);

    if (codematches != null) {
       let index = 1;
       for (const match of codematches) {
            translatedText = translatedText.replace(`codevar${index}`, match);
            index++;
         }
    }
    // check if the returned translation does have the same start/ending as the original
    let previewNewText = translatedText
    //result = check_start_end(translatedText, previewNewText, 0, "", original, "", 0);
    //translatedText = result.translatedText;
     if (toBoolean(DebugMode)) console.debug("postProcessTranslation after check_start_end" ,translatedText);
    //console.debug("before enforceAllCaps:", translatedText)
    
    translatedNewText = enforceAllCaps(original, translatedText)
    
    //console.debug("after enforceAllCaps:", translatedNewText)
    // we need to put back the special chars like #, \n, \t etc mostly for Deepl
    translatedNewText = replace_mVar(original, translatedNewText, specialChar)
   
    // PSS 05-02-2026 modified the replace_special_var to handle all html tags properly
    
     if (toBoolean(DebugMode)) console.debug("postProcessTranslation before specialvar" ,translatedNewText);
     translatedNewText = replace_special_var(original, translatedNewText, specialChar)
     if (toBoolean(DebugMode)) console.debug("postProcessTranslation after specialvar" ,translatedNewText);
     let processedText = translatedNewText;
     // This function below restores the placeholders for Deepl and Google so also __[mVar_1__]
     translatedNewText = restorePlaceholders(processedText, placeholderMap);

    //We need to check if the original sentence starts with uppercase and if so, we need to correct the translated sentence to start with uppercase as well, but only if the first word is not in the ignore list
    let originalUpperCase = isStartsWithUpperCase(original)
    //console.debug("originalUpperCase:", originalUpperCase)
    //console.debug("before correct sentence:", translatedNewText)
    if (toBoolean(DebugMode)) console.debug("postProcessTranslation before correctSentence" ,translatedNewText);
    translatedNewText = correctSentence(translatedNewText, spellCheckIgnore, originalUpperCase,mycontext);
    //console.debug("before check hyphen:", translatedNewText)
    // removing the hyphens is also done in lower_case function, so this needs improvement in future
    translatedNewText = check_hyphen(translatedNewText, spellCheckIgnore);
    if (toBoolean(DebugMode)) console.debug("postProcessTranslation after check_hyphen", traceDash("check_hyphen", translatedNewText));
    
    //console.debug("after check hyphen:", translatedNewText)
    result = check_start_end(translatedNewText, translatedNewText, 0, "", original, "", 0,mycontext);
    translatedNewText = result.translatedText;
    if (toBoolean(DebugMode)) console.debug("postProcessTranslation end:", translatedNewText);
    //console.debug("postProcessTranslation final:", translatedNewText);

    //console.debug("active:",noChevrons)
    translatedNewText = stripGuillemets(translatedNewText);
    //console.debug("after stripGuillemets:", translatedNewText, original, locale)
    if (locale == 'nl' || locale == 'nl-be') {
        if (isSingleWord(original)) {
           translatedNewText = fixCalendarCase(original, translatedNewText);
        }
    }
    return translatedNewText;
}

function replace_special_var(original, translatedNewText) {
    //console.log('RAW:', JSON.stringify(translatedNewText));
    //const specialChar = /<[^>]*>|&#[0-9]+;|&[a-z]+;|\r\n|\r|\n|\t|[#?]/g;
    const mySpecialChar = /<[^>]*>|&#[0-9]+;|&[a-z]+;|\r\n|\r|\n|\t|#|[\u2013\u2014\u2018\u2019\u201C\u201D\u2026]/g;
    const placeholderMap = {};
    let index = 1;
    for (const charmatch of original.matchAll(mySpecialChar)) {
        placeholderMap[`special_var${index}`] = charmatch[0];
        index++;
    }

    
    return translatedNewText.replace(placeholderRegex, (match, id) => {
        if (toBoolean(DebugMode)) console.debug("Replacing placeholder:", placeholderMap[id] ?? match)
        return placeholderMap[id] ?? match;
    });
}

function replace_mVar(original, translatedNewText, specialChar) {
    charmatches = [...original.matchAll(specialChar)]; // array van matches
    
    if (charmatches.length > 0) {
       
       let myindex = 1; // start bij 1 als jouw placeholders zo nummeren
       for (const charmatch of charmatches) {
           // charmatch[0] is de daadwerkelijke match
           translatedNewText = translatedNewText.replace(
            `<mVar_${myindex}>`,
            charmatch[0]
        );
        myindex++;
       }
    }
    return translatedNewText;
}


function removeWord(sentence, searchWord) {
    let formal = checkFormal(false);
    var modifiedSentence = sentence;

    if (formal === false) {
        const escapedSearchWord = searchWord.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        //const regex = new RegExp(`(^|\\s)${escapedSearchWord},?\\s*`, 'gi');
        const regex = new RegExp(`(^| )${escapedSearchWord},? *`, 'gi');
        modifiedSentence = sentence.replace(regex, (match, p1) => {
            return p1 === ' ' ? ' ' : '';
        });
    } else {
        const targetWord = searchWord.toLowerCase();
        if (targetWord !== "please") {
            const regex = new RegExp(`${searchWord},\\s*`, 'gi');
            modifiedSentence = sentence.replace(regex, '');
        }
    }

    // Ensure proper capitalization for words starting new sentences
    modifiedSentence = modifiedSentence.replace(/([.!?])\s+([a-z])/g, (match, p1, p2) => {
        return p1 + ' ' + p2.toUpperCase();
    });

    // Capitalize the first word in the modified sentence if it starts with a lowercase letter
    modifiedSentence = modifiedSentence.replace(/^([a-z])/, (match, p1) => p1.toUpperCase());

    return modifiedSentence;
}
// # We do not want to replace anything if it is a URL
function correctSentence(translatedText, ignoreList, originalUpperCase,mycontext) {
    if (!translatedText || typeof translatedText !== "string") return translatedText;
    if (isOnlyURL(translatedText)) return translatedText;
    // removing the hyphens is also done in lower_case function, so this needs improvement in future
    translatedText = check_hyphen(translatedText, ignoreList);
                                
    if (toBoolean(DebugMode)) {console.debug("correctSentence start:",translatedText) }
    // --- 1️⃣ Parse ignore list ---
    const ignoreArray = (ignoreList || "")
        .split(/\r?\n/)
        .map(w => w.trim())
        .filter(Boolean);

    const ignoreMap = new Map();
    ignoreArray.forEach(w => ignoreMap.set(w.toLowerCase(), w));

    const escapedWords = ignoreArray.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const ignoreRegex = escapedWords.length ? new RegExp(`\\b(${escapedWords.join("|")})\\b`, "gi") : null;

    // --- 2️⃣ Split into tokens (text + HTML tags) ---
    const tokens = translatedText.split(/(<[^>]*>)/g); // tags als aparte items

    const correctedTokens = tokens.map((token, idx) => {
        // Skip HTML tags
        if (/^<[^>]*>$/.test(token)) return token;

        let temp = token;

        // --- 2a️⃣ Preserve URLs ---
        const urls = [];
        temp = temp.replace(/https?:\/\/[^\s]+/g, url => {
            urls.push(url);
            return `__URL_${urls.length - 1}__`;
        });

        // --- 2b️⃣ Replace ignore words ---
        // --- 2b️⃣ Replace ignore words ---
        if (ignoreRegex) {
            temp = temp.replace(ignoreRegex, (match, ...args) => {
            const offset = args[args.length - 2];
            const str = args[args.length - 1];
            const before = offset > 0 ? str[offset - 1] : ' ';
            const after = str[offset + match.length] || ' ';
            if (/[.\-_\/]/.test(before) || /[.\-_\/]/.test(after)) return match;
            return ignoreMap.get(match.toLowerCase()) || match;
            });
        }

        //console.debug("mycontext:", mycontext)
        // --- 2c️⃣ Capitalize sentences safely ---
        if ((mycontext || '').trim().toLowerCase() !== 'short day name' && (mycontext || '').trim().toLowerCase() !== 'month name') {
            if (toBoolean(originalUpperCase)) {
                temp = temp.replace(/(^|[.?!]\s+)([a-z])/g, (m, prefix, letter) => {
                    // Check vorige token: als het een HTML-tag is, skip capitalisatie
                    const prevToken = idx > 0 ? tokens[idx - 1] : "";
                    if (/^<[^>]*>$/.test(prevToken)) return m;

                    return prefix + letter.toUpperCase();
                });
            }
        }

        // --- 2d️⃣ Restore URLs ---
        urls.forEach((url, i) => {
            temp = temp.replace(`__URL_${i}__`, url);
        });

        return temp;
    });

    // --- 3️⃣ Rebuild text with HTML tags ---
    const result = correctedTokens.join("");
    if (toBoolean(DebugMode)) { console.debug("correctSentence result:", result) }
    return result;
}
// Helper function to detect URLs
function isOnlyURL(text) {
    return /^(https?|ftp|file):\/\/[^\s<>"]+$/.test(text);
}
function check_hyphen(translatedText, spellCheckIgnore) {
    if (toBoolean(DebugMode)) console.debug("check_hyphen:", translatedText);

    let lines = [];
    if (typeof spellCheckIgnore !== "undefined") {
        lines = spellCheckIgnore
            .split(/\r?\n/)
            .map(l => l.trim())
            .filter(Boolean);
    }

    const dashRegex = /[\u2010\u2011\u2012\u2013\u2014]/g;
    let capsArray = [];
    let wordsArray = translatedText.split(' ');

    wordsArray.forEach(word => {
        // Losse streepjes/pijlen ongemoeid laten (—, –, -, --, ->)
        if (word === "->" || /^[-\u2010-\u2014]+$/.test(word)) {
            capsArray.push(word);
            return;
        }

        // Genormaliseerde kopie ALLEEN voor de controle
        let normalized = word.replace(dashRegex, "-");
        let strippedWord = normalized.replace(/[.:;!?\,]+$/g, "");
        let firstPart = strippedWord.split("-")[0];
        if (firstPart.startsWith("(")) {
            firstPart = firstPart.slice(1);
        }

        if (lines.some(ignore => firstPart === ignore)) {
            const dashPos = word.search(/[-\u2010-\u2014]/);
            if (dashPos !== -1) {
                const rest = word.slice(dashPos + 1);
                if (/^[.:;!?,)]*$/.test(rest)) {
                    // Streepje aan het eind van het woord (bv. "CSS-" of "CSS-,"): weghalen
                    word = word.slice(0, dashPos) + rest;
                } else {
                    // Streepje tussen woorddelen (bv. "JavaScript-broncode"): spatie
                    word = word.slice(0, dashPos) + " " + rest;
                }
            }
        }

        capsArray.push(word);
    });

    const converted = capsArray.join(' ');
    if (toBoolean(DebugMode)) console.debug("check_hyphen end:", converted);
    return converted;
}
function capt(word) {
    return word
        .toLowerCase()
        .replace(/\w/, firstLetter => firstLetter.toUpperCase());
}


function convert_lower(text, spellCheckIgnore) {
    // if the word is found in spellCheckIgnore, then the uppercasing should not be applied
    // Sometimes the word contains a '-', then we only need to find the first part
    //console.debug("text:", "'" + text + "'")
    text = text.trim()
    let wordsArray = text.split(' ')
    //console.debug("wordsArray after split:",wordsArray)
    let capsArray = []
    var counter = 0;
    var allUpper;
    var myword;
    var searchword;
    var checkword;
    var upper;
    // We need to convert the ignore tabel in an array to find an exact match of the word
    let lines = spellCheckIgnore.split("\n");
    wordsArray.forEach(word => {
        // do not convert the first word in sentence to lowercase
        if (counter != 0) {
            if (word != "") {
                //console.debug("word in the middle:",word)
                // if the word contains "--" or single "-" we do not split it
                if (word != "--" && word != "-") {
                    // for some words we do not want to remove the "-", then we need to put it into the ignore list
                    myword = word.split("-");
                    // console.debug("myword:", myword)
                    if (myword.length == 1) {
                        if (word.endsWith(".") || word.endsWith(":") || word.endsWith(";") || word.endsWith("!") || word.endsWith("?") || word.endsWith(",")) {
                            checkword = word.substr(0, word.length - 1)
                        }
                        else {
                            checkword = word
                        }
                    }
                    else {
                        checkword = myword[0];
                    }
                    // check if the first letter of the word is a capital and it is not in the ignorelist
                    allUpper = false;
                    // is a word constains "',s" we need to remove it, otherwise the result is wrong example API's
                    if (checkword.endsWith("'s")) {
                        checkword = checkword.replace("'s", "")
                    }
                    // convert the word to all upper
                    upper = checkword.toUpperCase();

                    // Words that are all uppercase (API) or contain capitals after the
                    // first position (WPConsent, iPhone, PayPal) must not be changed
                    if (checkword == upper || hasInnerCapital(checkword)) {
                        allUpper = true;
                    }
                    if (lines.indexOf(checkword) === -1) {
                        if (allUpper != true) {
                            if (startsWithCapital(word)) {
                                capsArray.push(word[0].toLowerCase() + word.slice(1));
                            }
                            else {
                                capsArray.push(word)
                            }
                        }
                        else {
                            capsArray.push(word)
                        }
                    }
                    else {
                        //it is in the ignore list so keep the first letter as capital
                        // we could improve it by converting it to uppercase if the word found is lowercase, but in ignoren it is with uppercase
                        // console.debug("we do not convert:",word)
                        if (startsWithCapital(word)) {
                            capsArray.push(word)
                        }
                        else {
                            capsArray.push(word[0].toUpperCase() + word.slice(1));
                        }
                    }
                }
                else {
                    // we have a single "--" or "-"
                    capsArray.push(word)
                }
            }
        }
        else {
            // it is the first word of the sentence
            // 07-01-2022 PSS fixed issue #170 undefined UpperCase error
            // first letter of the word, but do nothing with it as it is empty
            if (word != "") {
                if (word.endsWith(".") || word.endsWith(",") || word.endsWith("!") || word.endsWith("?") || word.endsWith(")")) {
                    searchword = word.substr(0, (word.length) - 1)
                }
                else {
                    searchword = word
                }
                // do not lowercase words in the ignore list or brand names like WPConsent
                if (lines.indexOf(searchword) === -1 && !hasInnerCapital(searchword)) {
                    capsArray.push(word[0].toLowerCase() + word.slice(1));
                }
                else {
                    capsArray.push(word);
                }
            }
        }
        counter++;
    });
    let converted = capsArray.join(' ');
    // Because now all sentences start with lowercase in longer texts, we need to put back the uppercase at the start of the sentence
    converted = applySentenceCase(converted);
    return converted
}

function applySentenceCase(str) {
    //25-03-2023 PSS improved capitalizing first letter in sentence
    //03-08-2023 Fixed the problem with tabs present in the text, which were not added
    // So the regex needed to be altered to include the tabs
    var mySentences = str.match(/[^.?!\/t]*[^.!?\s][^.!?\n]*(?:[.!?](?!['\"]?\s|$)[^.!?]*)*[.!?]?['\"]?(?=\s|$)/gm)
    // var mySentences = str.match(/[^.!?\s][^.!?\n]*(?:[.!?](?!['"]?\s|$)[^.!?]*)*[.!?]?['"]?(?=\s|$)/gm);
    if (mySentences != null) {
        for (let i = 0; i < mySentences.length; i++) {
            if (!mySentences[i][0].startsWith(" ")) {
                mySentences[i] = mySentences[i][0].toUpperCase() + mySentences[i].substring(1,);
            }
            else {
                // 03-08-2023 PSs fixed a problem where the second sentence did not get converted back to uppercase because it started with a blanc
                mySentences[i] = mySentences[i][1].toUpperCase() + mySentences[i].substring(2,)
            }
        }
        mySentences = mySentences.join(' ');
        str = mySentences;
        //sometimes a blank is present before the "." which is not OK
        str = str.replaceAll(' .', '.')
    } else {
        console.debug("Regex error !");
    }
    return str
}



// Function to check if start of line is capital
function isStartsWithUpperCase(str) {
    return str.charAt(0) === str.charAt(0).toUpperCase();
}

function checkComments(comment) {
    // PSS 09-03-2021 added check to see if we need to translate
   // console.debug("CheckComments comment:",comment)
    let toTranslate = false;
    switch (comment) {
        case "Plugin Name of the plugin/theme":
            toTranslate = false;
            break;
        case "Plugin name.":
            toTranslate = false;
            break;
        case "Plugin Name of the plugin":
            toTranslate = false;
            break;
        case "Author of the plugin":
            toTranslate = false;
            break;
        case "Plugin Name of the plugin Author of the plugin":
            toTranslate = false;
            break;
        case "Plugin URI of the plugin":
            toTranslate = false;
            break;
        case "Author URI of the plugin":
            toTranslate = false;
            break;
        case "Theme Name of the theme":
            toTranslate = false;
            break;
        case "Theme Name of the plugin/theme":
            toTranslate = false;
            break;
        case "Author of the theme":
            toTranslate = false;
            break;
        case "Theme URI of the theme":
            toTranslate = false;
            break;
        case "Theme URI of the plugin/theme":
            toTranslate = false;
            break;
        case "Author URI of the theme":
            toTranslate = false;
            break;
        default:
            toTranslate = true;
    }
    //console.debug("Check comments before return:",toTranslate)
    return toTranslate;
}

// 18-03-2021 PSS added pretranslate function so we can use a API to find existing records locally
// 18-04-2021 PSS now the function retrieves the data from the local database if present
async function pretranslate(original) {
    var translated = "";
    res = await listRec(original).then(function (v) {
        translated = v;
    }).catch(function (err) {
        console.debug("Error retrieving pretrans", err.message);
    });
    if (typeof translated == "undefined") {
        translated = "notFound";
    }
    else if (typeof translated == "object") {
        translated = "notFound";
    }
    else if (translated == "") {
        translated = "notFound";
    }
    else {
        console.debug("pretranslate line found:", translated);
        //translated = res;
    }
    return translated;
}


function checkFormalPage(dataFormal) {
    //console.debug('postrepl content:', dataFormal)
    //15-10- 2021 PSS enhencement for Deepl to go into formal issue #152
    let formal = checkFormal(false);
    setPostTranslationReplace(dataFormal, formal);
    //console.debug("CheckFormal started")
    // 15-05-2021 PSS added fix for issue #73add
    var replaced = false;
    if (dataFormal.length != 0 && dataFormal != "undefined") {
        //setPreTranslationReplace(preTranslationReplace);
        let countreplaced = 0;
        var translatedText = "";
        var repl_verb = "";
        for (let e of document.querySelectorAll("tr.editor div.editor-panel__left div.panel-content")) {
            replaced = false;
            let original = e.querySelector("span.original-raw").innerText;
            let rowfound = e.parentElement.parentElement.parentElement.parentElement.id;
            let row = rowfound.split("-")[1];
            let newrow = rowfound.split("-")[2];
            if (typeof newrow !== "undefined") {
                newrowId = row.concat("-", newrow);
                row = newrowId;
            }
            else {
                rowfound = e.querySelector(`div.translation-wrapper textarea`).id;
                let row = rowfound.split("_")[1];
            }
            // 30-08-2021 PSS fix for issue # 125
            let precomment = e.querySelector(".source-details__comment p");
            if (precomment != null) {
                comment = precomment.innerText;
                comment = comment.replace(/(\r\n|\n|\r)/gm, "");
                toTranslate = checkComments(comment.trim());
            }
            else {
                toTranslate = true;
            }
            if (toTranslate) {
                // Check if it is a plural
                // If in the original field "Singular is present we have a plural translation                
                var pluralpresent = document.querySelector(`#preview-${row} .translation.foreign-text li:nth-of-type(1) span.translation-text`);
                // console.debug("plural:",pluralpresent)
                if (pluralpresent != null) {
                    transtype = "plural";
                }
                else {
                    transtype = "single";
                }
                // Fetch the translations
                let element = e.querySelector(".source-details__comment");
                let textareaElem = e.querySelector("textarea.foreign-text");
                if (transtype == "single") {
                    translatedText = textareaElem.innerText;
                }

                if (transtype == "single") {
                    // Enhencement issue #123
                    previewNewText = textareaElem.innerText;
                    // Need to replace the existing html before replacing the verbs! issue #124
                    // previewNewText = previewNewText.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
                    let currec = document.querySelector(`#editor-${row} div.editor-panel__left div.panel-header`);
                    result = replElements(translatedText, previewNewText, replaceVerb, repl_verb, countreplaced, original, countrows);
                    repl_array = repl_array.concat(result.repl_array);
                    for (const p of result.repl_array) allReplacements.push([p[0], p[1], countrows]);
                    previewNewText = result.previewNewText;
                    translatedText = result.translatedText;
                    countreplaced = result.countreplaced;
                    replaced = result.replaced;
                    orgText = result.orgText;
                    repl_verb = result.repl_verb;
                    repl_arry = result.repl_array

                    // PSS 22-07-2021 fix for the preview text is not updated #109
                    if (replaced) {
                        if (currec != null) {
                            var current = currec.querySelector("span.panel-header__bubble");
                            var prevstate = current.innerText;
                            current.innerText = "transFill";
                        }
                        textareaElem.innerText = translatedText;
                        textareaElem.value = translatedText;
                        //console.debug("found single!");
                        let rowfound = e.parentElement.parentElement.parentElement.parentElement.id;
                        let row = rowfound.split("-")[1];
                        let myrow = row;
                        let newrow = rowfound.split("-")[2];
                        if (newrow != "undefined") {
                            newrowId = row.concat("-", newrow);
                            row = newrowId;
                        }
                        // below changes are necessary to populate replaced verbs on table that has not been saved
                        var preview = document.querySelector("#preview-" + newrowId + " td.translation");
                        if (preview == null) {
                            preview = document.querySelector("#preview-" + myrow + " td.translation");

                        }
                        // PSS we need to remove the current span, as the mark function adds one again
                        // PSS fix for issue #157
                        var span = document.querySelector("#preview-" + newrowId + " td.translation span.translation-text");
                        if (span == null) {
                            span = document.querySelector("#preview-" + myrow + " td.translation span.translation-text");
                        }
                        if (span != null) {
                            span.remove();
                        }
                        // Enhancement issue #123
                        var myspan1 = document.createElement("span");
                        myspan1.className = "translation-text";
                        preview.appendChild(myspan1);
                        myspan1.appendChild(document.createTextNode(previewNewText));

                        preview = document.querySelector("#preview-" + newrowId + " td.translation");
                        if (preview != null) {
                            // PSS populate the preview before marking
                            preview.innerText = previewNewText;
                        }
                        else {
                            preview = document.querySelector("#preview-" + myrow + " td.translation");
                        }
                        // 16-04-2023 fix for issue #293 marking of replaced words did not work anymore
                        markElements(preview, replaceVerb, orgText, spellcheckIgnore, repl_array,previewNewText,newrowId);
                    }
                }
                else {
                    // plural line 1
                    let previewElem = document.querySelector("#preview-" + row + " .translation.foreign-text li:nth-of-type(1) span.translation-text");
                    previewNewText = previewElem.innerText;
                    translatedText = previewElem.innerText;
                    // console.debug("plural1 found:",previewElem,translatedText);
                    result = replElements(translatedText, previewNewText, replaceVerb, repl_verb, countreplaced, original, countrows);
                    repl_array = repl_array.concat(result.repl_array);
                    for (const p of result.repl_array) allReplacements.push([p[0], p[1], countrows]);
                    previewNewText = result.previewNewText;
                    translatedText = result.translatedText;
                    countreplaced = result.countreplaced;
                    replaced = result.replaced;
                    orgText = result.orgText;
                    repl_verb = result.repl_verb;
                    if (replaced) {
                        previewElem.innerText = previewNewText;
                        let g = document.querySelector(`#editor-${row} div.editor-panel__left div.panel-content`);
                        // if current translation we need to split the rownumber
                        let newrowId = row.split("-")[0];
                        textareaElem1 = g.querySelector("textarea#translation_" + newrowId + "_0");
                        textareaElem1.innerText = translatedText;
                        textareaElem1.value = translatedText;
                        // Highlight all keywords found in the page, so loop through the replacement array
                        // 16-04-2023 fix for issue #293 marking of replaced words did not work anymore
                        markElements(previewElem, replaceVerb, orgText, spellcheckIgnore, repl_verb, previewNewText,newrowId);
                    }
                    // plural line 2
                    previewElem = document.querySelector("#preview-" + row + " .translation.foreign-text li:nth-of-type(2) span.translation-text");
                    // console.debug("plural2:", previewNewText, translatedText);
                    if (previewElem != null) {
                        previewNewText = previewElem.innerText;
                        translatedText = previewElem.innerText;
                        //  console.debug("plural2:", previewNewText, translatedText);
                        result = replElements(translatedText, previewNewText, replaceVerb, repl_verb, countreplaced, original, countrows);
                        repl_array = repl_array.concat(result.repl_array);
                        for (const p of result.repl_array) allReplacements.push([p[0], p[1], countrows]);
                        previewNewText = result.previewNewText;
                        translatedText = result.translatedText;
                        countreplaced = result.countreplaced;
                        replaced = result.replaced;
                        repl_verb = result.repl_verb;
                        if (replaced) {
                            // PSS fix for #188 label Transfill needs to be set
                            let currec = document.querySelector(`#editor-${row} div.editor-panel__left div.panel-header`);
                            if (currec != null) {
                                var current = currec.querySelector("span.panel-header__bubble");
                                var prevstate = current.innerText;
                                current.innerText = "transFill";
                            }
                            previewElem.innerText = previewNewText;
                            let f = document.querySelector(`#editor-${row} div.editor-panel__left div.panel-content`);
                            // if current translation we need to split the rownumber
                            let rowId = row.split("-")[0];
                            textareaElem1 = f.querySelector("textarea#translation_" + rowId + "_1");
                            if (textareaElem1 != null) {
                                textareaElem1.innerText = translatedText;
                                textareaElem1.value = translatedText;
                                // 16-04-2023 fix for issue #293 marking of replaced words did not work anymore
                                markElements(previewElem, replaceVerb, orgText, spellcheckIgnore, repl_verb, previewNewText,rowId);
                            }
                        }
                    }
                }
                if (replaced) {
                    // Only update the style if verbs are replaced!!
                    let wordCount = countreplaced;
                    let percent = 10;
                    let toolTip = "";
                    result = { wordCount, percent, toolTip };
                    updateStyle(textareaElem, result, "", true, false, false, row, '', false, false, '', [], '', '', false);
                }
            }
        }
        let repldone = __("Replace verbs done: ")
        let replaced = __(" replaced words<br>")
        messageBox("info", repldone + countreplaced + replaced + repl_verb);
        // Translation replacement completed
        let checkButton = document.querySelector(".wptfNavBarCont a.check_translation-button");
        checkButton.className += " ready";
    }
    else {
        messageBox("error", __("Your postreplace verbs are not populated add at least on line!"));
    }
}

// Helper function: highlights only differing words with red background
function highlightWordDifferences(translated, local) {
    const tokenize = str =>
        (str || "")
            .replace(/>/g, "> ")   // ensure tags break into separate tokens
            .replace(/</g, " <")   // prevent merging with words
            .split(/\s+/)
            .filter(Boolean);

    const tWords = tokenize(translated);
    const lWords = tokenize(local);
    const maxLen = Math.max(tWords.length, lWords.length);
    let result = [];

    for (let i = 0; i < maxLen; i++) {
        if (tWords[i] !== lWords[i]) {
            result.push(`<span style="background-color:#f8d7da;">${tWords[i] || ""}</span>`);
        } else {
            result.push(tWords[i] || "");
        }
    }

    return result.join(" ");
}


async function compairWithSuggestion(is_pte, convertToLower, spellCheckIgnore, locale) {
    await deselectCheckBox();

    // --- START progress bar setup ---
    //const template = `
    //<div class="indeterminate-progress-bar">
    //    <div class="indeterminate-progress-bar__progress"></div>
    //</div>`;
    const myheader = document.querySelector('header');
    let progressbar = document.querySelector(".indeterminate-progress-bar");

    if (progressbar == null) {
         progressbar = createProgressBar();
         myheader.after(progressbar);
         progressbar.style.display = 'block';
    }
    if (progressbar) progressbar.style.display = 'block';
    // --- END progress bar setup ---

    const data = await new Promise(resolve => {
        chrome.storage.local.get(["postTranslationReplace"], resolve);
    });

    const tableRows = document.querySelectorAll("tr.editor div.editor-panel__left div.panel-content");
   // console.debug("Total records found:", tableRows.length);

    let matchCount = 0;

    // Build a map of all original texts to detect duplicates
    const allOriginals = Array.from(tableRows).map(e => e.querySelector("span.original-raw").innerText);
    const duplicateMap = {};
    allOriginals.forEach(txt => {
        duplicateMap[txt] = (duplicateMap[txt] || 0) + 1;
    });

    for (let e of tableRows) {
        const original = e.querySelector("span.original-raw").innerText;

        let rowfound = e.closest("tr.editor").id;
        let row = rowfound.split("-")[1];
        const newrow = rowfound.split("-")[2];
        const newrowId = newrow ? `${row}-${newrow}` : row;

        let mypreview = document.querySelector(`#preview-${newrowId}`) || document.querySelector(`#preview-${row}`);
        if (!mypreview || mypreview.classList.contains('no-translations')) continue;

        // Detect plural
        const pluralpresent = document.querySelector(
            `#preview-${newrowId} .original li:nth-of-type(1) .original-text`
        );

        let singularOriginal = original;
        let pluralOriginal = null;

        let singularTranslatedText = "";
        let pluralTranslatedText = "";

        let singularTextElem, pluralTextElem;

        if (pluralpresent == null) {
            singularTextElem = mypreview.querySelector(".translation.foreign-text");
            singularTranslatedText = singularTextElem ? singularTextElem.innerText : "";
        } else {
            const myrowId = newrowId.split("-")[0];

            singularTextElem = e.querySelector("textarea#translation_" + myrowId + "_0");
            pluralTextElem = e.querySelector("textarea#translation_" + myrowId + "_1");

            singularTranslatedText = singularTextElem ? singularTextElem.innerText : "";
            pluralTranslatedText = pluralTextElem ? pluralTextElem.innerText : "";

            pluralOriginal = e.querySelector(".source-string__plural .original-raw").innerText;
        }

        // -------------------------------
        // 1. FETCH LOCAL SINGULAR
        // -------------------------------
        //console.debug("We look for:", singularOriginal);
        let singularLocal = await findTransline(singularOriginal, locale);
        if (singularLocal !== "notFound") {
            const formal = checkFormal(false);
            const currentLocale = checkLocale().toUpperCase();   // of de locale-var die hier al bestaat
            const postTranslationReplace = getReplaceForLocale(data.postTranslationReplace, currentLocale);
            setPostTranslationReplace(postTranslationReplace, formal);
            singularLocal = replaceVerbInTranslation(singularOriginal, singularLocal, replaceVerb, false, formal);
            singularLocal = await postProcessTranslation(
                singularOriginal,
                singularLocal,
                replaceVerb,
                singularLocal,
                "CompairLocal",
                convertToLower,
                spellCheckIgnore,
                locale
            );
        }

        // -------------------------------
        // 2. FETCH LOCAL PLURAL (if exists)
        // -------------------------------
        let pluralLocal = "notFound";
        if (pluralOriginal) {
            pluralLocal = await findTransline(pluralOriginal, locale);
            if (pluralLocal !== "notFound") {
                const formal = checkFormal(false);
                const currentLocale = checkLocale().toUpperCase();   // of de locale-var die hier al bestaat
                const postTranslationReplace = getReplaceForLocale(data.postTranslationReplace, currentLocale);
                setPostTranslationReplace(postTranslationReplace, formal);
                pluralLocal = replaceVerbInTranslation(pluralOriginal, pluralLocal, replaceVerb, false, formal);
                pluralLocal = await postProcessTranslation(
                    pluralOriginal,
                    pluralLocal,
                    replaceVerb,
                    pluralLocal,
                    "CompairLocal",
                    convertToLower,
                    spellCheckIgnore,
                    locale
                );
            }
        }

        const previewOriginals = mypreview.querySelectorAll("span.original-text");
        const previewTranslations = mypreview.querySelectorAll(".translation.foreign-text");
        const rowchecked = mypreview.querySelector('input[type="checkbox"][name="selected-row[]"]');

        // -------------------------------
        // ✅ Determine block result for plural/local
        // -------------------------------
        const singularMatch = singularLocal !== "notFound" && singularTranslatedText.trim() === singularLocal.trim();
        const pluralMatch = pluralOriginal ? (pluralLocal !== "notFound" && pluralTranslatedText.trim() === pluralLocal.trim()) : true;

        const blockGreen = singularMatch && pluralMatch && singularLocal !== "notFound";
        const blockRed = singularLocal !== "notFound" && ((pluralOriginal && (!singularMatch || !pluralMatch)) || (!pluralOriginal && !singularMatch));

        // -------------------------------
        // 🔹 Non-local duplicate handling
        // -------------------------------
        let nonLocalDuplicateRed = false;
        if (singularLocal === "notFound") {
            const isDuplicate = duplicateMap[singularOriginal] > 1;
            if (isDuplicate) {
                if (singularTranslatedText.trim() !== singularOriginal.trim() ||
                    (pluralOriginal && pluralTranslatedText.trim() !== pluralOriginal.trim())) {
                    nonLocalDuplicateRed = true;
                }
            }
        }

        // -------------------------------
        // 3. Apply colors and checkbox
        // -------------------------------
        if (blockGreen) {
            if (previewOriginals[0]) previewOriginals[0].style.backgroundColor = "#d4edda";
            if (previewTranslations[0]) previewTranslations[0].style.backgroundColor = "#d4edda";

            if (pluralOriginal) {
                if (previewOriginals[1]) previewOriginals[1].style.backgroundColor = "#d4edda";
                if (previewTranslations[1]) previewTranslations[1].style.backgroundColor = "#d4edda";
            }

            if (rowchecked && !rowchecked.checked) rowchecked.checked = true;
            matchCount++;
        } else if (blockRed) {
            if (previewOriginals[0]) {
                previewOriginals[0].style.backgroundColor = "#f8d7da";
                previewOriginals[0].style.color = "#000000";
                //previewOriginals[0].innerHTML = singularLocal;
                previewOriginals[0].innerText = singularLocal;
                previewOriginals[0].TextContent = singularLocal;
                previewOriginals[0].value = singularLocal;
            }
            if (previewTranslations[0]) previewTranslations[0].style.backgroundColor = "#f8d7da";

            if (pluralOriginal) {
                if (previewOriginals[1]) previewOriginals[1].style.backgroundColor = "#f8d7da";
                if (previewTranslations[1]) previewTranslations[1].style.backgroundColor = "#f8d7da";
            }
        } else if (nonLocalDuplicateRed) {
            // Mark RED only for non-local duplicates with differing translations
            if (previewOriginals[0]) previewOriginals[0].style.backgroundColor = "#f8d7da";
            if (previewTranslations[0]) previewTranslations[0].style.backgroundColor = "#f8d7da";

            if (pluralOriginal) {
                if (previewOriginals[1]) previewOriginals[1].style.backgroundColor = "#f8d7da";
                if (previewTranslations[1]) previewTranslations[1].style.backgroundColor = "#f8d7da";
            }
        } else {
            // Neutral for non-local entries without duplicates
            if (previewOriginals[0]) previewOriginals[0].style.backgroundColor = "";
            if (previewTranslations[0]) previewTranslations[0].style.backgroundColor = "";
            if (pluralOriginal) {
                if (previewOriginals[1]) previewOriginals[1].style.backgroundColor = "";
                if (previewTranslations[1]) previewTranslations[1].style.backgroundColor = "";
            }
        }
    }

    if (progressbar) progressbar.style.display = 'none';
    messageBox("info", __("Number of translations matching local database: ") + `${matchCount}`);
}


async function findDuplicates() {
    await deselectCheckBox();

    // --- START: progress-bar setup ---
   // const template = `
   // <div class="indeterminate-progress-bar">
    //    <div class="indeterminate-progress-bar__progress"></div>
   // </div>`;
    const myheader = document.querySelector('header');
    let progressbar = document.querySelector(".indeterminate-progress-bar");

    if (progressbar == null) {
          progressbar = createProgressBar();
          myheader.after(progressbar);
          progressbar.style.display = 'block';
    }
    else {
        progressbar.style.display = 'block';
    }
    // --- END progress-bar setup ---

    const tableRows = document.querySelectorAll(
        "tr.editor div.editor-panel__left div.panel-content"
    );
    //console.debug("Total records found:", tableRows.length);

    const seen = new Map();
    let duplicateCount = 0;

    for (let e of tableRows) {
        const originalRaw = e.querySelector("span.original-raw")?.innerText?.trim();
        if (!originalRaw) continue;

        // ✅ Extract context from DOM
        let contextText = "";
        const myContext = e.getElementsByClassName("source-details__context")[0];
        if ((mycontext || '').trim().toLowerCase() !== 'short day name' && (mycontext || '').trim().toLowerCase() !== 'month name') {
            const realContext = myContext.getElementsByClassName("context bubble");
            if (realContext.length > 0) {
                contextText = realContext[0].innerText.trim();
            }
        }
        //console.debug("original:", originalRaw, "context:", contextText);

        let rowfound = e.closest("tr.editor").id;
        let row = rowfound.split("-")[1];
        let newrow = rowfound.split("-")[2];
        let rowId = newrow ? `${row}-${newrow}` : row;

        let mypreview =
            document.querySelector(`#preview-${rowId}`) ||
            document.querySelector(`#preview-${row}`);

        if (!mypreview || mypreview.classList.contains("no-translations"))
            continue;

        const previewOriginal = mypreview.querySelector("span.original-text");
        if (!previewOriginal) continue;

        // ✅ PLURAL CHECK
        const pluralpresent = document.querySelector(
            `#preview-${rowId} .original li:nth-of-type(1) .original-text`
        );

        // ✅ Only check duplicates if not plural
        if (!pluralpresent) {
            // Combine original + context as key
            const key = originalRaw + "||" + contextText;

            // Checkbox for this row
            const dupCheckbox = mypreview.querySelector(
                'input[type="checkbox"][name="selected-row[]"]'
            );

            if (seen.has(key)) {
                // Duplicate found
                const first = seen.get(key);

                // Highlight first occurrence and duplicate
                first.element.style.backgroundColor = "#f8d7da"; // red for first
                first.element.title = "Duplicate original found";

                previewOriginal.style.backgroundColor = "#d4edda"; // green for duplicate
                previewOriginal.title = "Duplicate original found";

                // ✅ Mark both checkboxes only now
                if (first.checkbox && !first.checkbox.checked) first.checkbox.checked = true;
                if (dupCheckbox && !dupCheckbox.checked) dupCheckbox.checked = true;

                duplicateCount++;
            } else {
                // First occurrence → store element + checkbox
                seen.set(key, { element: previewOriginal, checkbox: dupCheckbox });
                // ✅ Do NOT mark checkbox yet
            }
        }
    }

    // ✅ Hide progress bar
    if (progressbar) progressbar.style.display = "none";

    // ✅ Show message with actual duplicates
    messageBox(
        "info",
        __("Number of duplicate originals: ") + `${duplicateCount}`
    );

    // ----------------------
    // Scroll to first selected row
    // ----------------------
    const firstCheckedRow = document.querySelector(
        'input[type="checkbox"][name="selected-row[]"]:checked'
    );

    if (firstCheckedRow) {
        const rowElement = firstCheckedRow.closest("tr.editor") || firstCheckedRow;
        if (rowElement) {
            const rect = rowElement.getBoundingClientRect();
            const scrollTop = window.scrollY || document.documentElement.scrollTop;

            // Scroll the window so the row is roughly centered
            window.scrollTo({
                top: scrollTop + rect.top - window.innerHeight / 2 + rect.height / 2,
                behavior: "smooth"
            });

            // Focus the checkbox
            //firstCheckedRow.focus({ preventScroll: true });
           
        }
    }
}

// After findDuplicates() has run and checkboxes are set
function hideNonDuplicates() {
    // 1. Select all preview rows currently shown
    const previewRows = document.querySelectorAll("tr.preview");

    // 2. Loop through each preview row
    previewRows.forEach(preview => {
        // 3. Find the corresponding checkbox in the same row
        const checkbox = preview.querySelector('input[type="checkbox"][name="selected-row[]"]');
        // 4. If checkbox not set, hide the preview row
        if (!checkbox || !checkbox.checked) {
            preview.style.display = "none";
        } else {
            // Make sure duplicates remain visible
            preview.style.display = "";
        }
    });
}


async function checkPage(postTranslationReplace, formal, destlang, apikeyOpenAI, OpenAIPrompt, spellcheckIgnore, showHistory, openAIkey, OpenAIPrompt, reviewPrompt) {
    // console.debug("checkpage started with reviewPrompt:",reviewPrompt)
    var replLog = [];
    repl_array = []
    var timeout = 10;
    var countrows = 0;
    var tableRecords = 0;
    var orgText = ""
    var progressbar = "";
    var countreplaced = 0;
    var wordCount = 0;
    var recWordCount = 0;
    var replaced = false;
    var row;
    var newrowId;
    var myrow;
    var result;
    var preview;
    var previewElem1;
    var previewElem2;
    var prev_trans;
    var checkboxCounter = 0
    var record
    var textareaElem
    var allReplacements = [];

    //var spellcheckIgnore = [];
    var repl_verb = []; //contains the list of found and replaced words
    try {
    const myheader = document.querySelector('header, .wp-block-group.global-header');
    //console.debug("myheader:", myheader);

    progressbar = document.querySelector(".indeterminate-progress-bar");
  //  console.debug("progressbar:", progressbar, "connected:", progressbar?.isConnected, "parent:", progressbar?.parentElement);

    if (progressbar == null) {
        //console.debug("progressbar is null, creating new one");
         progressbar = createProgressBar();
        if (myheader != null) {
          myheader.after(progressbar);
         }
         else {
            document.body.prepend(progressbar);
        }
    }
    progressbar.style.display = 'block';
    await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
   // console.debug("after show — display:", getComputedStyle(progressbar).display, "height:", getComputedStyle(progressbar).height);
    if (is_pte) {
        document.querySelectorAll('.checkbox input').forEach(function (elem) {
           // console.debug("checkbox:",elem)
            if (elem.checked == true) {
                checkboxCounter++;
            }
        });
    }
    else {
        document.querySelectorAll('.myCheckBox input').forEach(function (elem) {
            if (elem.checked == true) {
                checkboxCounter++;
            }
        });
    }
    
      
        setPostTranslationReplace(postTranslationReplace, formal);
        // console.debug('repl:',replaceVerb,formal)
        // 15-05-2021 PSS added fix for issue #73add

        var checkButton = await document.querySelector(".wptfNavBarCont a.check_translation-button");
        checkButton.innerText = "Checking";
        // 30-10-2021 PSS fixed issue #155 let the button spin again when page is already translated
        if (checkButton.className == "check_translation-button") {
            checkButton.className += " started";
        }
        else {
            // console.debug("checkbutton2:", typeof checkButton)
            if (typeof checkButton != null) {
                checkButton.classList.remove("check_translation-button", "started", "translated");
                checkButton.classList.remove("check_translation-button", "restarted", "translated");
                checkButton.className = "check_translation-button restarted";
            }
            else {
                checkButton.className = "check_translation-button started"
            }
        }
        
        if (postTranslationReplace.length != 0 && postTranslationReplace != "undefined") {
            //setPreTranslationReplace(preTranslationReplace);
            var translatedText = "";
            const records = document.querySelectorAll("tr.editor div.editor-panel__left div.panel-content");
            const tableRecords = records.length;
            const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

            for (const record of records) {

                // if (++i % 10 === 0) await new Promise(r => setTimeout(r, 0));
                //console.debug("record:", record)
                countrows++;
                replaced = false;
                //replaced_char = false;
                let original = record.querySelector("span.original-raw").innerText;
                let rowfound = record.parentElement.parentElement.parentElement.parentElement.id;
                row = rowfound.split("-")[1];
                let newrow = rowfound.split("-")[2];
                if (typeof newrow !== "undefined") {
                    newrowId = row.concat("-", newrow);
                    row = newrowId;
                }
                else {
                    rowfound = record.querySelector(`div.translation-wrapper textarea`).id;
                    row = rowfound.split("_")[1];
                }
                mypreview = document.querySelector("#preview-" + newrowId);
                //console.debug("row:", row, newrowId)
                if (mypreview == null) {
                    mypreview = document.querySelector("#preview-" + row);
                }
                //console.debug("preview:",mypreview.classList.contains("no-translations"))
                // If the page does not contain translations, we do not need to handle them, if the span is not present, then it means there are translations
                if (!mypreview.classList.contains('no-translations')) {
                    // 30-08-2021 PSS fix for issue # 125
                    let precomment = record.querySelector(".source-details__comment p");
                    if (precomment != null) {
                        comment = precomment.innerText;
                        comment = comment.replace(/(\r\n|\n|\r)/gm, "");
                        toTranslate = checkComments(comment.trim());
                    }
                    else {
                        toTranslate = true;
                    }
                    if (toTranslate == true) {
                        // Check if it is a plural
                        // If in the original field "Singular is present we have a plural translation                
                        var pluralpresent = document.querySelector(`#preview-${row} .translation.foreign-text li:nth-of-type(1) span.translation-text`);
                        if (pluralpresent != null) {
                            transtype = "plural";
                        }
                        else {
                            transtype = "single";
                        }

                        if (transtype == "single") {
                            // Fetch the translations
                            //console.debug("single translation found for row:", row)
                            let preview = document.querySelector("#preview-" + row + " td.translation.foreign-text");
                            //console.debug("single preview:", preview)
                            let myPreview = getPreview(row)
                            textareaElem = record.querySelector("textarea.foreign-text");
                            //console.debug("textareaELem:", textareaElem)
                            translatedText = textareaElem.innerText;
                          //  console.debug("translatedText2046:",translatedText)
                            let LineNo = myPreview.getElementsByClassName("text-line-counter")[0];
                            //let LineNo = document.querySelector("#line-counter .text-line-counter");
                            if (LineNo != null && LineNo != "undefined") {
                                LineNo = LineNo.innerText;
                                myLog = checkPlaceholders(original, translatedText, LineNo)
                            }

                            prev_trans = textareaElem.innerText;

                            if (translatedText != "No suggestions" && translatedText != "") {
                                previewNewText = textareaElem.innerText;
                                let currec = document.querySelector(`#editor-${row} div.editor-panel__left div.panel-header`);

                                // --- 1. ALL replacements first, no DOM writes ---
                                result = check_start_end(translatedText, previewNewText, recWordCount, repl_verb, original, replaced, countrows);
                                repl_array = result.repl_array;
                                for (const p of result.repl_array) allReplacements.push([p[0], p[1], countrows]);
                                replaced = result.replaced;
                                repl_array = result.repl_array;
                                if (toBoolean(replaced)) {
                                    translatedText = result.translatedText;
                                    repl_verb += result.repl_verb;
                                    recWordCount + result.countReplaced;
                                }

                                let textBefore = translatedText;
                                translatedText = postProcessTranslation(original, translatedText, replaceVerb, translatedText, "checkpage", false, spellcheckIgnore, locale, replLog);
                                if (translatedText !== textBefore) {
                                    for (let j = 0; j < replLog.length; j++) {
                                        repl_verb += countrows + " : " + replLog[j][0] + "->" + replLog[j][1] + "<br>";
                                        repl_array.push(replLog[j]);
                                        countreplaced++;
                                    }
                                    replLog.length = 0;
                                    replaced = true;
                                }

                                result = replElements(translatedText, translatedText, replaceVerb, repl_verb, "", original, countrows, spellcheckIgnore);
                                repl_array = repl_array.concat(result.repl_array);
                                for (const p of result.repl_array) allReplacements.push([p[0], p[1], countrows]);
                                //console.debug("count +=", typeof result.countreplaced, result.countreplaced);
                                previewNewText = result.previewNewText;
                                translatedText = result.translatedText;
                                countreplaced + result.countreplaced;
                                orgText = result.orgText;
                                if (result.replaced) {
                                    replaced = true;
                                    repl_verb += result.repl_verb;
                                    repl_array = repl_array.concat(result.repl_array);   // concat, not +=
                                    recWordCount += result.countreplaced;
                                }

                                // --- 2. one DOM write, one updateStyle, then mark LAST ---
                                if (toBoolean(replaced)) {
                                    // fresh lookup for THIS row
                                    preview = document.querySelector("#preview-" + newrowId + " td.translation")
                                        || document.querySelector("#preview-" + row + " td.translation");

                                    mypreview.classList.replace("status-current", "status-waiting");
                                    mypreview.classList.add("wptf-translated");

                                    textareaElem.innerText = translatedText;
                                    textareaElem.value = translatedText;

                                    if (preview != null) {
                                        let span = preview.querySelector("span.translation-text");
                                        if (span != null) span.remove();
                                        const myspan1 = document.createElement("span");
                                        myspan1.className = "translation-text";
                                        myspan1.textContent = previewNewText;
                                        preview.replaceChildren(myspan1);          // single, clean write
                                    }

                                    if (currec != null) {
                                        const current = currec.querySelector("span.panel-header__bubble");
                                        if (current) current.innerText = "transFill";
                                    }

                                    result = { wordCount: recWordCount, percent: 10, toolTip: "" };
                                    old_status = document.querySelector("#preview-" + row);
                                    updateStyle(textareaElem, result, "", 'True', false, false, row, record, showHistory, true, translatedText, repl_array, prev_trans, old_status, false);

                                    // marking happens LAST — nothing rewrites the cell after this
                                    if (preview != null) {
                                        markElements(preview, repl_array, original, spellcheckIgnore, repl_array, translatedText,row);
                                    }
                                }
                            }
                        }
                        else {
                            // plural line 1
                            replaced = false;
                            let currec = document.querySelector(`#editor-${row} div.editor-panel__left div.panel-header`);
                            previewElem = document.querySelector(`#preview-${row} .translation.foreign-text`)
                            let my_li = previewElem.getElementsByTagName("li")
                            previewElem1 = my_li[0].querySelector("span.translation-text")
                            previewElem2 = my_li[1].querySelector("span.translation-text")
                            previewNewText = previewElem1.innerText;
                            translatedText = previewElem1.innerText;
                            if (translatedText != "No suggestions") {
                                result = check_start_end(translatedText, previewNewText, recWordCount, repl_verb, original, replaced, countrows);
                                repl_array = result.repl_array;
                                for (const p of result.repl_array) allReplacements.push([p[0], p[1], countrows]);
                                //console.debug("result 2253:", result)
                                replaced = result.replaced;
                                repl_array += result.repl_array;
                                if (replaced) {
                                    recWordCount += result.countreplaced;
                                    repl_verb += result.repl_verb;
                                    //previewElem1.innerHTML = result.previewNewText
                                    previewElem1.innerText = result.previewNewText
                                    previewElem1.TextContent = result.previewNewText
                                    previewElem1.value = result.previewNewText
                                    // we have updatet the text of the first plural, so we need to update the var
                                    previewNewText = result.previewNewText
                                    let g = document.querySelector(`#editor-${row} div.editor-panel__left div.panel-content`);
                                    // if current translation we need to split the rownumber
                                    let newrowId = row.split("-")[0];
                                    textareaElem1 = g.querySelector("textarea#translation_" + newrowId + "_0");
                                    // let editor_text = result.previewNewText.replace("S")
                                    textareaElem1.innerText = result.previewNewText;
                                    textareaElem1.value = result.previewNewText;
                                    // PSS this needs to be improved
                                    let repl = []
                                    let rec = '.,.'
                                    repl.push(rec.split(","))
                                    //rec = ' , '
                                    // repl.push(rec.split(","))
                                    //console.debug("translatedText:",translatedText,repl_array)
                                    // markElements(previewElem1, repl_array, orgText, spellcheckIgnore, repl_array, translatedText);
                                    // 09-09-2022 PSS fix for issue #244
                                    if (currec != null) {
                                        var current = currec.querySelector("span.panel-header__bubble");
                                        var prevstate = current.innerText;
                                        current.innerText = "transFill";
                                    }
                                    // Only update the style if verbs are replaced!!
                                    let wordCount = recWordCount;
                                    let percent = 10;
                                    let toolTip = "";
                                    result = { wordCount, percent, toolTip };
                                    old_status = document.querySelector("#preview-" + row);
                                    updateStyle(textareaElem, result, "", 'True', false, false, row, record, showHistory, true, translatedText, repl_array, prev_trans, old_status, false);
                                }

                                result = replElements(translatedText, previewNewText, replaceVerb, repl_verb, "", original, countrows, spellcheckIgnore);
                                  repl_array = repl_array.concat(result.repl_array);
                                for (const p of result.repl_array) allReplacements.push([p[0], p[1], countrows]);
                                //console.debug("result 2313:", result)
                                replaced = result.replaced;
                                orgText = result.orgText;
                                if (toBoolean(replaced)) {
                                    mypreview.classList.replace("status-current", "status-waiting");
                                    mypreview.classList.add("wptf-translated");
                                    recWordCount + result.countreplaced;
                                    repl_verb += result.repl_verb
                                    //previewElem1.innerHTML = result.previewNewText
                                        previewElem1.TextContent = result.previewNewText
                                    previewElem1.innerText = result.previewNewText
                                    previewElem1.value = result.previewNewText
                                    previewNewText = result.previewNewText;
                                    let g = document.querySelector(`#editor-${row} div.editor-panel__left div.panel-content`);
                                    // if current translation we need to split the rownumber
                                    let newrowId = row.split("-")[0];
                                    textareaElem1 = g.querySelector("textarea#translation_" + newrowId + "_0");
                                    textareaElem1.innerText = translatedText;
                                    textareaElem1.value = previewNewText;
                                    // Highlight all keywords found in the page, so loop through the replacement array
                                    // 16-04-2023 fix for issue #293 marking of replaced words did not work anymore
                                    markElements(previewElem1, repl_array, orgText, spellcheckIgnore, repl_array, translatedText, newrowId);
                                }

                            }
                            // here is plural 2

                            if (previewElem2 != null) {
                                previewNewText = previewElem2.innerText;
                                translatedText = previewElem2.innerText;

                                if (translatedText != "No suggestions") {
                                    result = check_start_end(translatedText, previewNewText, recWordCount, repl_verb, original, replaced, countrows);
                                    repl_array = result.repl_array;
                                    for (const p of result.repl_array) allReplacements.push([p[0], p[1], countrows]);
                                    //console.debug("result 2345:", result)
                                    replaced = result.replaced;
                                    repl_array += result.repl_array;
                                    if (replaced) {
                                        mypreview.classList.replace("status-current", "status-waiting");
                                        mypreview.classList.add("wptf-translated");
                                        recWordCount + result.countReplaced;
                                        repl_verb += result.repl_verb;
                                        //previewElem2.innerHTML = result.previewNewText
                                        previewElem2.TextContent = result.previewNewText
                                        previewElem2.innerText = result.previewNewText
                                        previewElem2.value = result.previewNewText
                                        // we have updatet the text of the first plural, so we need to update the var
                                        previewNewText = result.previewNewText
                                        let g = document.querySelector(`#editor-${row} div.editor-panel__left div.panel-content`);
                                        // if current translation we need to split the rownumber
                                        let newrowId = row.split("-")[0];
                                        textareaElem1 = g.querySelector("textarea#translation_" + newrowId + "_1");
                                        textareaElem1.innerText = result.previewNewText;
                                        textareaElem1.value = result.previewNewText;
                                        // PSS this needs to be improved
                                        let repl = []
                                        let rec = '.,.'
                                        repl.push(rec.split(","))

                                        //markElements(previewElem, repl_array, orgText, spellcheckIgnore, repl_array, translatedText);
                                        // 09-09-2022 PSS fix for issue #244
                                        if (currec != null) {
                                            var current = currec.querySelector("span.panel-header__bubble");
                                            var prevstate = current.innerText;
                                            current.innerText = "transFill";
                                        }
                                        // Only update the style if verbs are replaced!!
                                        let wordCount = recWordCount;
                                        let percent = 10;
                                        let toolTip = "";
                                        result = { wordCount, percent, toolTip };
                                        old_status = document.querySelector("#preview-" + row);
                                        updateStyle(textareaElem, result, "", 'True', false, false, row, record, showHistory, true, translatedText, repl_array, prev_trans, old_status, false);

                                    }
                                    result = replElements(translatedText, previewNewText, replaceVerb, repl_verb, "", original, countrows, spellcheckIgnore);
                                    repl_array = repl_array.concat(result.repl_array);
                                    for (const p of result.repl_array) allReplacements.push([p[0], p[1], countrows]);
                                    replaced = result.replaced;
                                    orgText = result.orgText;
                                    if (replaced) {
                                        recWordCount += result.countreplaced;
                                        repl_verb += result.repl_verb
                                       // previewElem2.innerHTML = result.previewNewText
                                        previewElem2.innerText = result.previewNewText
                                        previewElem2.TextContent = result.previewNewText
                                        previewElem2.value = result.previewNewText
                                        previewNewText = result.previewNewText;
                                        let g = document.querySelector(`#editor-${row} div.editor-panel__left div.panel-content`);
                                        // if current translation we need to split the rownumber
                                        let newrowId = row.split("-")[0];
                                        textareaElem1 = g.querySelector("textarea#translation_" + newrowId + "_1");
                                        textareaElem1.innerText = translatedText;
                                        textareaElem1.value = previewNewText;
                                        // Highlight all keywords found in the page, so loop through the replacement array
                                        // 16-04-2023 fix for issue #293 marking of replaced words did not work anymore
                                        markElements(previewElem2, repl_array, orgText, spellcheckIgnore, repl_array, translatedText, newrowId);
                                    }
                                }
                            }
                            else {
                                console.debug("We do not have a second text within the plural")
                            }
                        }
                        if (replaced) {
                            // Only update the style if verbs are replaced!!
                            let wordCount = recWordCount;
                            let percent = 10;
                            let toolTip = "";
                            result = { wordCount, percent, toolTip };
                            old_status = document.querySelector("#preview-" + newrowId);
                            //console.debug("checkpage:",old_status)
                            // console.debug("checkpage nameDiff:",nameDiff)
                            let showName = false
                            updateStyle(textareaElem, result, "", 'True', showName, nameDiff, row, record, showHistory, true, translatedText, repl_array, prev_trans, old_status, false);
                        }
                    }
                    if (toTranslate == false) {
                        showName = true;
                        nameDiff = false
                    }
                    else {
                        showName = false;
                    }
                    if (showName == true) {
                        let originalElem = document.querySelector("#preview-" + row + " .original");
                        nameDiff = isExactlyEqual(translatedText, originalElem.innerText)
                        showNameLabel(originalElem, row, nameDiff)
                    }

                }
            }
            //console.debug("we are done with all")
            // ===== completion — always runs, exactly once =====
            let repldone = __("Replace verbs done: ");
            let repltext = __(" replaced words<br>");
            //console.debug("repl_verb:", countreplaced)
            // after the loop:
            const replReport = allReplacements
            .map(([from, to, row]) => `${row} : ${from}->${to}`)
              .join("<br>");
           
            messageBox("info", repldone + recWordCount + repltext + "<br>" + replReport);
            const bar = document.querySelector(".indeterminate-progress-bar");
            if (bar) bar.style.display = "none";
            
            const doneButton = document.querySelector(".wptfNavBarCont a.check_translation-button");
            doneButton.innerText = "Checked";
            doneButton.className = "check_translation-button ready";

            
            if (PlaceholderLog.length > 0) {
             // console.debug("PlaceholderLog:", PlaceholderLog)
              showPlaceholderLog()
            }
            //await sleep(20000); // wait 10000ms before the next record
        }
        else {
            messageBox("error", __("Your postreplace verbs are not populated add at least on line!"));
        }     
    } catch (err) {
        console.error("checkPage DIED:", err);
        alert("checkPage died: " + err.message);   // impossible to miss
    }
    
}

//async function reviewTrans() {
 //   if (apikeyOpenAI != "") {
  //     if (translatedText != "") {
            //console.debug("openkey ", apikeyOpenAI)
      //      result = await AIreview(original, destlang, e, apikeyOpenAI, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, false, locale, false, true, translatedText, preview, model, apikeyOpenRouter);
            // console.debug("Result:", result)
      //  }
   // }
//}


async function markElements(preview, replaceVerb, orgText, spellcheckIgnore, repl_array, translatedText,new_row) {
    // Highlight all keywords found in the page, so loop through the replacement array
    //console.debug("replaceverbs array:", repl_array)
    var arr = [];

    // 16-04-2023 fix for issue #293 marking of replaced words did not work anymore
    if (typeof spellcheckIgnore != 'undefined' && spellcheckIgnore.length != 0) {
        spellcheckIgnore = spellcheckIgnore.split('\n').map(l => l.trim()).filter(Boolean);
    }
    else {
        spellcheckIgnore = [];
    }

    // 27-07-2023 PSS we need to escape the double quotes otherwise replacing crashes
    nwText = orgText.toString().replace(/"/g, '\\"')

    let debug = false;
    if (debug == true) {
        console.debug("old text:", translatedText)
        console.debug("new text:", orgText)
        console.debug("nwText:", nwText);
        console.debug("preview:", preview);
    }

    if (typeof repl_array != "undefined" && typeof nwText != 'undefined') {
        for (let i = 0; i < repl_array.length; i++) {
            const from = repl_array[i][0];
            const to   = repl_array[i][1];

            if (typeof to === 'undefined') continue;

            // Skip entries whose search word is in the ignore list
            // (fixed: was indexing replaceVerb[i] instead of repl_array[i])
            if (spellcheckIgnore.length > 0 &&
                typeof spellcheckIgnore.find(el => el === from) !== 'undefined') {
                continue;
            }

            // Mark when the replacement result is present in the current text,
            // or the search text was present in the original.
            // (fixed: sentence rearrangements/case fixes are not in orgText,
            //  so checking only nwText skipped them)
            //if (translatedText != 'undefined') {
            if (toBoolean(DebugMode)) {
                console.debug("checking markElements: from:", from, "to:", to, "translatedText:", translatedText, "nwText:", nwText)
            }
            if (translatedText.includes(to) || nwText.includes(from)) {
                    // (fixed: removed the character-strip regex — it corrupted
                    //  sentences like '%s uit winkelwagen verwijderen' so they
                    //  could never be found by highlight)
               let high = to.trim();

                    // do not push empty strings or single brackets!
               if (high !== '' && high !== '[' && high !== ']') {
                    arr.push(high);
               }
            }
            //}
        }

        // PSS we found everything to mark, so mark it issue #157
        // (fixed: moved out of the loop — one highlight call for all marks)
        
        if (arr.length > 0) {
            //console.debug("arr:", arr)
            highlight(preview, arr);
            if (toBoolean(DebugMode)) {
                console.debug("in document?", document.contains(preview),
                    "marks:", preview.querySelectorAll('.highlight').length);
                const mark_row = document.querySelector("#preview-" + new_row);   // adjust id
                console.debug("row:", mark_row)
                const orig = mark_row.querySelector("td.original");        // original cell
                const trans = mark_row.querySelector("td.translation");    // translation cell

                console.debug("ORIGINAL cell:");
                console.debug("  innerHTML:  ", orig?.innerHTML);
                console.debug("  innerText:  ", JSON.stringify(orig?.innerText));
                console.debug("  textContent:", JSON.stringify(orig?.textContent));

                console.debug("TRANSLATION cell:");
                console.debug("  innerHTML:  ", trans?.innerHTML);
                console.debug("  innerText:  ", JSON.stringify(trans?.innerText));
                console.debug("  textContent:", JSON.stringify(trans?.textContent));
            }
        }
    }
    else {
        console.debug("no org")
    }

    // NOTE: 'repl_array = []' here only cleared the local reference, never the
    // caller's array — removed. The per-line reset is 'repl_array.length = 0'
    // at the call site in checkPage, which you already have.
   // console.debug("markElements done, repl_array length:", repl_array.length)
}
async function markElements_previous(preview, replaceVerb, orgText, spellcheckIgnore, repl_array, translatedText) {
    // Highlight all keywords found in the page, so loop through the replacement array
    //console.debug("replaceverbs array:",repl_array)
    var arr = [];
    var debug = false;

    // 16-04-2023 fix for issue #293 marking of replaced words did not work anymore
    if (typeof spellcheckIgnore != 'undefined' && spellcheckIgnore.length != 0) {
        spellcheckIgnore = spellcheckIgnore.split('\n');
    }
    else {
        spellcheckIgnore = [];
    }
    if (typeof repl_array != 'undefined') {
        //  console.debug("we are in markelements:",repl_array)
    }
    // 27-07-2023 PSS we need to escape the double quotes otherwise replacing crashes
    nwText = orgText.toString().replace(/"/g, '\\"')
    if (debug == true) {
        console.debug("old text:", translatedText)
        console.debug("new text:", orgText)
        console.debug("nwText:", nwText);
        console.debug("preview:", preview);
        console.debug("repl_array:", repl_array);
    }

    if (typeof repl_array != "undefined") {
        if (typeof nwText != 'undefined') {
            for (let i = 0; i < repl_array.length; i++) {
                // Check if we need to mark the verb
                // 16-04-2023 fix for issue #293 marking of replaced words did not work anymore
                if (spellcheckIgnore.length == 0) {
                    //console.debug("we are in no spellcheckIgnore", repl_array[i][0])
                    if (nwText.includes(repl_array[i][0])) {
                        //console.debug("newText includes:", repl_array[i][0], "two:" + repl_array[i][1])
                        high = repl_array[i][0];
                        if (typeof high != 'undefined') {
                            if (high != " ") {
                                // 09-08-2023 PSS removed the backslash from the regex, otherwise it is not marked
                                high = high.replace(/[&\#,+()$~%'":*<>{}]/g, '')
                                high = high.trim();
                                //console.debug("high:",high)
                            }
                            // push the verb into the array
                            // but do not push single brackets !
                            if (high != '[' && high != ']') {
                                arr.push(high);
                                // console.debug("array:", arr)
                            }
                        }
                    }
                }
                else {
                    if (typeof spellcheckIgnore != 'undefined' && typeof (spellcheckIgnore.find(element => element == replaceVerb[i][0])) == 'undefined') {
                        // console.debug("We are with spellcheckignore")
                        if (nwText.includes(repl_array[i][0])) {
                            // console.debug("highlight:", replaceVerb[i][1])
                            high = repl_array[i][0];
                            high = high.replace(/[&\#,+()$~%'":*<>{}]/g, '')
                            high = high.trim();
                            if (high != "") {
                                // push the verb into the array
                                // but do not push single brackets !
                                if (high != '[' && high != ']') {
                                    arr.push(high);
                                }
                            }
                        }
                    }
                }

                // PSS we found everything to mark, so mark it issue #157
                //console.debug("array:",arr)
                if (arr.length > 0) {
                    //console.debug("arr:",arr)
                    highlight(preview, arr);
                }
            }

        }
        else {
            //   console.debug("newTextin inmark:", newText)
            //    console.debug("translatedText inmark:", translatedText)
        }
    }
    else {
        console.debug("no org")
    }
}

function replElements(
    translatedText,
    previewNewText,
    replaceVerb,
    repl_verb,        // kept in signature for compatibility — IGNORED
    countreplaced,    // kept in signature for compatibility — IGNORED
    original,
    countrows,
    spellcheckIgnore
) {
    var replaced = false;
    var orgText = translatedText;
    var repl_array = [];
    let myVerb = "";        // fresh delta per call
    let myCount = 0;        // fresh delta per call

    // --- Stap 1: vervangingen volgens replaceVerb ---
    for (let i = 0; i < replaceVerb.length; i++) {
        replaceVerb[i][0] = replaceVerb[i][0].replaceAll("&#44;", ",");
        const searchWord = replaceVerb[i][0];
        const replacement = replaceVerb[i][1];

        if (translatedText.includes(searchWord)) {
            if (!CheckUrl(translatedText, searchWord)) {
                const wordRegex = new RegExp(escapeRegExp(searchWord), 'g');

                const replacer = (match, offset, fullString) => {
                    const before = fullString.slice(0, offset);
                    const isSentenceStart =
                        /^\s*$/.test(before) ||
                        /[.?!]\s*$/.test(before) ||
                        /[.?!]\s*\(\s*$/.test(before);
                    const startsWithCapital =
                        match.charAt(0) !== match.charAt(0).toLowerCase();
                    return (isSentenceStart && startsWithCapital) ? match : replacement;
                };

                const newTranslated = translatedText.replace(wordRegex, replacer);

                if (newTranslated !== translatedText) {
                    previewNewText = previewNewText.replace(wordRegex, replacer);
                    myVerb += countrows + " : " + searchWord + "->" + replacement + "<br>";
                    repl_array.push([searchWord, replacement]);
                    myCount++;
                    replaced = true;
                }
                translatedText = newTranslated;
            }
        }
    }

    // --- Stap 2: koppeltekens check ---
    let lines = [];
    if (typeof spellcheckIgnore !== "undefined") {
        lines = spellcheckIgnore.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    }

    translatedText.split(' ').forEach(word => {
        if (word === "->") return;
        let normalizedWord = word.replace(/[\u2010\u2011\u2012\u2013\u2014]/g, "-");
        let strippedWord = normalizedWord.replace(/[.:;!?\,]+$/g, "");
        let firstPart = strippedWord.split("-")[0];
        if (firstPart.startsWith("(")) firstPart = firstPart.substr(1);

        if (lines.some(ignore => firstPart === ignore)) {
            if (normalizedWord.includes("-") && normalizedWord !== "--" && normalizedWord !== "-") {
                let newWord = normalizedWord.replace(/-/g, " ");
                let hyphenCount = (normalizedWord.match(/-/g) || []).length;

                translatedText = translatedText.replaceAll(normalizedWord, newWord);
                previewNewText = previewNewText.replaceAll(normalizedWord, newWord);
                repl_array.push([normalizedWord, newWord]);
                myVerb += countrows + " : " + normalizedWord + "->" + newWord + "<br>";
                myCount += hyphenCount;
                replaced = true;
            }
        }
    });

    return {
        replaced,
        previewNewText,
        translatedText,
        countreplaced: myCount,   // NUMBER, this call's delta only
        orgText,
        repl_verb: myVerb,        // this call's lines only
        repl_array
    };
}
function check_start_end(translatedText, previewNewText, counter, repl_verb, original, replaced, myrow,mycontext ="") {
    repl_array = [];
    var mark;
    

    if (toBoolean(DebugMode)) {
        console.debug("value1:", "'" + translatedText + "'")
        console.debug("value2:", previewNewText)
        console.debug("value3:", "countreplaced: ", counter)
        console.debug("value4:" + "repl_verb: ", repl_verb)
        console.debug("value5:" + "original: ", original)
        console.debug("value6:", replaced)
        console.debug("value7:", myrow)
        console.debug("value8:",no_period)
    }
    countReplaced = Number(counter)
    
    if (previewNewText != "No suggestions") {
        if (original.startsWith(" ")) {
            // console.debug("Original starts with blanc!"+ original);
            if (!previewNewText.startsWith(" ")) {
                //  console.debug("Preview does not start with blanc!", previewNewText);
                previewNewText = " " + previewNewText;
                translatedText = " " + translatedText;
                replaced = true;
                repl_verb += myrow + " :blanc before added" + "<br>";
                countReplaced++;
            }
        }
        if (original.endsWith("  ")) {
            if (toBoolean(DebugMode)) { console.debug("Original ends with double blanc!" + "'" + original + "'") };
            if (!previewNewText.endsWith("  ")) {
                // remove any blank at the end of the preview before adding two blanks, otherwise we can end up with three blanks at the end
                previewNewText = previewNewText.replace(/ +$/, '');
                translatedText = translatedText.replace(/ +$/, '');
                //  console.debug("Preview does not end with double blanc!", previewNewText);
                previewNewText = previewNewText + "  ";
                translatedText = translatedText + "  ";
                repl_verb += myrow + ": blancs after added" + "<br>";
                countReplaced++;
                replaced = true;
            }
        }

        if (original.endsWith(" ")) {
            //console.debug("Original end with blanc!" + original);
            // console.debug("Preview:",previewNewText);
            if (!previewNewText.endsWith(" ")) {
                //  console.debug("Preview does not end with blanc!", previewNewText);
                previewNewText = previewNewText + " ";
                translatedText = translatedText + " ";
                repl_verb += myrow + ": blanc after added" + "<br>";
                countReplaced++;
                replaced = true;
            }
        }

        if (previewNewText.startsWith(" ")) {
            if (!original.startsWith(" ")) {
                // console.debug("Original does not start with blanc!", '"' + original + '"');
                previewNewText = previewNewText.substring(1, previewNewText.length);
                translatedText = translatedText.substring(1, translatedText.length);
                replaced = true;
                repl_verb += myrow + ": blanc before removed" + "<br>";
                countReplaced++;
                //countreplaced++;
            }
        }

        if (previewNewText.endsWith(" ")) {
           // console.debug("preview:","[",previewNewText,"]")
            if (!original.endsWith(" ")) {
                previewNewText = (previewNewText.substring(0, previewNewText.length - 1));
                translatedText = translatedText.substring(0, translatedText.length - 1);
                repl_verb += myrow + ": blanc after removed" + "<br>";
                //  console.debug("repl_verb:", repl_verb)
                countReplaced++;
                replaced = true;
            }
        }
        // 29-07-2023 PSS we need to check if the original does not end with three dots otherwise one period will be added or removed
        if (!original.endsWith('\u2026') && !original.endsWith('\u002e\u002e\u002e')) {
            if (!toBoolean(no_period)) {
                if (original.endsWith(".")) {
                    if (!previewNewText.endsWith(".")) {

                        previewNewText = previewNewText + "."
                        translatedText = translatedText + ".";
                        repl_verb += myrow + " '.' " + "->" + "added" + "<br>";
                        let verb = myrow + " '.' " + "->" + "added" + "<br>";
                        mark = "."
                        repl_array.push([mark, mark])
                        countReplaced++;
                        replaced = true;
                    }
                }
            }
            else {
                // If there is a period in the translation and no_period is true we need to remove it
                if (original.endsWith(".")) {
                    if (previewNewText.endsWith(".")) {
                        //console.debug("Removing period from translation because no_period is true")
                        previewNewText = (previewNewText.substring(0, previewNewText.length - 1));
                        translatedText = translatedText.substring(0, translatedText.length - 1);
                    }
                }
            }
        }
        // 29-07-2023 PSS we need to check if the original does not end with three dots otherwise one period will be added or removed
        //console.debug("before remove period check original previewNewText:", previewNewText) 
        //console.debug("before remove period check original translatedText:", translatedText) 
        if (!original.endsWith('\u2026') && !original.endsWith('\u002e\u002e\u002e')) {
            if (previewNewText.endsWith(".")) {
                if (!original.endsWith(".")) {
                    //console.debug("Removing period from translation because original does not end with a period")
                    previewNewText = previewNewText.substring(0, previewNewText.length - 1);
                    translatedText = translatedText.substring(0, translatedText.length - 1);
                    repl_verb += myrow + " '.' " + "->" + "removed" + "<br>";
                    countReplaced++;
                    replaced = true;
                }
            }
        }
       // console.debug("after remove period check original previewNewText:", previewNewText)
       //console.debug("after remove period check original translatedText:", translatedText)
        if (original.endsWith(":")) {
            if (!previewNewText.endsWith(":")) {
                previewNewText = previewNewText + ":";
                if (!translatedText.endsWith(':')) {
                    translatedText = translatedText + ":";
                }
                // repl_verb += myrow + ": ':' after added" + "<br>";
                let verb = myrow + ": ':' after added" + "<br>";
                repl_verb += myrow + ": " + '->' + "':' after added" + "<br>"
                mark = ":"
                repl_array.push([mark, mark])
                countReplaced++;
                replaced = true;
            }
        }
        if (!original.endsWith(":")) {
            if (previewNewText.endsWith(":")) {
                previewNewText = (previewNewText.substring(0, previewNewText.length - 1));
                if (translatedText.endsWith(":")) {
                    translatedText = translatedText.substring(0, translatedText.length - 1);
                }
                let verb = myrow + ": " + '->' + "':' after removed" + "<br>"
                // repl_verb.push(verb);
                repl_verb += myrow + ": " + '->' + "':' after removed" + "<br>"
                countReplaced++;
                replaced = true;
            }
        }
        if (original.endsWith("!")) {
            if (!previewNewText.endsWith("!")) {
                previewNewText = previewNewText + "!";
                translatedText = translatedText + "!";
                repl_verb += myrow + ": '!' after added" + "<br>";
                mark = "!"
                repl_array.push([mark, mark])
                countReplaced++;
                replaced = true;
            }
        }
        if (!original.endsWith("!")) {
            if (previewNewText.endsWith("!")) {
                previewNewText = (previewNewText.substring(0, previewNewText.length - 1));
                translatedText = translatedText.substring(0, translatedText.length - 1);
                // let mark = "!"
                // repl_array.push([mark, mark])
                //repl_verb += myrow + ": " + '->' + "'!' after removed" + "<br>"
                //mark = "!"
                // repl_array.push([mark, mark])
                countReplaced++;
                replaced = true;
            }
        }
        if (original.endsWith("?")) {
            if (!previewNewText.endsWith("?")) {
                previewNewText = previewNewText + "?";
                translatedText = translatedText + "?";
                // repl_verb += myrow + ": ':' after added" + "<br>";
                let verb = myrow + ": '?' after added" + "<br>";
                repl_verb += myrow + ": " + '->' + "'?' after added" + "<br>"
                mark = "?"
                repl_array.push([mark, mark])
                countReplaced++;
                replaced = true;
            }
        }
        if (!original.endsWith("?")) {
            if (previewNewText.endsWith("?")) {
                previewNewText = (previewNewText.substring(0, previewNewText.length - 1));
                translatedText = translatedText.substring(0, translatedText.length - 1);
                let verb = myrow + ": " + '->' + "'?' after removed" + "<br>"
                // repl_verb.push(verb);
                repl_verb += myrow + ": " + '->' + "'?' after removed" + "<br>"
                let question_mark = '?'
                // PSS we cannot mark a removed character
                countReplaced++;
                replaced = true;
            }
        }
        // Make translation to start with same case (upper/lower) as the original.
        //console.debug("check_start_end:", mycontext)
        if ((mycontext || '').trim().toLowerCase() !== 'short day name' && (mycontext || '').trim().toLowerCase() !== 'month name') {
            if (isStartsWithUpperCase(original)) {
                if (!isStartsWithUpperCase(translatedText)) {
                    translatedText = translatedText[0].toUpperCase() + translatedText.slice(1);
                    previewNewText = translatedText[0].toUpperCase() + translatedText.slice(1);
                    repl_verb += myrow + ": " + '->' + "set first char to uppercase" + "<br>"
                    countReplaced++;
                    replaced = true;
                }
            }
            else {
                if (isStartsWithUpperCase(translatedText)) {
                    translatedText = translatedText[0].toLowerCase() + translatedText.slice(1);
                    previewNewText = translatedText[0].toLowerCase() + translatedText.slice(1);
                    repl_verb += myrow + ": " + '->' + "set first char to lowercase" + "<br>"
                    countReplaced++;
                    replaced = true;
                }
            }
        }
        else {
            console.debug("we have a context")
        }
    }
     if (translatedText.endsWith(" .")) {
                    translatedText = translatedText.replace(' .','.');
                }
    // console.debug("After improvements:", translatedText, previewNewText + " countreplaced: " + countReplaced, repl_verb, replaced)
    if (previewNewText == null) {
        previewNewText = translatedText
    }
    //console.debug("check_start_end:",translatedText) 
    return { translatedText, previewNewText, countReplaced, repl_verb, replaced, repl_array }
}
async function populateWithLocal(apikey, apikeyDeepl, apikeyDeepSeek, apikeyMicrosoft, transsel, destlang, postTranslationReplace, preTranslationReplace, formal, convertToLower, DeeplFree, apikeyOpenAI, OpenAIPrompt, OpenAISelect, OpenAITone, OpenAItemp, apikeyClaude, ClaudePrompt, openAiGloss, ClaudModel, apikeyOllama, LocalOllama, ollamaModel, ollamaPrompt, apikeyLingvanex, apikeyGemini, GeminiModel, GeminiPrompt, LMStudioWait, apikeyNLP, apikeyOpenRouter, OpenRouterSelect, apikeygroq, groqSelect, lara_accessKeyId, lara_accessKeySecret) {
    
    //console.time("translation")
    var translate;
    var transtype = "";
    var plural_line = "";
    var plural_present = "";
    var record = "";
    var row = "";
    var preview;
    var pretrans = 'notFound';
    var counter = 0;
    var rowchecked;
    var plural_single_text;
    var is_pte = document.querySelector("#bulk-actions-toolbar-top") !== null;
    var mytransType
    var editor
    var editorElement
    var current
    var myCurr
    var apikeyTranslateio =""
    
    //destlang = "nl"
    parrotActive = 'true';
    //locale = checkLocale();
    //console.debug("replaceVerbs:",postTranslationReplace)
    setPostTranslationReplace(postTranslationReplace, formal);
    setPreTranslationReplace(preTranslationReplace);
    //console.debug("replaceVerbs:", replaceVerb)
    //console.debug("formal:",formal)
    // 19-06-2021 PSS added animated button for translation at translatePage
    let translateButton = document.querySelector(".wptfNavBarCont a.local-trans-button");
    let GlotPressBulkButton = document.getElementById("bulk-actions-toolbar-bottom")
    translateButton.innerText = __("Translating");
    //console.debug("Button classname:", translateButton.className);
    // 30-10-2021 PSS fixed issue #155 let the button spin again when page is already translated
    if (translateButton.className == "local-trans-button") {
        translateButton.className += " started";
    }
    else {
        translateButton.classList.remove("local-trans-button", "started", "translated");
        translateButton.classList.remove("local-trans-button", "restarted", "translated");
        translateButton.className = "local-trans-button restarted";
    }
    myrecCount = document.querySelectorAll("tr.editor")
    tableRecords = document.querySelectorAll("tr.editor div.editor-panel__left div.panel-content").length;
    for (let record of myrecCount) {
    //for (let record of document.querySelectorAll("tr.editor div.editor-panel__left div.panel-content")) {
      //  console.debug("Populatewithlocal record:", record)
        
        transtype = "single";
        myCurr = record.querySelector("div.editor-panel__left div.panel-header");
        mytransType = "none"
        if (myCurr != null) {
            current = await myCurr.querySelector("span.panel-header__bubble");
            var prevstate = current.innerText;
        }
        // 16-08-2021 PSS fixed retranslation issue #118
        //console.debug("record:",record)
        let rowfound  = record.getAttribute("row");
        //console.debug("rowfound:", rowfound,current.innerText)
        if (current.innerText != "waiting" && current.innerText != "current" && current.innerText != "fuzzy") {
            //row = rowfound.split("-")[1];
           // let newrow = rowfound.split("-")[2];
           // if (typeof newrow != "undefined") {
           //     newrowId = row.concat("-", newrow);
           //     row = newrowId;
           // } else {
           //     rowfound = record.querySelector(`div.translation-wrapper textarea`).id;
            //    row = rowfound.split("_")[1];
            // }
           row = rowfound
        }
        else {
            row = rowfound
           // console.debug("after current:",row)
        }
        //console.debug("Row in populateWithLocal:",row)
        editor = document.querySelector(`#editor-${row} div.editor-panel__left div.panel-content`);
        editorElement = editor.querySelector(".foreign-text")
        preview = document.querySelector("#preview-" + row + " td.translation");
        rawPreview = document.querySelector(`#preview-${row}`)
        
       
        let original = record.querySelector("div.editor-panel__left div.panel-content span.original-raw").innerText;
        pluralpresent = document.querySelector(`#preview-${row} .original li:nth-of-type(1) .original-text`);
        if (pluralpresent != null) {
            original = pluralpresent.innerText;
            transtype = "plural";
            plural_line = "1";
        }
        else {
            transtype = "single";
            plural_line = "0";
        }
        const [type, myTranslated] = await determineType(row, record);
       
        //console.debug("type:",type,row)
        switch (type) {

            case 'name':
                counter++;
                // console.debug('Handling a name type...', original);
                // We need to determine the current state of the record
                if (myCurr != null) {
                    var current = await myCurr.querySelector("span.panel-header__bubble");
                    var prevstate = current.innerText;
                }
                //console.debug("in name current:",current)
                translatedText = original;
                //console.debug("we have a local",original,row)
                if (typeof preview == 'undefined') {
                    preview = document.querySelector("#preview-" + row + " td.translation");
                }
                spanmissing = preview.querySelector(" span.missing");
                if (spanmissing != null) {
                    spanmissing.remove();
                }

                plural_line = 0
                transtype = 'single'
                // We need to determine the current state of the record
                if (myCurr != null) {
                    var current = await myCurr.querySelector("span.panel-header__bubble");
                    //var prevstate = current.innerText;
                }
                //    console.debug("before process:",current)           
                await processTransl(original, translatedText, locale, record, row, transtype, plural_line, locale, false, current)

                //  mark_as_translated(row, current, true, preview);
                // We need to nameDiff to false otherwise the label will be red
                let originalElem = document.querySelector("#preview-" + row + " .original");
                let currentTrans = document.querySelector("#preview-" + row + " td.translation.foreign-text");
                let originalTrans = originalElem
                nameDiff = isExactlyEqual(currentTrans, originalElem.innerText)
                //nameDiff = false
                showNameLabel(originalElem,row,nameDiff)
                // We need to set the checkbox here, as processTransl thinks we are in editor
                if (is_pte) {
                    rowchecked = rawPreview.querySelector(".checkbox input");
                }
                else {
                    rowchecked = rawPreview.querySelector(".myCheckBox input");
                }

                if (rowchecked != null) {
                    if (!rowchecked.checked) {
                        rowchecked.checked = true;
                    }
                }
                break;

            case 'pretranslated':
                 
               // console.debug("we have a pretranslated:", original)
               // console.debug("translatedText:", translatedText.length)
                
                   counter++;
                   preview = document.querySelector(`#preview-${row}`);
                   if (preview != null) {
                    spanmissing = preview.querySelector(" span.missing");
                       if (spanmissing != null) {
                          spanmissing.remove();
                        }
                   }
                     // if a plural is present within the pretrans we need to deal with it
                     pluralpresent = document.querySelector(`#preview-${row} .original li:nth-of-type(1) .original-text`);
                     //console.debug("after pluralpresent:", pluralpresent)
                   
                    if (pluralpresent != null) {
                        plural_line = "1"
                        transtype = "plural";
                        // console.debug("We do have a plural with pretranslated")
                        await check_span_missing(row, plural_line);
                        // myURl = rawPreview.getElementsByClassName("url_plural")
                        textareaElem = document.querySelector(`#preview-${row} .translation li:nth-of-type(1)`);
                        plural = pluralpresent.innerText
                        // console.debug("current:",current)
                       
                        //openAiGloss = []
                        deeplGlossary = []
                        spellCheckIgnore = ""
                        //console.debug("before handle_plural:",row)
                        //console.debug("handle_plural 2764:",openAiGloss)

                        await handle_plural(plural, destlang, record, apikey, apikeyDeepl, apikeyDeepSeek, apikeyMicrosoft, apikeyMistral, apikeyOpenAI, apikeyOpenRouter, apikeyClaude, apikeyTranslateio, apikeyNLP, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, DeeplFree, counter, OpenAISelect, OpenRouterSelect, OpenAItemp, spellCheckIgnore, OpenAITone, false, openAiGloss, transsel, deeplGlossary, current, editor, ClaudePrompt, ClaudModel, apikeyOllama, LocalOllama, ollamaModel, ollamaPrompt, apikeyLingvanex, apikeyGemini, GeminiModel, GeminiPrompt, LMStudioWait, apikeygroq, groqSelect,lara_accessKeyId,lara_accessKeySecret, mycontext, DeeplWait,MistralSelect)
                        editorElem = editor.querySelector("textarea.foreign-text");
                        // console.debug("pretranslated before validate:")
                        select = document.querySelector(`#editor-${row} div.editor-panel__right div.panel-content .meta`);
                        //select = next_editor.getElementsByClassName("meta");
                        //console.debug("select 4224:",select)
                        var status = select.querySelector("dd");
                        //console.debug("status:", status,status.value,status.innerText)
                        await validateEntry(destlang, editorElement, false, false, row, locale, record, false, DefGlossary);
                   
                    }
                    else {
                    transtype = "single"
                    // We need to set the preview here as processTransl does not populate it, as it thinks it is in editor
                    // we have no plural, so the translation can be written directly into the previw
                    rawPreview = document.querySelector(`#preview-${row}`)
                    textareaElem = rawPreview.getElementsByClassName("translation foreign-text");
                    let previewNewText = myTranslated;
                   
                    // check if the returned translation does have the same start/ending as the original
                        if (myTranslated != "No suggestions") {
                            translatedText = myTranslated;
                        //translatedText = check_start_end(myTranslated, previewNewText, 0, "", original, "", 0).translatedText
                    }
                    else {
                        translatedText = "No suggestions"
                    }

                    spellCheckIgnore = ""
                    
                    // We need to replace non formal with formal verbs if populating formal with local records
                    if (formal) {
                        mytranslatedText = await replaceVerbInTranslation(original, translatedText, replaceVerb, debug = false, formal)
                    }
                    else {
                        mytranslatedText = translatedText
                    }
                    textareaElem[0].innerText = mytranslatedText
                    textareaElem[0].value = mytranslatedText
                    let myTranslate = await  postProcessTranslation(original, mytranslatedText, replaceVerb, mytranslatedText, "checkEntry", convertToLower, spellCheckIgnore, locale);
                    await processTransl(original, myTranslate, locale, record, row, transtype, plural_line, locale, false, current)
                    editorElem = editor.querySelector("textarea.foreign-text");

                    // Here we add the "local" text into the preview
                    // We need to add it here, as processTranslate thinks it is in the editor
                    var element1 = document.createElement("div");
                    element1.setAttribute("class", "trans_local_div");
                    element1.setAttribute("id", "trans_local_div");
                    element1.appendChild(document.createTextNode(__("Local")));
                    textareaElem[0].appendChild(element1);
                    //preview = document.querySelector(`#preview-${row}`)

                }
                mark_as_translated(row, current, true, rawPreview);
                if (is_pte) {
                    rowchecked = rawPreview.querySelector(".checkbox input");
                }
                else {
                    rowchecked = rawPreview.querySelector(".myCheckBox input");
                }

                if (rowchecked != null) {
                    if (!rowchecked.checked) {
                        rowchecked.checked = true;
                    }
                }

                break;
            case 'URL':
                counter++;
                //console.debug('Handling a URL type...',type);
                translatedText = original;
                //console.debug("we have a local",original,row)
                if (typeof preview == 'undefined') {
                    preview = document.querySelector("#preview-" + row + " td.translation");
                }
                spanmissing = preview.querySelector(" span.missing");
                if (spanmissing != null) {
                    spanmissing.remove();
                }

                // We need to determine the current state of the record
                if (myCurr != null) {
                    var current = await myCurr.querySelector("span.panel-header__bubble");
                    var prevstate = current.innerText;
                }
                plural_line = 0
                transtype = 'single'
                await processTransl(original, translatedText, locale, record, row, transtype, plural_line, locale, false, current)
                // console.debug("We mark row:",row,rawPreview)
                mark_as_translated(row, current, true, rawPreview);
                break;
            
            case 'plural':
                //counter++;
                // console.log('Handling a plural type...');
                // preview = document.querySelector(`#preview-${row}`);
                spanmissing = preview.querySelector(" span.missing");
                if (spanmissing != null) {
                    spanmissing.remove();
                }
                pluralpresent = document.querySelector(`#preview-${row} .original li:nth-of-type(1) .original-text`);
                if (pluralpresent != null) {
                    // original = pluralpresent.innerText;
                    plural = pluralpresent.innerText
                    transtype = "plural";
                    plural_line = "1";
                }
                else {
                    transtype = "single";
                    plural_line = "0";
                }
                transtype = "plural"
                //console.debug("we start handling the plural:", plural)
                plural_line = "1"
               // check_span_missing(row, plural_line);
               // await handle_plural(plural, destlang, record, apikey, apikeyDeepl, apikeyOpenAI, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, DeeplFree, counter, OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, false, openAiGloss, transsel, deeplGlossary, current, editor)
                editorElem = editor.querySelector("textarea.foreign-text");

              //  await validateEntry(destlang, editorElement, "", false, row, locale, record, false, DefGlossary);
                break;
       
    }

        // We need to determine the current state of the record
        if (myCurr != null) {
            var current = myCurr.querySelector("span.panel-header__bubble");
            var prevstate = current.innerText;
        }
        //14-09-2021 PSS changed the class to meet GlotDict behavior
        var currentClass = document.querySelector(`#editor-${row}`);
        var preview = document.querySelector(`#preview-${row}`);
        if (pretrans != 'notFound') {
            //currentClass.classList.remove("untranslated", "no-translations", "priority-normal", "no-warnings");
            currentClass.classList.add("wptf-translated");
            currentClass.classList.replace("no-translations", "has-translations");
            currentClass.classList.replace("untranslated", "status-waiting");
            //prevcurrentClass.classList.remove("untranslated", "no-translations", "priority-normal", "no-warnings");
            preview.classList.replace("no-translations", "has-translations");
            preview.classList.replace("untranslated", "status-waiting");
            preview.classList.replace("status-fuzzy", "status-waiting");
            preview.classList.add("wptf-translated");

        }
        else {
            // We need to adept the class to hide the untranslated lines
            // Hiding the row is done through CSS tr.preview.status-hidden 
            preview.classList.replace("untranslated", "status-hidden");
        }
    }
    // Translation completed  
    translateButton = document.querySelector(".wptfNavBarCont a.local-trans-button");
    //translateButton.className.remove("started");
    translateButton.classList.remove("started")
    translateButton.className += " translated";
    translateButton.innerText = __("Translated");
    parrotActive = 'false';
    let found = __("We have found: ");
    let locrec = __("local records")
    toastbox("info", __("We have found: ") + counter + __("local records", "3500"));
    if (GlotPressBulkButton != null) {
        if (counter > 0) {
            let button = GlotPressBulkButton.getElementsByClassName("button")
            button[0].disabled = true;
        }
    }

}



const throttleFunction = (preview, lastExecution, throttleDuration) => {
    const currentTime = Date.now();
    editoropen = preview.getElementsByClassName("action edit");
    // console.debug("editoropen:",editoropen)
    if (currentTime - lastExecution >= throttleDuration) {
        lastExecution = currentTime;
        if (typeof editoropen !== "undefined" && editoropen !== null) {
            editoropen[0].click();
            return Promise.resolve("Open");
        } else {
            return Promise.reject("Closed");
        }
    }
};

// Call the throttleFunction when needed
function openEditor(preview) {
    var lastExecution = 0;
    var throttleDuration = 0; // Throttle duration in milliseconds
    throttleFunction(preview, lastExecution, throttleDuration).then(result => {
        //console.debug("Editor open!")
        return "Open"
    }).catch(error => {
        console.debug(error);
    });
}



// Part of the solution issue #204
async function fetchsuggestions(row) {
    var timeoutID
    setTimeout(async function () {
        myTM = await document.querySelector(`#editor-${row} div.editor-panel__left div.panel-content .suggestions-wrapper`);
        return myTM;
    }, 800);
    clearTimeout(timeoutID)
}

function waitForElements(rowNumber, class1, class2, interval = 500, timeout = 5000) {
    return new Promise((resolve, reject) => {
        const startTime = Date.now();
        function checkElements() {
            const row = document.querySelector(`tr[id^="editor"][row="${rowNumber}"]`);
            if (!row) {
                if (Date.now() - startTime > timeout) return reject("Timeout: Row not found");
                return setTimeout(checkElements, interval);
            }
            // Find the <ul> element dynamically within the row
            const suggestionsList = row.querySelector("ul.suggestions-list");
            if (!suggestionsList) {
                if (Date.now() - startTime > timeout) return reject("Timeout: Suggestions list not found");
                return setTimeout(checkElements, interval);
            }
            // Find the <li> elements inside the <ul>
            const elements = suggestionsList.querySelectorAll(`li.${class1}, li.${class2}`);
            if (elements.length > 0) {
                resolve(elements);
            } else if (Date.now() - startTime < timeout) {
                setTimeout(checkElements, interval);
            } else {
                reject("Timeout: Elements not found");
            }
        }

        checkElements();
    });
}

function findSuggestionsListIndex(collection) {
    //console.debug("collection:",collection.children)
    if (typeof collection != 'undefined') {
        collection = collection.children
        // console.debug("collection:",collection)
        for (let i = 0; i < collection.length; i++) {
            // console.debug(`Checking index ${i}:`, collection[i].tagName, collection[i].classList); // Debugging line
            if (collection[i].classList.contains("suggestions-list")) {
                //console.debug("we found it :",i)
                //console.debug("list:",collection[i])
                return i; // Return the index when found
            }
        }
    }
    return -1; // Return -1 if not found
}

// Part of the solution issue #204

function fetchli(result, editor, row, postTranslationReplace, preTranslationReplace, convertToLower, formal, spellIgnore, locale, TMtreshold, TMswitch) {
    var res;
    //var myres;
    var ulfound;
    var lires;
    var newres;
    var liscore;
    var APIScore = 'None';
    var liSuggestion;
    var TMswitch = localStorage.getItem('switchTM')
    var textFound = "No suggestions";
    var original;
    var DeepLres;
    var OpenAIres;
    var treshold = TMtreshold;
    // We need to prepare the replacement list
    //console.debug("we are fetching li:",editor,row,result)
    setPostTranslationReplace(postTranslationReplace, formal);
    return new Promise((resolve, reject) => {
        //res = elementReady(`#editor-${row} .suggestions__translation-memory.initialized`);
        //console.debug("resli editor:", editor)
        const myres = document.querySelector(`#editor-${row} .suggestions__translation-memory.initialized`);
        editor = document.querySelector(`#editor-${row}`)
        //console.debug("myres:",myres)
        //setTimeout(async function () {
        original = editor.querySelector(`#editor-${row} div.editor-panel__left`);
        original = original.querySelector("span.original-raw").innerText;

        //result = result.children
        collection = result
        index = findSuggestionsListIndex(collection);
        // console.debug("Index of <suggestions-list>:", index);
        if (index != -1) {
            // console.debug("result in li:",result.children[index])
            newres = result.children[index]
        }
        //nosuggest= result[1].innerText
        //console.debug("nosuggest:",nosuggest)
        //  newres =  myres.getElementsByClassName("suggestions-list");
        if (typeof newres != 'undefined') {
            //console.debug("newres:",newres)
        }
        //console.debug("result:",result)
        //if (newres !== null && newres.length != 0) {
        //if (nosuggest !="No suggestions."){   
        if (typeof newres != 'undefined' && newres.length != 0) {
            APIScore = editor.querySelector(`div.translation-suggestion.with-tooltip.openai`)
            if (APIScore != null) {
                APIScore = "OpenAI"
            }
            else {
                APIScore = editor.querySelector(`div.translation-suggestion.with-tooltip.deepl`)
                if (APIScore != null) {
                    APIScore = "DeepL"
                }
                else {
                    APIScore = "None"
                }
            }
            // Get the li list from the suggestions
            lires = result
            // console.debug(lires.querySelector('ul.suggestions-list'))
            if (lires != null) {
                liscore = editor.querySelector(`span.translation-suggestion__score`);
                //console.debug("liscore:",liscore)
                if (TMswitch == 'false') {
                    if (liscore != null) {
                        if (TMswitch != 'true') {
                            liscore = liscore.innerText;
                            liscore = Number(liscore.substring(0, liscore.length - 1))
                            //console.debug("liscore:", liscore)
                            //console.debug("lires:", lires)
                            if (liscore == 100) {
                                //liSuggestion = lires[1]
                                //console.debug("liSuggestion:",liSuggestion)
                                liSuggestion = lires.querySelector(`span.translation-suggestion__translation`)
                                //console.debug("lisuggestion:",liSuggestion.innerText)
                                if (liSuggestion != null) {
                                    textFound = liSuggestion.innerHTML;
                                    textFoundSplit = textFound.split("<span")[0]
                                    //console.debug("suggestion >90:", textFoundSplit)
                                }
                                if (textFoundSplit != null) {
                                    textFound = textFoundSplit;
                                }
                                else {
                                    textFound = liSuggestion.innerText;
                                }
                            }
                            else if (liscore >= treshold && liscore < 100) {
                                //liSuggestion = lires[2]
                                liSuggestion = lires.querySelector(`span.translation-suggestion__translation`);
                                // We need to fetch Text otherwise characters get converted!!
                                // GlotPress can indicate differences between the original
                                // So we need to remove the indication
                                if (typeof liSuggestion != 'undefined') {
                                    textFound = liSuggestion.innerHTML;
                                    textFoundSplit = textFound.split("<span")[0]
                                    //console.debug("suggestion >90:",textFoundSplit)
                                    if (textFoundSplit != null) {
                                        textFound = textFoundSplit;
                                    }
                                    else {
                                        textFound = liSuggestion.innerText;
                                    }
                                }
                                else {
                                    textFound = 'No suggestion';
                                }
                            }

                            else if (APIScore == "OpenAI") {
                                OpenAIres = editor.querySelector(`#editor-${row} div.translation-suggestion.with-tooltip.openai`);
                                if (OpenAIres != null) {
                                    liSuggestion = OpenAIres.querySelector(`span.translation-suggestion__translation`);
                                    textFound = liSuggestion.innerText
                                }
                                else {
                                    // console.debug("OpenAIres == null!")
                                    textFound = "No suggestions";
                                }
                            }
                            else if (APIScore == "DeepL") {
                                DeepLres = editor.querySelector(`div.translation-suggestion.with-tooltip.deepl`);
                                if (DeepLres != null) {
                                    liSuggestion = DeepLres.querySelector(`span.translation-suggestion__translation`);
                                    textFound = liSuggestion.innerText
                                }
                                else {
                                    //  console.debug("DeepLres == null!")
                                    textFound = "No suggestions";
                                    //resolve(textFound);
                                }
                            }
                            else if (APIScore != 'OpenAI' && APIScore != "Deepl" && liscore < treshold) {
                                //console.debug("There are no suggestions!")
                                textFound = "No suggestions";
                            }
                        }
                        // We do have no suggestions!
                        else {
                            if (APIScore == "OpenAI") {
                                OpenAIres = editor.querySelector(`#editor-${row} div.translation-suggestion.with-tooltip.openai`);
                                if (OpenAIres != null) {
                                    liSuggestion = OpenAIres.querySelector(`span.translation-suggestion__translation`);
                                    textFound = liSuggestion.innerText
                                }
                                else {
                                    // console.debug("OpenAIres == null!")
                                    textFound = "No suggestions";
                                }
                            }
                            else if (APIScore == "DeepL") {
                                DeepLres = editor.querySelector(`div.translation-suggestion.with-tooltip.deepl`);
                                if (DeepLres != null) {
                                    liSuggestion = DeepLres.querySelector(`span.translation-suggestion__translation`);
                                    textFound = liSuggestion.innerText
                                }
                                else {
                                    // console.debug("DeepLres == null!")
                                    textFound = "No suggestions";
                                    //resolve(textFound);
                                }
                            }
                            else if (APIScore == null) {
                                textFound = "No suggestions"
                            }
                        }
                        //sometimes we have a second <span> within the text, we need to drop thatOpenAI
                        //console.debug("li result:", lires[0].querySelector(`span.translation-suggestion__translation`);
                        // PSS made a fix for issue #300

                        //textFound = textFound.split("<span")[0]
                        textFound = unEscape(textFound)
                        // console.debug("before postprocess:"," '"+original+"' ",textFound,spellIgnore)
                        // We need to convert to lower if that is setconveert
                        // console.debug("convert in fetchli:",convertToLower)
                        if (convertToLower == true) {
                            textFound = convert_lower(textFound, spellIgnore)
                        }
                        else {
                            textFound = check_hyphen(textFound, spellIgnore);
                        }
                        //textFound = await postProcessTranslation(original, textFound, replaceVerb, "", "", convertToLower, spellIgnore,locale)
                        if (textFound == "") {
                            // console.debug("liSuggestion present but no result from postProcessTranslation!")
                            textFound = "No suggestions";
                            resolve({ textFound, APIScore });
                        }
                        resolve({ textFound, APIScore });
                    }
                    else {
                        textFound = "No suggestions"
                        resolve({ textFound, APIScore });
                    }
                }
                else {
                    //console.debug("We have a foreighn")
                    textFound = "Foreighn"
                    newres = editor.querySelector(`#editor-${row} .suggestions__other-languages.initialized .suggestions-list`);
                    if (newres !== null) {
                        // Get the li list from the foreighn suggestions
                        lires = newres.getElementsByTagName("li");
                        liSuggestion = lires[0].querySelector(`span.translation-suggestion__translation`);
                        // We need to fetch Text otherwise characters get converted!!
                        textFound = liSuggestion.innerHTML
                        textFound = textFound.split("<span")[0]
                        textFound = unEscape(textFound)
                        if (textFound == "") {
                            textFound = "No suggestions";
                            resolve({ textFound, APIScore });
                        }
                        else {
                            // We need to convert to lower if that is setconveert
                            if (convertToLower == true) {
                                textFound = convert_lower(textFound, spellIgnore)
                            }
                            else {
                                textFound = check_hyphen(textFound, spellIgnore);
                            }
                            resolve({ textFound, APIScore });
                        }
                    }
                    else {
                        textFound = "No suggestions"
                        resolve({ textFound, APIScore });
                    }
                    resolve({ textFound, APIScore})
                }

            }
            else {
                textFound = "No suggestions"
                resolve({ textFound, APIScore });
            }

        }
        else {
            if (TMswitch == "true") {
                newres = editor.querySelector(`#editor-${row} .suggestions__other-languages.initialized .suggestions-list`);
                if (newres !== null) {
                    // Get the li list from the foreighn suggestions
                    lires = newres.getElementsByTagName("li");
                    liSuggestion = lires[0].querySelector(`span.translation-suggestion__translation`);
                    // We need to fetch Text otherwise characters get converted!!
                    textFound = liSuggestion.innerHTML
                    textFound = textFound.split("<span")[0]
                    textFound = unEscape(textFound)
                    if (textFound == "") {
                        textFound = "No suggestions";
                        resolve({ textFound, APIScore });
                    }
                    else {
                        // We need to convert to lower if that is setconveert
                        if (convertToLower == true) {
                            textFound = convert_lower(textFound, spellIgnore)
                        }
                        else {
                            textFound = check_hyphen(textFound, spellIgnore);
                        }
                        resolve({ textFound, APIScore });
                    }
                }
                else {
                    textFound = "No suggestions"
                    resolve({ textFound, APIScore });
                }
            }
            else {
                textFound = "No suggestions"
                resolve({ textFound, APIScore });
            }
        }

    });
}

function myFunction() {
    console.debug("Before pause");
    debugger;  // This will cause the script to pause here
    console.debug("After pause");
}

function openEditorOnRow(preview, editor) {
    const Openeditor = preview.getElementsByClassName("action edit");
    //console.debug("editor:", editor)
    Openeditor[0].click()
    //console.debug("Editor should be open")
    // Wait for the result from the <ul> element
    waitForMyneElement('suggestions-list', editor).then((result) => {
        // console.debug("we found the list:", result)
        //theResult = result.getElementsByClassName('suggestions-list')
        // Process the result (for example, extracting text from the <ul> list items)
        const processedResult = processResult(result);
        // console.debug("theResult:", processedResult)
        // Update the editor with the processed result
        return processedResult
        // editorContent.textContent = processedResult;
    });
}

//# This function process the result of a translation
async function processResult (result, editor, row, TMwait, postTranslationReplace, preTranslationReplace, convertToLower, formal, spellCheckIgnore, locale, TMtreshold, original, destlang, record,current) {
    let myResult = "No suggestions";
    try {
        const resli = await fetchli(result, editor, row, postTranslationReplace, preTranslationReplace, convertToLower, formal, spellCheckIgnore, locale, TMtreshold);
        if (resli !== null) {
            myResult = await getTM(
                resli.textFound, row, editor, locale, original,
                replaceVerb, transtype, convertToLower, spellCheckIgnore,
                locale, current, resli.APIScore
            );

            if (myResult === "No suggestions") {
                translated = false;
                current.innerText = "untranslated";
                current.value = "untranslated";
            } else {
                let textareaElem = await record.querySelector("textarea.foreign-text");
                textareaElem.innerText = myResult;
                textareaElem.value = myResult;
                //textareaElem.innerHTML = myResult;
                textareaElem.value = myResult;
                textareaElem.textContent = myResult;
                //pss

                translated = true;
                result = validateEntry(destlang, textareaElem, "", "", row, locale, record, false, DefGlossary)
                mark_as_translated(row, current, translated, preview);
            }
        } else {
            current.innerText = "untranslated";
            current.value = "untranslated";
            translated = false;
            myResult = "No suggestions";
        }

        return myResult;  // Ensure function returns the final result

    } catch (error) {
        console.error("Error in processResult:", error);
        return "Error occurred";
    }
}

function waitForMyneElement(selector, editor, FetchLiDelay = 2000) {
    //console.debug("delay:", FetchLiDelay)
    return new Promise((resolve) => {
        const element = editor.getElementsByClassName(selector);
        //console.debug("element:",element)
        if (typeof element != 'undefined') {
            // Check if the element exists and contains items
            const checkExistence = setInterval(() => {
                if (typeof element[0] != "undefined" && element[0].children.length > 0) {
                    //console.debug("found element",element[0])
                    resolve(element[0]);  // Resolve with the <ul> element
                    clearInterval(checkExistence);  // Stop checking once it's ready

                }
                else {
                    resolve("No suggestions")
                }
            }, FetchLiDelay);  // Check every 500ms for the element to be populated
        }
        else {
            //console.debug("We did not find anything:",element)
            resolve("No suggestions")
        }
    });
}

async function waitForSuggestions(rowNo, TMswitch, timeout = 5000, retryInterval = 500, extraDelay = 1000) {
    //var firstListItems
    //var suggestionList;
    //console.debug(timeout, retryInterval, extraDelay)
   // console.debug("row:",rowNo)
    const startTime = Date.now();
    const row = await document.querySelector(`tr[id="editor-${rowNo}"]`);
   // console.debug("row:",row)
    if (!row) return false; // Row not found
    //console.debug("load")
    const loadingIndicator = await row.querySelector(".suggestions__loading-indicator");

    let timeoutReached = false;

    if (loadingIndicator && document.contains(loadingIndicator)) {
        while (document.contains(loadingIndicator)) {
            if (Date.now() - startTime >= timeout) {
                timeoutReached = true;
                break; // Exit the loop instead of returning
            }
            await new Promise((resolve) => setTimeout(resolve, retryInterval));
        }
    }

    // Now you can check `timeoutReached` and continue with the next steps
    if (timeoutReached) {
        //console.debug("Timeout reached, but continuing execution...");
    } else {
      //  console.debug("Loading indicator disappeared, proceeding...");
    }

    // Continue execution normally


   // if (loadingIndicator && document.contains(loadingIndicator)) {
    //    while (document.contains(loadingIndicator)) {
      //      if (Date.now() - startTime >= timeout) return false; // Timeout reached
      //      await new Promise((resolve) => setTimeout(resolve, retryInterval));
      //  }
    //}
    //console.debug("after load")
    let NewRow = await document.querySelector(`tr[id="editor-${rowNo}"]`);
    let textFound = await NewRow.querySelector(".translation-suggestion__translation")
    let suggestionList = await NewRow.querySelector("ul.suggestions-list");
    let firstListItems = await suggestionList ? suggestionList.querySelectorAll("li") : [];

    while (Date.now() - startTime < timeout) {
        firstListItems = await suggestionList ? suggestionList.querySelectorAll("li") : [];
        if (firstListItems.length > 0) {
            if (String(TMswitch).toLowerCase() === "false") return true;
            break;
        }
        else {
           // console.debug("we did not find it!!")
            return true
            break;
        }
        await new Promise((resolve) => setTimeout(resolve, retryInterval));
    }

    if (!TMswitch) return false;

   // console.debug("we check for the next li")
   // console.debug("editor:",NewRow)
    suggestionList = await NewRow.getElementsByClassName("suggestions__other-languages initialized")[0];
    if (typeof suggestionList != "undefined") {
        suggestionList = suggestionList.querySelector("ul.suggestions-list");
        //console.debug("foreighn:", suggestionList)
        initialCount = suggestionList ? suggestionList.querySelectorAll("li").length : 0;
        while (Date.now() - startTime < extraDelay) {
            const newListItems = suggestionList ? suggestionList.querySelectorAll("li") : [];
            // console.debug("Did we find it:",newListItems)
            if (newListItems.length >= initialCount) {
                return true;
                break;
            }
            await new Promise((resolve) => setTimeout(resolve, retryInterval));
        }
    }
    return false;
}




function submitData(myTextarea) {
    // Get the data from the textarea
    var textData = myTextarea
    //var textData = document.getElementById('myTextarea').value;

    // Create an object with the data you want to send
    var data = {
        text: textData
    };

    // Use Fetch API to send data to a backend
    fetch('https://translate.wordpress.org', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(data),
    })
        //.then(response => response.json())
        .then(result => {
            console.log('Success:', result);
            // alert('Data submitted successfully!');
        })
        .catch(error => {
            console.error('Error:', error);
            // alert('There was an error submitting the data.');
        });
}


async function mark_as_translated(row, current, translated, preview) {
    // console.debug("preview in mark:",preview)
    let is_pte = document.querySelector("#bulk-actions-toolbar-top") !== null;
    if (is_pte) {
        rowchecked = preview.querySelector("th input");
    }
    else {
        rowchecked = preview.querySelector("td input");
    }
    //console.debug("translated:",translated,row,rowchecked)
    if (translated) {
        rowchecked.checked = true;
    }
    else {
        rowchecked.checked = false
    }
    current.innerText = "transFill";
    current.value = "transFill";
    //14-09-2021 PSS changed the class to meet GlotDict behavior
    let currentClass = document.querySelector(`#editor-${row}`);
    let prevcurrentClass = document.querySelector(`#preview-${row}`);

    currentClass.classList.replace("no-translations", "has-translations");
    currentClass.classList.replace("untranslated", "status-waiting");
    currentClass.classList.add("wptf-translated");
    
    //prevcurrentClass.classList.remove("untranslated", "no-translations", "priority-normal", "no-warnings");
    prevcurrentClass.classList.replace("no-translations", "has-translations");
    prevcurrentClass.classList.replace("untranslated", "status-waiting");
    prevcurrentClass.classList.replace("status-fuzzy", "status-waiting");
    prevcurrentClass.classList.add("wptf-translated");
    // 12-03-2022 PSS changed the background if record was set to fuzzy and new translation is set
    prevcurrentClass.style.backgroundColor = "#ffe399";
    let curbut = prevcurrentClass.querySelector(`.tf-save-button`);
    if (curbut != null) {
        curbut.style.backgroundColor = "#0085ba";
        curbut.innerText = __("Save");
        // We should not overwrite the title as it is missing the toolTip data
       // curbut.title = __("Save the string");
    }
    else {
        checkElem = document.querySelector("#preview-" + row + " .priority");
        res = await addCheckButton(row, checkElem, 3924)
        let curbut = prevcurrentClass.querySelector(`.tf-save-button`);
        curbut.style.backgroundColor = "#0085ba";
        curbut.innerText = __("Save");
       // curbut.title = __("Save the string");
    }
}



async function determineType(row, record) {
    var myType = "none";
    let toTranslate = true;
    var element = null;
    var pretrans;
    var myTranslated = "";
    var locale = checkLocale();
    var destlang = locale;
    var original = record.querySelector("div.editor-panel__left div.panel-content span.original-raw").innerText;
    // console.debug("determine record:",record)
    //console.debug("original:",original)
    // Check comment
    element = record.querySelector(".source-details__comment");
    if (element != null) {
        let comment = record.querySelector(".source-details__comment p").innerText;
        comment = comment.replace(/(\r\n|\n|\r)/gm, "");
        toTranslate = checkComments(comment.trim());
        if (!toTranslate) {
            myType = "name";
            // console.debug("Skipping due to comment (marked as name):", original);
            myTranslated = comment;
        }

    }
    //console.debug("myType:",myType)

    if (myType == 'none') {
        // let original = record.querySelector("div.editor-panel__left div.panel-content span.original-raw").innerText;
      // console.debug("locale:",destlang)
        pretrans = await findTransline(original, destlang);
        //console.debug("pretrans found:",pretrans)
        if (pretrans != "notFound") {
            myType = "pretranslated";
            myTranslated = pretrans
        }
    }

    // Only check for URL if still undecided
    if (myType == "none") {
        let original = record.querySelector("div.editor-panel__left div.panel-content span.original-raw").innerText;
       // console.debug("URL in original:",original)
        let FoundURL = isOnlyURL(original);
        //console.debug("FoundURL:",FoundURL,original)
        if (FoundURL) {  
                myType = "URL";
                myTranslated = original;
                urlSeen = true;
        }
    }
    if (myType == "none") {
        let pluralpresent = document.querySelector(`#preview-${row} .original li:nth-of-type(1) .original-text`);
        //console.debug("type in dertermine:",pluralpresent)
        if (pluralpresent != null) {
            myType = "plural"
            myTranslated = "Plural"
        }
    }
    //console.debug("mytype before return 1:", myType)
    if (myType == "none") {
        myType = "single"
    }
  // console.debug("myDetermine return:",myType,myTranslated)
    return [myType, myTranslated];
}



async function handleType(row, record, destlang, transsel, apikey, apikeyDeepl, apikeyDeepSeek, apikeyMicrosoft, apikeyOpenAI, apikeyOpenRouter, apikeyMistral, apikeyClaude, apikeyTranslateio, apikeyNLP, OpenAIPrompt, transsel, destlang, postTranslationReplace, preTranslationReplace, formal, convertToLower, DeeplFree, OpenAISelect, OpenRouterSelect, openAIWait, OpenAItemp, spellCheckIgnore, deeplGlossary, OpenAITone, DeepLWait, openAiGloss, counter, is_entry, ClaudePrompt, ClaudModel, apikeyOllama, LocalOllama, ollamaModel, ollamaPrompt, apikeyLingvanex, apikeyGemini, GeminiModel, GeminiPrompt, MistralSelect, LMStudioWait, apikeygroq, groqSelect, mycontext,apikeylaraAccessKeyId, laraAccessKeySecret, apikeyCerebras) {
    
    const [type, myTranslated] = await determineType(row, record);
    var translatedText = ""
    let myoriginal = record.querySelector("div.editor-panel__left div.panel-content span.original-raw");
    let original = myoriginal.innerText
    var editor = document.querySelector(`#editor-${row} div.editor-panel__left div.panel-content`);
    var editorElem
    var textareaElem;
    var preview = document.querySelector("#preview-" + row + " td.translation");
    var rawPreview = document.querySelector(`#preview-${row}`)
    //console.debug("preview:",preview)
    var previewElem = preview.getElementsByClassName("foreign-text")
   // console.debug("previewEleme1:",previewElem)
    var locale = checkLocale();
    var destlang = locale
    var spanmissing;
    var transtype;
    var plural_line;
    var pluralpresent
    var myURL;
    var transtype
    var myCurr = record.querySelector("div.editor-panel__left div.panel-header");
    if (myCurr != null) {
        var current = await myCurr.querySelector("span.panel-header__bubble");
        var prevstate = current.innerText;
    }
    var debug = false
    if (debug === true) {
        console.debug("HandleType destlang:", destlang)
        console.debug("HandleType preview:", preview)
        console.debug("HAndleType rawPreview:",rawPreview)
        console.debug("HandleType previewElem:", previewElem)
        console.debug("HandleType editor:", editor)
        console.debug("HandleType type:", type)
        console.debug("HandleType transsel:", transsel)
        console.debug("HandleType translatedText:", myTranslated)
    }
    switch (type) {

        case 'name':
            // console.debug('Handling a name type...', original);
            translatedText = original;
            //console.debug("we have a local",original,row)
            if (typeof preview == 'undefined') {
                preview = document.querySelector("#preview-" + row + " td.translation");
            }
            spanmissing = preview.querySelector(" span.missing");
            if (spanmissing != null) {
                spanmissing.remove();
            }

            plural_line = 0
            transtype = 'single'
            // We need to determine the current state of the record
            // if (myCurr != null) {
            //     var current = await myCurr.querySelector("span.panel-header__bubble");
            //    var prevstate = current.innerText;
            // }

            await processTransl(original, translatedText, locale, record, row, transtype, plural_line, locale, false, current)

            //  mark_as_translated(row, current, true, preview);
            // We need to nameDiff to false otherwise the label will be red
            let originalElem = document.querySelector("#preview-" + row + " .original");
            let currentTrans = document.querySelector("#preview-" + row + " td.translation.foreign-text");
            let originalTrans = originalElem
            //console.debug("trans:", currentTrans)
            // console.debug("original:", originalElem.innerText)
            nameDiff = isExactlyEqual(translatedText, originalElem.innerText)
            //nameDiff = false
            showNameLabel(originalElem, row, nameDiff)
            // We need to set the checkbox here, as processTransl thinks we are in editor
            if (is_pte) {
                rowchecked = rawPreview.querySelector(".checkbox input");
            }
            else {
                rowchecked = rawPreview.querySelector(".myCheckBox input");
            }

            if (rowchecked != null) {
                if (!rowchecked.checked) {
                    rowchecked.checked = true;
                }
            }
            break;

        case 'pretranslated':
            // console.debug("pretrans 4121:",pretrans)
            // We need to determine the current state of the record
            if (myCurr != null) {
                var current = await myCurr.querySelector("span.panel-header__bubble");
                var prevstate = current.innerText;
            }

            // preview = document.querySelector(`#preview-${row}`);
            spanmissing = preview.querySelector(" span.missing");
            if (spanmissing != null) {
                spanmissing.remove();
            }
            // if a plural is present within the pretrans we need to deal with it
            pluralpresent = document.querySelector(`#preview-${row} .original li:nth-of-type(1) .original-text`);
            //console.debug("after pluralpresent:", pluralpresent)
            if (pluralpresent != null) {
                plural_line = "1"
                transtype = "plural";
                // console.debug("We do have a plural with pretranslated")
                await check_span_missing(row, plural_line);
                // myURl = rawPreview.getElementsByClassName("url_plural")
                textareaElem = document.querySelector(`#preview-${row} .translation li:nth-of-type(1)`);
                plural = pluralpresent.innerText
                // console.debug("current:",current)
                //console.debug("myTranslated:",myTranslated)
                //console.debug("handle_plural 4152:",openAiGloss)
                mycontext = ""

                await handle_plural(plural, destlang, record, apikey, apikeyDeepl, apikeyDeepSeek, apikeyMicrosoft, apikeyMistral, apikeyOpenAI, apikeyOpenRouter, apikeyClaude, apikeyTranslateio, apikeyNLP, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, DeeplFree, counter, OpenAISelect, OpenRouterSelect, OpenAItemp, spellCheckIgnore, OpenAITone, false, openAiGloss, transsel, deeplGlossary, current, editor, ClaudePrompt, ClaudModel, apikeyOllama, LocalOllama, ollamaModel, ollamaPrompt, apikeyLingvanex, apikeyGemini, GeminiModel, GeminiPrompt, LMStudioWait, apikeygroq, groqSelect, apikeylaraAccessKeyId, laraAccessKeySecret, mycontext,DeepLWait, MistralSelect)

                editorElem = editor.querySelector("textarea.foreign-text");
                // console.debug("pretranslated before validate:")
                select = document.querySelector(`#editor-${row} div.editor-panel__right div.panel-content .meta`);
                //select = next_editor.getElementsByClassName("meta");
                //console.debug("select 4224:",select)
                var status = select.querySelector("dd");
                //console.debug("status:", status,status.value,status.innerText)
                await validateEntry(destlang, editorElem, "", false, row, locale, record, false, DefGlossary);
            }

            else {
                transtype = 'single'
                //console.debug("trans:", myTranslated, "orig:", original)
                // We need to set the preview here as processTransl does not populate it, as it thinks it is in editor
                // we have no plural, so the translation can be written directly into the preview
                //console.debug("my:",myTranslated)
                if (formal) {
                    translated = await replaceVerbInTranslation(original, myTranslated, replaceVerb, debug = false, formal)
                }
                else {
                    //console.debug("single:",myTranslated)
                    translated = myTranslated
                }
                translated = postProcessTranslation(original, translated, replaceVerb, translated, "translatepage", convertToLower, spellCheckIgnore, locale);
                rawPreview = document.querySelector(`#preview-${row}`)
                textareaElem = rawPreview.getElementsByClassName("translation foreign-text");
                textareaElem[0].innerText = translated
                textareaElem[0].value = translated
                textareaElem[0].textContent = translated

                record = document.querySelector(`#editor-${row} div.editor-panel__left div.panel-content`);
                await processTransl(original, translated, locale, record, row, transtype, plural_line, locale, false, current)
                editorElem = editor.querySelector("textarea.foreign-text");
                //await validateEntry(destlang, editorElement, "", false, row, locale, record, false, DefGlossary);

                // Here we add the "local" text into the preview
                // We need to add it here, as processTranslate thinks it is in the editor
                var element1 = document.createElement("div");
                element1.setAttribute("class", "trans_local_div");
                element1.setAttribute("id", "trans_local_div");
                element1.appendChild(document.createTextNode(__("Local")));
                textareaElem[0].appendChild(element1);
                //preview = document.querySelector(`#preview-${row}`)



            }
            await mark_as_translated(row, current, true, rawPreview);
            if (is_pte) {
                rowchecked = rawPreview.querySelector(".checkbox input");
            }
            else {
                rowchecked = rawPreview.querySelector(".myCheckBox input");
            }

            if (rowchecked != null) {
                if (!rowchecked.checked) {
                    rowchecked.checked = true;
                }
            }

            break;
        case 'URL':
            //console.debug('Handling a URL type...',type);
            translatedText = original;
            //console.debug("we have a local",original,row)
            if (typeof preview == 'undefined') {
                preview = document.querySelector("#preview-" + row + " td.translation");
            }
            spanmissing = preview.querySelector(" span.missing");
            if (spanmissing != null) {
                spanmissing.remove();
            }

            // We need to determine the current state of the record
            if (myCurr != null) {
                var current = await myCurr.querySelector("span.panel-header__bubble");
                var prevstate = current.innerText;
            }
            plural_line = 0
            transtype = 'single'
            await processTransl(original, translatedText, locale, record, row, transtype, plural_line, locale, false, current)
            // console.debug("We mark row:",row,rawPreview)
            await await mark_as_translated(row, current, true, rawPreview);
            break;
        case 'single':
            //console.log('Handling a single type...');
            transtype = 'single'
            plural_line = 0
            
            if (transsel == "LaraTrans") {
                is_editor = true
               // laraAccessKeyId = laraAccessKeyId
               // laraAccessKeySecret = laraAccessKeySecret
                const result = await translateWithLara(
                    original,
                    destlang,
                    record,
                    replacePreVerb,
                    row,
                    transtype,
                    plural_line,
                    formal,
                    locale,
                    convertToLower,
                    spellCheckIgnore,
                    is_editor,
                    apikeylaraAccessKeyId,
                    laraAccessKeySecret,
                    OpenAIPrompt,
                    openAiGloss,
                    mycontext
                        );
                    }
            if (transsel == "cerebras") {
                let editor = true;
                
                let URL = "https://api.cerebras.ai/v1/chat/completions";
             //   console.debug("mycontext in cerebras:", mycontext)
                result = await getTransOpenAI(original, destlang, e, apikeyOpenAI, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, editor, "1", OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss, transsel, URL, mycontext, apikeyMeta, MetaSelect, apikeyCerebras, CerebrasSelect);
                if (result == "Error 401") {
                    messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                } else if (result == "Error 403") {
                    messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                } else {
                    if (errorstate != "OK") {
                        messageBox("error", "There has been some uncatched error: " + errorstate);
                    }
                        }
                    }
           
            if (transsel == "LibreTrans") {
                is_editor = false
                result = await transLibre(original, destlang, record, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, OpenAItemp, spellCheckIgnore, OpenAITone, is_editor, openAiGloss)
            }
            else if (transsel == "alibaba") {
                let editor = false;
                result = await getTransOpenAI(original, destlang, record, apikeyOpenAI, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, editor, "1", OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss, transsel, URL, mycontext, apikeyMeta, MetaSelect, apikeyCerebras, CerebrasSelect);
                if (result == "Error 401") {
                    messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                } else if (result == "Error 403") {
                    messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                } else {
                    if (errorstate != "OK") {
                        messageBox("error", "There has been some uncatched error: " + errorstate);
                    }
                 }
            }       
            else if (transsel == "translation_io") {
                is_entry = true
                result = await translateWithGolinguist(original, "nl-nl", record, row, apikeyTranslateio, replacePreVerb, spellCheckIgnore, transtype, plural_line, formal, locale, convertToLower, DeeplFree, spellCheckIgnore, deeplGlossary, is_entry)

            }
            // ── NEW: KoboldCPP plural ────────────────────────────────────────
                    else if (transsel === "koboldCpp") {
                        let editor = false;
                        koboldUrl = "http://localhost:5001",
                        result = await KoboldAITranslate(original, destlang, record, koboldUrl, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, editor, "1", OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss);
                
                if (errorstate != "OK") {
                            messageBox("error", "KoboldCPP error: " + result);
                            stop = true
                            return "stop";
                        }
                    }
                    // ────────────────────────────────────────────────────────────────
            else if (transsel === "lingvanex") {
                let is_editor = true
                result = await translateWithLingvanex(original, destlang, record, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, spellCheckIgnore, is_editor, apikeyLingvanex);
            }

            else if (transsel == "NLPCloud") {
                let editor = true;
                result = await NLPCloudTranslate(original, destlang, record, apikeyNLP, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, editor, "1", MistralSelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss);
                if (result == "Error 401") {
                    messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                    // alert("Error in translation received status 401 \r\nThe request is not authorized because credentials are missing or invalid.");
                    stop = true
                }
                else if (result == "Error 403") {
                    messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                    stop = true
                    //alert("Error in translation received status 403 with readyState == 3 \r\nLanguage: " + language + " not supported!");
                }
                else {
                    // console.debug("errorstate:",errorstate)
                    if (errorstate != "OK") {
                        messageBox("error", "There has been some uncatched error: " + errorstate);
                        //alert("There has been some uncatched error: " + errorstate);
                        stop = true
                    }
                }
            }
            else if (transsel == "google") {
                //console.debug("before google:",spellCheckIgnore)
                result = await googleTranslate(original, destlang, record, apikey, replacePreVerb, row, transtype, plural_line, locale, convertToLower, spellCheckIgnore, deeplGlossary, is_entry);
                if (errorstate == "Error 400") {
                    messageBox("error", __("API key not valid. Please pass a valid API key.<br>Please check your licence in the options!!!"));
                    //alert("API key not valid. Please pass a valid API key. \r\nPlease check your licence in the options!!!");
                    // break;
                }
                else {
                    if (errorstate != "OK") {
                        messageBox("error", "There has been some uncatched error: " + errorstate);
                        //alert("There has been some uncatched error: " + errorstate);
                        // break;
                    }
                }
            }
            else if (transsel == "deepl") {
                // 22-05-2022 PSS fixed issue #211, the original var was used instead of plural
                result = await deepLTranslate(original, destlang, record, apikeyDeepl, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, DeeplFree, spellCheckIgnore, deeplGlossary, false, DeepLWait, mycontext);
                if (result == "Error 403") {
                    messageBox("error", __("Error in translation received status 403, authorisation refused.<br>Please check your licence in the options!!!"));
                    //alert("Error in translation received status 403, authorisation refused.\r\nPlease check your licence in the options!!!");
                    //  break;
                }
                else if (result == "Error 400") {
                    messageBox("error", "Error in translation received status 400 with readyState == 3<br>Language: " + destlang + " not supported!");
                    //alert("Error in translation received status 400 with readyState == 3 \r\nLanguage: " + language + " not supported!");
                    // break;
                }
                else if (result == "Error 456") {
                    messageBox("error", "Error 456 Quota exceeded. The character limit has been reached");
                    // break;
                }
                else {
                    if (errorstate != "OK") {
                        messageBox("error", "There has been some uncatched error: " + errorstate);
                        //alert("There has been some uncatched error: " + errorstate);
                        // break;
                    }
                }
            }
            else if (transsel == "microsoft") {
                result = await microsoftTranslate(original, destlang, record, apikeyMicrosoft, replacePreVerb, row, transtype, plural_line, locale, convertToLower, spellCheckIgnore, false);
                if (result == "Error 401") {
                    messageBox("error", __("Error in translation received status 401, authorisation refused.<br>Please check your licence in the options!!!"));
                    //alert("Error in translation received status 401, authorisation refused.\r\nPlease check your licence in the options!!!");
                    //break;
                }
                else if (result == "Error 403") {
                    messageBox("error", "Error in translation received status 403<br>Language: " + destlang + " not supported!");
                    //alert("Error in translation received status 403  \r\nLanguage: " + language + " not supported!");
                    // break;
                }
                else {
                    if (errorstate != "OK") {
                        messageBox("error", "There has been some uncatched error: " + errorstate);
                        //alert("There has been some uncatched error: " + errorstate);
                        // break;
                    }
                }
            }
            else if (transsel == "deepseek") {
                result = await translateWithDeepSeek(original, destlang, record, apikeyDeepSeek, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, DeeplFree, counter, OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, false, openAiGloss);

                if (result == "Error 401") {
                    messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                    // alert("Error in translation received status 401 \r\nThe request is not authorized because credentials are missing or invalid.");
                    // break;
                    stop = true;
                }
                else if (result == "Error 403") {
                    messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                    //alert("Error in translation received status 403 with readyState == 3 \r\nLanguage: " + language + " not supported!");
                }
                else if (result == "Error 429") {
                    //messageBox("error", "Error in translation received status 429 :" + errorstate);
                    //alert("Error in translation received status 403 with readyState == 3 \r\nLanguage: " + language + " not supported!");
                    stop = true;
                }
                else {
                    if (errorstate != "OK") {
                        stop = true;
                        messageBox("error", "There has been some uncatched error: " + errorstate);
                        // break;
                        //alert("There has been some uncatched error: " + errorstate);
                    }
                }
            }
            else if (transsel == "Mistral") {
                let editor = true;
                result = await MistralTranslate(original, destlang, record, apikeyMistral, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, editor, "1", MistralSelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss);
                if (result == "Error 401") {
                    messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                    // alert("Error in translation received status 401 \r\nThe request is not authorized because credentials are missing or invalid.");
                }
                else if (result == "Error 403") {
                    messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                    //alert("Error in translation received status 403 with readyState == 3 \r\nLanguage: " + language + " not supported!");
                }
                else {
                    // console.debug("errorstate:",errorstate)
                    if (errorstate != "OK") {
                        messageBox("error", "There has been some uncatched error: " + errorstate);
                        //alert("There has been some uncatched error: " + errorstate);
                    }
                }
            }
            else if (transsel == "OpenAI") {
                result = await getTransOpenAI(original, destlang, e, apikeyOpenAI, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, editor, "1", OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss, transsel, URL, mycontext, apikeyMeta, MetaSelect, apikeyCerebras, CerebrasSelect);
    
    if (result == "Error 400") {
        messageBox("error", __("Error in translation received status 400<br>Bad request - please check your API parameters (e.g. unsupported parameter for this model)."));
        stop = true;
        return "stop";
    }
    else if (result == "Error 401") {
        messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
        stop = true;
        return "stop";
    }
    else if (result == "Error 403") {
        messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
    }
    else if (result == "Error 429") {
        stop = true;
        return "stop";
    }
    else {
        if (errorstate != "OK") {
            stop = true;
            messageBox("error", "There has been some uncatched error: " + errorstate);
            return "stop";
        }
    }
}
else if (transsel == "groq") {
      //  console.debug("we start with groq page translation")
      let editor = false;
      result = await groqTranslate(original, destlang, record, apikeygroq, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, editor, "1", groqSelect, OpenAItemp, spellCheckIgnore, OpenAITone, editor, openAiGloss);
      if (result == "Error 401") {
          messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
         // alert("Error in translation received status 401 \r\nThe request is not authorized because credentials are missing or invalid.");
         stop = true;
         return "stop"
      }
      else if (result == "Error 403") {
           messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
           //alert("Error in translation received status 403 with readyState == 3 \r\nLanguage: " + language + " not supported!");
           stop = true;
           return "stop"
           }
           else if (result == 'Error 429') {
                 // console.debug("error 429")
                 messageBox("error", "Error in translation received status 429 to many requests" );
                //alert("Error in translation received status 429");
                 stop = true;
                 return "stop"
                }
                else {
                    // console.debug("errorstate:",errorstate)
                    if (errorstate != "OK") {
                        messageBox("error", "There has been some uncatched error: " + errorstate);
                        //alert("There has been some uncatched error: " + errorstate);
                    }
                }
            }
            
             else if (transsel === "gemini") {
                        let is_editor = false
                        result = await translateWithGemini(original, destlang, record, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower,  spellCheckIgnore, is_editor, apikeyGemini,GeminiModel,GeminiPrompt);
                         // console.debug("result gemini:", result)
                if (result == "NOK") {
                    // console.debug("Gemini translation error, possible wrong key") 
                      messageBox("error", "There has been some uncatched error, possibly wrong key ");
                      stop = true;
                      return "stop"
                }
                       
             } 
            else if (transsel === "Ollama") {
                        let is_editor = is_entry
                        result = await translateWithOllama(original, destlang, record, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower,  OpenAItemp, spellCheckIgnore, OpenAITone, is_editor, openAiGloss, apikeyOllama, LocalOllama, ollamaModel,ollamaPrompt);
                        hideTranslationSpinner();
            } 
            else if (transsel === "LMStudio") {
                        let is_editor = false
                        result = await translateWithLMStudio(original, destlang, record, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower,  OpenAItemp, spellCheckIgnore, OpenAITone, is_editor, openAiGloss, apikeyOllama, LocalOllama, ollamaModel,ollamaPrompt,LMStudioWait);
                        hideTranslationSpinner();
                    } 
            await  mark_as_translated(row, current, true, rawPreview);
            if (is_pte) {
                rowchecked = rawPreview.querySelector(".checkbox input");
            }
            else {
                rowchecked = rawPreview.querySelector(".myCheckBox input");
            }

            if (rowchecked != null) {
                if (!rowchecked.checked) {
                    rowchecked.checked = true;
                }
            } 
            editorElem = editor.querySelector("textarea.foreign-text");
            await validateEntry(destlang, editorElem, "", false, row, locale, record, false, DefGlossary);

            //await mark_preview(preview, result.toolTip, textareaElem[0].textContent, row, false)
            return "OK"
            //break;
        case 'plural':
            //console.log('Handling a plural type...');
            spanmissing = preview.querySelector(" span.missing");
            if (spanmissing != null) {
                spanmissing.remove();
            }
            pluralpresent = document.querySelector(`#preview-${row} .original li:nth-of-type(1) .original-text`);
            if (pluralpresent != null) {
                // original = pluralpresent.innerText;
                plural = pluralpresent.innerText
                transtype = "plural";
                plural_line = "1";
            }
            else {
                transtype = "single";
                plural_line = "0";
            }
            transtype = "plural"
            //console.debug("we start handling the plural:", plural)
            plural_line = "1"
            await check_span_missing(row, plural_line);

            await handle_plural(plural, destlang, record, apikey, apikeyDeepl, apikeyDeepSeek, apikeyMicrosoft, apikeyMistral, apikeyOpenAI, apikeyOpenRouter, apikeyClaude, apikeyTranslateio, apikeyNLP, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, DeeplFree, counter, OpenAISelect, OpenRouterSelect, OpenAItemp, spellCheckIgnore, OpenAITone, false, openAiGloss, transsel, deeplGlossary, current, editor, ClaudePrompt, ClaudModel, apikeyOllama, LocalOllama, ollamaModel, ollamaPrompt, apikeyLingvanex, apikeyGemini, GeminiModel, GeminiPrompt, LMStudioWait,apikeygroq,groqSelect,apikeylaraAccessKeyId, laraAccessKeySecret, mycontext,DeepLWait,MistralSelect)
            editorElem = editor.querySelector("textarea.foreign-text");

            await validateEntry(destlang, editorElem, "", false, row, locale, record, false, DefGlossary);
            break;

        default:
            console.debug('Unknown type.');
            break;
    }
    // console.debug("DispClipBoard:",autoCopyClipBoard)
} 

async function handle_plural(plural, destlang, record, apikey, apikeyDeepl,apikeyDeepSeek, apikeyMicrosoft, apikeyMistral, apikeyOpenAI,apikeyOpenRouter, apikeyClaude, apikeyTranslateio, apikeyNLP, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, DeeplFree, counter, OpenAISelect,OpenRouterSelect, OpenAItemp, spellCheckIgnore, OpenAITone, is_Editor, openAiGloss, transsel, deeplGlossary, current,editor,ClaudePrompt,ClaudModel, apikeyOllama, LocalOllama, ollamaModel,ollamaPrompt,apikeyLingvanex, apikeyGemini,GeminiModel,GeminiPrompt,LMStudioWait,apikeygroq,groqSelect,laraAccessKeyId,laraAccessKeySecret,mycontext,DeepLWait,MistralSelect) {
    let debug = false
    var myTranslatedText;
    var previewElem;
   // console.debug("handle_plural:",plural)
    if (debug == true) {
        console.debug("handle_plural plural_line: ", plural_line, plural)
        console.debug("handle_plural current:", current)
        console.debug("row at start handle_plural:", row)
        //console.debug("handle_plural:",openAiGloss)
     }
    let pretrans = await findTransline(plural, destlang);
    if (pretrans == "notFound") {
        if (transsel == "translation_io") {
            is_entry = false
            result = await translateWithGolinguist(plural, "nl-nl", record, row, apikeyTranslatio, replacePreVerb, spellCheckIgnore, transtype, plural_line, formal, locale, convertToLower, DeeplFree, spellCheckIgnore, deeplGlossary, is_entry)

        }
        else if (transsel == "cerebras") {
            let editor = true;
            let URL = "https://api.cerebras.ai/v1/chat/completions";
          //  console.debug("mycontext in cerebras:", mycontext)
            result = await getTransOpenAI(original, destlang, e, apikeyOpenAI, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, editor, "1", OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss, transsel, URL, mycontext, apikeyMeta, MetaSelect, apikeyCerebras, CerebrasSelect);
            if (result == "Error 401") {
                messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
            } else if (result == "Error 403") {
                messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
            } else {
                if (errorstate != "OK") {
                    messageBox("error", "There has been some uncatched error: " + errorstate);
                }
            }
        }
        else if (transsel === "koboldCpp") {
             let koboldUrl = "http://localhost:5001"
             let is_editor = false;
            result = await KoboldAITranslate(plural, destlang, record, koboldUrl, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, is_editor, "1", OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss, MistralSelect);
             if (errorstate != "OK") {
                 messageBox("error", "KoboldCPP error: " + errorstate);
            }
        }
        else if (transsel == "LaraTrans") {
            is_editor = false
            // laraAccessKeyId = laraAccessKeyId
            // laraAccessKeySecret = laraAccessKeySecret
            const result = await translateWithLara(
                plural,
                destlang,
                record,
                replacePreVerb,
                row,
                transtype,
                plural_line,
                formal,
                locale,
                convertToLower,
                spellCheckIgnore,
                is_editor,
                laraAccessKeyId,
                laraAccessKeySecret,
                OpenAIPrompt,
                openAiGloss,
                mycontext
                        );
                    }
        else if (transsel == "LibreTrans") {
            //console.debug("we translate with libre")
            let is_editor = false
            result = await transLibre(plural, destlang, record, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, OpenAItemp, spellCheckIgnore, OpenAITone, is_editor, openAiGloss)
            //console.debug("result:", result)

        }
        else if (transsel == "alibaba") {
            let editor = false;
            result = await getTransOpenAI(plural, destlang, record, apikeyOpenAI, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, editor, "1", OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss, transsel, URL, mycontext, apikeyMeta, MetaSelect, apikeyCerebras, CerebrasSelect);
            if (result == "Error 401") {
                messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
            } else if (result == "Error 403") {
                messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
            } else {
                if (errorstate != "OK") {
                    messageBox("error", "There has been some uncatched error: " + errorstate);
                }
                 }
        }   
        else if (transsel == "NLPCloud") {
            let is_editor = true;
            result = await NLPCloudTranslate(plural, destlang, record, apikeyNLP, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, is_editor, "1", MistralSelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss);
            if (result == "Error 401") {
                messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                // alert("Error in translation received status 401 \r\nThe request is not authorized because credentials are missing or invalid.");
                stop = true
            }
            else if (result == "Error 403") {
                messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                stop = true
                //alert("Error in translation received status 403 with readyState == 3 \r\nLanguage: " + language + " not supported!");
            }
            else {
                // console.debug("errorstate:",errorstate)
                if (errorstate != "OK") {
                    messageBox("error", "There has been some uncatched error: " + errorstate);
                    //alert("There has been some uncatched error: " + errorstate);
                    stop = true
                }
            }
        }
        else if (transsel == "google") {
            let is_entry = true;
            result = await googleTranslate(plural, destlang, record, apikey, replacePreVerb, row, transtype, plural_line, locale, convertToLower, spellCheckIgnore, deeplGlossary, is_entry);
            if (errorstate == "Error 400") {
                messageBox("error", __("API key not valid. Please pass a valid API key.<br>Please check your licence in the options!!!"));
                //alert("API key not valid. Please pass a valid API key. \r\nPlease check your licence in the options!!!");
                // break;
            }
            else {
                if (errorstate != "OK") {
                    messageBox("error", "There has been some uncatched error: " + errorstate);
                    //alert("There has been some uncatched error: " + errorstate);
                    // break;
                }
            }
        }
        else if (transsel == "deepl") {
            // 22-05-2022 PSS fixed issue #211, the original var was used instead of plural
            
            result = await deepLTranslate(plural, destlang, record, apikeyDeepl, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, DeeplFree, spellCheckIgnore, deeplGlossary, false, DeepLWait, mycontext);
            if (result == "Error 403") {
                messageBox("error", __("Error in translation received status 403, authorisation refused.<br>Please check your licence in the options!!!"));
                //alert("Error in translation received status 403, authorisation refused.\r\nPlease check your licence in the options!!!");
                //  break;
            }
            else if (result == "Error 400") {
                messageBox("error", "Error in translation received status 400 with readyState == 3<br>Language: " + destlang + " not supported!");
                //alert("Error in translation received status 400 with readyState == 3 \r\nLanguage: " + language + " not supported!");
                // break;
            }
            else if (result == "Error 456") {
                messageBox("error", "Error 456 Quota exceeded. The character limit has been reached");
                // break;
            }
            else {
                if (errorstate != "OK") {
                    messageBox("error", "There has been some uncatched error: " + errorstate);
                    //alert("There has been some uncatched error: " + errorstate);
                    // break;
                }
            }
        }
        else if (transsel == "microsoft") {
            result = await microsoftTranslate(plural, destlang, record, apikeyMicrosoft, replacePreVerb, row, transtype, plural_line, locale, convertToLower, spellCheckIgnore, false);
            if (result == "Error 401") {
                messageBox("error", __("Error in translation received status 401, authorisation refused.<br>Please check your licence in the options!!!"));
                //alert("Error in translation received status 401, authorisation refused.\r\nPlease check your licence in the options!!!");
                //break;
            }
            else if (result == "Error 403") {
                messageBox("error", "Error in translation received status 403<br>Language: " + destlang + " not supported!");
                //alert("Error in translation received status 403  \r\nLanguage: " + language + " not supported!");
                // break;
            }
            else {
                if (errorstate != "OK") {
                    messageBox("error", "There has been some uncatched error: " + errorstate);
                    //alert("There has been some uncatched error: " + errorstate);
                    // break;
                }
            }
        }
        else if (transsel == "deepseek") {
            result = await translateWithDeepSeek(plural, destlang, record, apikeyDeepSeek, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, editor, counter, OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, false, openAiGloss);
            // console.debug("deepseek result:", result);
            if (result == "Error 401") {
                messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                // alert("Error in translation received status 401 \r\nThe request is not authorized because credentials are missing or invalid.");
                // break;
                stop = true;
            }
            else if (result == "Error 403") {
                messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                //alert("Error in translation received status 403 with readyState == 3 \r\nLanguage: " + language + " not supported!");
            }
            else if (result == "Error 429") {
                //messageBox("error", "Error in translation received status 429 :" + errorstate);
                //alert("Error in translation received status 403 with readyState == 3 \r\nLanguage: " + language + " not supported!");
                stop = true;
            }
            else {
                if (errorstate != "OK") {
                    stop = true;
                    messageBox("error", "There has been some uncatched error: " + errorstate);
                    // break;
                    //alert("There has been some uncatched error: " + errorstate);
                }
            }
        }
        else if (transsel == "Mistral") {
                        let editor = true;
                        result = await MistralTranslate(plural, destlang, record, apikeyMistral, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, editor, "1", MistralSelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss);
                        if (result == "Error 401") {
                            messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                            // alert("Error in translation received status 401 \r\nThe request is not authorized because credentials are missing or invalid.");
                        }
                        else if (result == "Error 402") {
                            messageBox("error", "Error in translation received status 402:" + result.error);
                            //alert("Error in translation received status 403 with readyState == 3 \r\nLanguage: " + language + " not supported!");
                        }
                        else if (result == "Error 403") {
                            messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                            //alert("Error in translation received status 403 with readyState == 3 \r\nLanguage: " + language + " not supported!");
                        }
                        else {
                            // console.debug("errorstate:",errorstate)
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                                //alert("There has been some uncatched error: " + errorstate);
                            }
                        }
        }
        else if (transsel == "OpenAI") {
            result = await getTransOpenAI(original, destlang, e, apikeyOpenAI, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, editor, "1", OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss, transsel, URL, mycontext, apikeyMeta, MetaSelect, apikeyCerebras, CerebrasSelect);

            if (result == "Error 401") {
                messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                // alert("Error in translation received status 401 \r\nThe request is not authorized because credentials are missing or invalid.");
                // break;
                stop = true;
            }
            else if (result == "Error 403") {
                messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                //alert("Error in translation received status 403 with readyState == 3 \r\nLanguage: " + language + " not supported!");
            }
            else if (result == "Error 429") {
                //messageBox("error", "Error in translation received status 429 :" + errorstate);
                //alert("Error in translation received status 403 with readyState == 3 \r\nLanguage: " + language + " not supported!");
                stop = true;
            }
            else {
                if (errorstate != "OK") {
                    stop = true;
                    messageBox("error", "There has been some uncatched error: " + errorstate);
                    // break;
                    //alert("There has been some uncatched error: " + errorstate);
                }
            }
        }
        else if (transsel == "groq") {
                 let editor = false;
                 result = await groqTranslate(plural, destlang, record, apikeygroq, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, editor, "1", groqSelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss);
                 if (result == "Error 401") {
                           messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                            // alert("Error in translation received status 401 \r\nThe request is not authorized because credentials are missing or invalid.");
                 }
                 else if (result == "Error 403") {
                          messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                          //alert("Error in translation received status 403 with readyState == 3 \r\nLanguage: " + language + " not supported!");
                 }
                 else if (result == "Error 429") {
                      messageBox("error", "Error in translation received status 429 :");
                     //alert("Error in translation received status 403 with readyState == 3 \r\nLanguage: " + language + " not supported!");
                     stop = true;
                 }
                 else {
                            // console.debug("errorstate:",errorstate)
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                                //alert("There has been some uncatched error: " + errorstate);
                            }
                        }
        }

        else if (transsel === "lingvanex") {
                        let is_editor = true
                        result = await translateWithLingvanex(plural, destlang, record, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower,  spellCheckIgnore, is_editor, apikeyLingvanex);
                        //console.debug("result lingvanex:", result)
                        //hideTranslationSpinner();
                    } 
        else if (transsel === "Ollama") {
            let is_editor = is_Editor
            result = await translateWithOllama(plural, destlang, record, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, OpenAItemp, spellCheckIgnore, OpenAITone, is_editor, openAiGloss, apikeyOllama, LocalOllama, ollamaModel,ollamaPrompt);
            hideTranslationSpinner();
        }
        else if (transsel === "LMStudio") {
                        let is_editor = false
                        result = await translateWithLMStudio(plural, destlang, record, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower,  OpenAItemp, spellCheckIgnore, OpenAITone, is_editor, openAiGloss, apikeyOllama, LocalOllama, ollamaModel,ollamaPrompt,LMStudioWait);
                        hideTranslationSpinner();
                        if (result == "NOK") {
                            stop = true;
                            return "stop"
                         }
                    } 
         else if (transsel === "gemini") {
                        let is_editor = false
                        result = await translateWithGemini(plural, destlang, record, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower,  spellCheckIgnore, is_editor, apikeyGemini,GeminiModel,GeminiPrompt);
                         // console.debug("result gemini:", result)
                         if (result == "NOK") {
                            stop = true;
                            return "stop"
                         }
                       
             } 
        else if (transsel == "Claude") {
                let editor = true

                // Translate
             if (plural != "") {
                 let originals = [plural]
                    //console.debug("before 4583:",openAiGloss)
                    const results = await translateLineByLine(apikeyClaude, originals, openAiGloss,destlang, record, row, transtype, plural_line,locale, convertToLower, current, editor,ClaudePrompt, OpenAITone,replacePreVerb,spellCheckIgnore,  convertToLower, locale,OpenAItemp.ClaudModel);
              
                }
            }
    }
    else {
        //console.debug("we are in plural and have a pretranslation")
        // 21-06-2021 PSS fixed issue #86 no lookup was done for plurals
        // 17-08-2021 PSS additional fix #118 when translation is already present we only need the first part of the rowId
        // this should be set by processtransl
        
        myTranslatedText = pretrans
        //console.debug("pretrans plural:",myTranslatedText)
       // console.debug("row:",row)
        let rowId = row.split("-")[0];
        if (current.innerText == "current") {
            //console.debug(" plural has current:",rowId)
            textareaElem1 = record.querySelector("textarea#translation_" + rowId + "_1");
            //console.debug("textareaElem1:",textareaElem1)
            //textareaElem1.innerText = myTranslatedText;
            textareaElem1.value = myTranslatedText;
            await validateEntry(destlang, textareaElem1, "", false, row, locale, record, false, DefGlossary);
            // the code below is to populate the Russion and Ukrain plurals
            textareaElem2 = record.querySelector("textarea#translation_" + rowId + "_2");
            if (textareaElem2 != null) {
                plural = plural + "_02"
                let pretrans = await findTransline(plural, destlang);
                //console.debug("res:", pretrans)
                myTranslatedText = pretrans
                //textareaElem2.innerText = myTranslatedText;
                textareaElem2.value = myTranslatedText;
            }
            
            textareaElem3 = record.querySelector("textarea#translation_" + rowId + "_3");
            //console.debug("elem3:", textareaElem3)
            if (textareaElem3 != null) {
                plural = plural + "_03"
                let pretrans = await findTransline(plural, destlang);
                //console.debug("res:", pretrans)
                myTranslatedText = pretrans
               // textareaElem3.innerText = myTranslatedText;
                textareaElem3.value = myTranslatedText;
            }

            // Populate the second line in preview Plural
           // if (prevstate != "current") {
              //  console.debug("we are doing nothing with pretranslate")
            let preview = document.querySelector("#preview-" + rowId + " td.translation");
            if (preview != null) {
               // preview.innerText = myTranslatedText;
                //pss
                //preview.innerHTML = myTranslatedText;
               // preview.TextContent = myTranslatedText;
                //preview.value = myTranslatedText;
                var element1 = document.createElement("div");
                element1.setAttribute("class", "trans_local_div");
                element1.setAttribute("id", "trans_local_div");
                    //PSS
                element1.appendChild(document.createTextNode(__("Local")));
                preview.appendChild(element1);
                }
           // }
        }
        else {
            //console.debug("It is not a current so we need to add it")
            // 30-10-2021 PSS added a fix for issue #154
            // console.debug("previewtext 4415:", myTranslatedText)
            ////console.debug("record:", record, rowId, row)
           // console.debug("row:",  rowId)
            textareaElem1 = record.querySelector("#translation_" + rowId + "_0");
            //console.debug("textareaElem1:",textareaElem1)
           // textareaElem1.innerText = myTranslatedText;
            textareaElem1.value = myTranslatedText;
            textareaElem1 = record.querySelector("#translation_" + rowId + "_1");
            //textareaElem1.innerText = myTranslatedText;
            textareaElem1.value = myTranslatedText;
            // the code below is to populate the Russion and Ukrain plurals
            textareaElem2 = record.querySelector("#translation_" + rowId + "_2");
            if (textareaElem2 != null) {
                plural = plural + "_02"
                let pretrans = await findTransline(plural, destlang);
                if (pretrans != null) {
                    //console.debug("res:", pretrans)
                    myTranslatedText = pretrans
                    //textareaElem2.innerText = myTranslatedText;
                    textareaElem2.value = myTranslatedText;
                }
            }

            textareaElem3 = record.querySelector("textarea#translation_" + rowId + "_3");
            if (textareaElem3 != null) {
                plural = plural + "_03"
                let pretrans = await findTransline(plural, destlang);
                if (pretrans != null) {
                    myTranslatedText = pretrans
                   // textareaElem3.innerText = myTranslatedText;
                    textareaElem3.value = myTranslatedText;
                }
            }

            previewElem = document.querySelector("#preview-" + row + " li:nth-of-type(1) .translation-text");
            if (previewElem != null) {
                //console.debug("pretrans:", pretrans)
                previewElem.innerText = pretrans;
                previewElem.TextContent = pretrans;
                previewElem.value = pretrans;
                let myLi = document.querySelector("#preview-" + row + " .translation li:nth-of-type(1)");
                element1 = document.createElement("div");
                element1.setAttribute("class", "trans_local_div");
                element1.setAttribute("id", "trans_local_div");
                //PSS
                element1.appendChild(document.createTextNode(__("Local")));
                myLi.appendChild(element1);
            }
        }
        select = document.querySelector(`#editor-${row} div.editor-panel__right div.panel-content .meta`);
        //select = next_editor.getElementsByClassName("meta");
        var status = select.querySelector("dd");
        status.innerText = "transFill";
        status.value = "transFill";
        //let translatedText = pretrans;
    }
    // second line
    pluralpresent = document.querySelector(`#preview-${row} .original li:nth-of-type(2) .original-text`);
    //console.debug("now we handle the second line:",pluralpresent)
    if (pluralpresent != null) {
        original = pluralpresent.innerText;
        //console.debug("original in second plural:", original)
        transtype = "plural";
        plural_line = "2";
    }
    

    plural = pluralpresent.innerText;
    //console.debug("Plural second: ", plural_line, plural)
    pretrans = await findTransline(plural, destlang);
    //console.debug("pretrans:",pretrans)
    if (pretrans == "notFound") {
         if (transsel == "LaraTrans") {
            is_editor = false
            // laraAccessKeyId = laraAccessKeyId
            // laraAccessKeySecret = laraAccessKeySecret
            const result = await translateWithLara(
                plural,
                destlang,
                record,
                replacePreVerb,
                row,
                transtype,
                plural_line,
                formal,
                locale,
                convertToLower,
                spellCheckIgnore,
                is_editor,
                laraAccessKeyId,
                laraAccessKeySecret,
                OpenAIPrompt,
                openAiGloss,
                mycontext
                        );
                    }
        else if (transsel == "LibreTrans") {
                        // console.debug("we translate with libre")
                        is_editor = false
                        result = await transLibre(plural, destlang, record, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower,  OpenAItemp, spellCheckIgnore, OpenAITone, is_editor, openAiGloss)
                        // console.debug("result:",result)
                    
        }
        else if (transsel === "koboldCpp") {
             let koboldUrl = "http://localhost:5001"
             let editor = true;
             result = await KoboldAITranslate(plural, destlang, record, koboldUrl, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, editor, "1", OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss);
             if (errorstate != "OK") {
                 messageBox("error", "KoboldCPP error: " + errorstate);
             }
         }
         else if (transsel == "alibaba") {
             let editor = false;
             result = await getTransOpenAI(original, destlang, e, apikeyOpenAI, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, editor, "1", OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss, transsel, URL, mycontext, apikeyMeta, MetaSelect, apikeyCerebras, CerebrasSelect);
             if (result == "Error 401") {
                 messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
             } else if (result == "Error 403") {
                 messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
             } else {
                 if (errorstate != "OK") {
                     messageBox("error", "There has been some uncatched error: " + errorstate);
                 }
                 }
            }   
        else if (transsel == "translation_io") {
                        is_entry = true
                        result = await translateWithGolinguist(plural, "nl-nl", record, row, apikeyTranslatio, replacePreVerb, spellCheckIgnore, transtype, plural_line, formal, locale, convertToLower, DeeplFree, spellCheckIgnore, deeplGlossary, is_entry)
                        
        }
        else if (transsel == "NLPCloud") {
                    let editor = true;
                    result = await NLPCloudTranslate(plural, destlang, record, apikeyNLP, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, editor, "1", MistralSelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss);
                    if (result == "Error 401") {
                            messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                            // alert("Error in translation received status 401 \r\nThe request is not authorized because credentials are missing or invalid.");
                           stop = true
                    }
                    else if (result == "Error 403") {
                            messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                            stop = true
                            //alert("Error in translation received status 403 with readyState == 3 \r\nLanguage: " + language + " not supported!");
                    }
                    else {
                            // console.debug("errorstate:",errorstate)
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                                //alert("There has been some uncatched error: " + errorstate);
                                stop = true
                            }
                       }
        }
         else if (transsel == "google") {
             let is_entry=false
             result = await googleTranslate(plural, destlang, record, apikey, replacePreVerb, row, transtype, plural_line, locale, convertToLower, spellCheckIgnore, deeplGlossary, is_entry);
            if (errorstate == "Error 400") {
                messageBox("error", __("API key not valid. Please pass a valid API key.<br>Please check your licence in the options!!!"));
                //alert("API key not valid. Please pass a valid API key. \r\nPlease check your licence in the options!!!");
                // break;
            }
            else {
                if (errorstate != "OK") {
                    messageBox("error", "There has been some uncatched error: " + errorstate);
                    //alert("There has been some uncatched error: " + errorstate);
                    // break;
                }
            }
        }
        else if (transsel == "deepl") {
            // 22-05-2022 PSS fixed issue #211, the original var was used instead of plural
            result = await deepLTranslate(plural, destlang, record, apikeyDeepl, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, DeeplFree, spellCheckIgnore, deeplGlossary, false,DeepLWait,mycontext);
            if (result == "Error 403") {
                messageBox("error", __("Error in translation received status 403, authorisation refused.<br>Please check your licence in the options!!!"));
                //alert("Error in translation received status 403, authorisation refused.\r\nPlease check your licence in the options!!!");
                //  break;
            }
            else if (result == "Error 400") {
                messageBox("error", "Error in translation received status 400 with readyState == 3<br>Language: " + destlang + " not supported!");
                //alert("Error in translation received status 400 with readyState == 3 \r\nLanguage: " + language + " not supported!");
                // break;
            }
            else if (result == "Error 456") {
                messageBox("error", "Error 456 Quota exceeded. The character limit has been reached");
                // break;
            }
            else {
                if (errorstate != "OK") {
                    messageBox("error", "There has been some uncatched error: " + errorstate);
                    //alert("There has been some uncatched error: " + errorstate);
                    // break;
                }
            }
        }
        else if (transsel == "microsoft") {
            result = await microsoftTranslate(plural, destlang, record, apikeyMicrosoft, replacePreVerb, row, transtype, plural_line, locale, convertToLower, spellCheckIgnore, false);
            if (result == "Error 401") {
                messageBox("error", __("Error in translation received status 401, authorisation refused.<br>Please check your licence in the options!!!"));
                //alert("Error in translation received status 401, authorisation refused.\r\nPlease check your licence in the options!!!");
                //break;
            }
            else if (result == "Error 403") {
                messageBox("error", "Error in translation received status 403<br>Language: " + destlang + " not supported!");
                //alert("Error in translation received status 403  \r\nLanguage: " + language + " not supported!");
                // break;
            }
            else {
                if (errorstate != "OK") {
                    messageBox("error", "There has been some uncatched error: " + errorstate);
                    //alert("There has been some uncatched error: " + errorstate);
                    // break;
                }
            }
         }
         else if (transsel == "deepseek") {
                result = await translateWithDeepSeek(plural, destlang, record, apikeyDeepSeek, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, editor, counter, OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, false, openAiGloss);
                if (result == "Error 401") {
                    messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                    // alert("Error in translation received status 401 \r\nThe request is not authorized because credentials are missing or invalid.");
                    // break;
                    stop = true;
                }
                else if (result == "Error 403") {
                    messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                    //alert("Error in translation received status 403 with readyState == 3 \r\nLanguage: " + language + " not supported!");
                }
                else if (result == "Error 429") {
                    //messageBox("error", "Error in translation received status 429 :" + errorstate);
                    //alert("Error in translation received status 403 with readyState == 3 \r\nLanguage: " + language + " not supported!");
                    stop = true;
                }
                else {
                    if (errorstate != "OK") {
                        stop = true;
                        messageBox("error", "There has been some uncatched error: " + errorstate);
                        // break;
                        //alert("There has been some uncatched error: " + errorstate);
                    }
                }
            }
            else if (transsel == "Mistral") {
                        let editor = true;
                        result = await MistralTranslate(plural, destlang, record, apikeyMistral, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, editor, "1", MistralSelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss);
                        if (result == "Error 401") {
                            messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                            // alert("Error in translation received status 401 \r\nThe request is not authorized because credentials are missing or invalid.");
                        }
                        else if (result == "Error 403") {
                            messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                            //alert("Error in translation received status 403 with readyState == 3 \r\nLanguage: " + language + " not supported!");
                        }
                        else {
                            // console.debug("errorstate:",errorstate)
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                                //alert("There has been some uncatched error: " + errorstate);
                            }
                        }
        }
                    else if (transsel == "openRouter") {
                        let editor = false; 
                        result = await openRouterTranslate(plural, destlang, record, apikeyOpenRouter, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, editor, "1", OpenRouterSelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss);
                        if (result == "Error 401") {
                            messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                            // alert("Error in translation received status 401 \r\nThe request is not authorized because credentials are missing or invalid.");
                        }
                        else if (result == "Error 403") {
                            messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                            //alert("Error in translation received status 403 with readyState == 3 \r\nLanguage: " + language + " not supported!");
                        }
                        else {
                            // console.debug("errorstate:",errorstate)
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                                //alert("There has been some uncatched error: " + errorstate);
                            }
                        }
        }
        else if (transsel == "OpenAI") {
             result = await getTransOpenAI(original, destlang, e, apikeyOpenAI, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, editor, "1", OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss, transsel, URL, mycontext, apikeyMeta, MetaSelect, apikeyCerebras, CerebrasSelect);

            if (result == "Error 401") {
                messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                // alert("Error in translation received status 401 \r\nThe request is not authorized because credentials are missing or invalid.");
                // break;
                stop = true;
            }
            else if (result == "Error 403") {
                messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                //alert("Error in translation received status 403 with readyState == 3 \r\nLanguage: " + language + " not supported!");
            }
            else if (result == "Error 429") {
                //messageBox("error", "Error in translation received status 429 :" + errorstate);
                //alert("Error in translation received status 403 with readyState == 3 \r\nLanguage: " + language + " not supported!");
                stop = true;
            }
            else {
                if (errorstate != "OK") {
                    stop = true;
                    messageBox("error", "There has been some uncatched error: " + errorstate);
                    // break;
                    //alert("There has been some uncatched error: " + errorstate);
                }
            }
        }
         else if (transsel == "groq") {
                 let editor = false;
                 result = await groqTranslate(plural, destlang, record, apikeygroq, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, editor, "1", groqSelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss);
                 if (result == "Error 401") {
                           messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                            // alert("Error in translation received status 401 \r\nThe request is not authorized because credentials are missing or invalid.");
                 }
                 else if (result == "Error 403") {
                          messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                          //alert("Error in translation received status 403 with readyState == 3 \r\nLanguage: " + language + " not supported!");
                 }
                 else if (result == "Error 429") {
                     messageBox("error", "Error in translation received status 429 :");
                     //alert("Error in translation received status 403 with readyState == 3 \r\nLanguage: " + language + " not supported!");
                    stop = true;
                 }
                 else {
                            // console.debug("errorstate:",errorstate)
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                                //alert("There has been some uncatched error: " + errorstate);
                            }
                        }
                  }
        else if (transsel === "lingvanex") {
                  let is_editor = true
                  result = await translateWithLingvanex(plural, destlang, record, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower,  spellCheckIgnore, is_editor, apikeyLingvanex);
                  
         } 
         else if (transsel === "gemini") {
            let is_editor = true
            // console.debug("we translate with gemini plural")
                 result = await translateWithGemini(plural, destlang, record, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower,  spellCheckIgnore, is_editor, apikeyGemini,GeminiModel,GeminiPrompt);
                 if (result == "NOK") {
                     stop = true;
                     return "stop"
                 }
                       
             } 
        else if (transsel == "Claude") {
                let editor = true

                // Translate
             if (plural != "") {
                 let originals = [plural]
                    //console.debug("before gloss 4860:",openAiGloss)
                    const results = await translateLineByLine(apikeyClaude, originals, openAiGloss,destlang, record, row, transtype, plural_line,locale, convertToLower, current, editor,ClaudePrompt, OpenAITone,replacePreVerb,spellCheckIgnore,  convertToLower, locale,OpenAItemp,ClaudModel);
                
             }
        }
        else if (transsel === "Ollama") {
            let is_editor = is_Editor
            result = await translateWithOllama(plural, destlang, record, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower, OpenAItemp, spellCheckIgnore, OpenAITone, is_editor, openAiGloss, apikeyOllama, LocalOllama, ollamaModel,ollamaPrompt);
            hideTranslationSpinner();   
        }
        else if (transsel === "LMStudio") {
                let is_editor = false
                result = await translateWithLMStudio(plural, destlang, record, OpenAIPrompt, replacePreVerb, row, transtype, plural_line, formal, locale, convertToLower,  OpenAItemp, spellCheckIgnore, OpenAITone, is_editor, openAiGloss, apikeyOllama, LocalOllama, ollamaModel,ollamaPrompt,LMStudioWait);
                hideTranslationSpinner();
                if (result == "NOK") {
                    stop = true;
                    return "stop"
                    }
                } 
        
    }
    else {
       // console.debug("we are in plural second line pretranslated")
        // 21-06-2021 PSS fixed issue #86 no lookup was done for plurals
        // 17-08-2021 PSS additional fix #118 when translation is already present we only need the first part of the rowId
        let translatedText = pretrans;
        let rowId = row.split("-")[0];
        if (current.innerText == "current") {
            textareaElem1 = record.querySelector("textarea#translation_" + rowId + "_1");
            textareaElem1.innerText = translatedText;
            textareaElem1.value = translatedText;
            // the code below is to populate the Russion and Ukrain plurals
            textareaElem2 = record.querySelector("textarea#translation_" + rowId + "_2");
            if (textareaElem2 != null) {
                plural = plural + "_02"
                let pretrans = await findTransline(plural, destlang);
                //console.debug("res:", pretrans)
                translatedText = pretrans
                //textareaElem2.innerText = translatedText;
                textareaElem2.value = translatedText;
            }

            textareaElem3 = record.querySelector("textarea#translation_" + rowId + "_3");
            //console.debug("elem3:", textareaElem3)
            if (textareaElem3 != null) {
                plural = plural + "_03"
                let pretrans = await findTransline(plural, destlang);
                //console.debug("res:", pretrans)
                translatedText = pretrans
                //textareaElem3.innerText = translatedText;
                textareaElem3.value = translatedText;
            }

            // Populate the second line in preview Plural
            //if (prevstate != "current") {
            let preview = document.querySelector("#preview-" + rowId + " td.translation");
            if (preview != null) {
                
                previewElem.innerText = pretrans;
                previewElem.TextContent = pretrans;
                previewElem.value = pretrans;
                    let myLi = document.querySelector("#preview-" + rowId + " .translation li:nth-of-type(2)");
                    var element1 = document.createElement("div");
                    element1.setAttribute("class", "trans_local_div");
                    element1.setAttribute("id", "trans_local_div");
                    //PSS
                    element1.appendChild(document.createTextNode(__("Local")));
                    myLi.appendChild(element1);
                }
            //}
        }
        else {
            // This is pretrans line to add
            //console.debug("translated plural row:",row,rowId)
            textareaElem1 = document.querySelector("textarea#translation_" + rowId + "_1");
            // the code below is to populate the Russion and Ukrain plurals
            textareaElem2 = record.querySelector("textarea#translation_" + rowId + "_2");
            if (textareaElem2 != null) {
                plural = plural + "_02"
                let pretrans = await findTransline(plural, destlang);
                if (pretrans != null) {
                    //console.debug("res:", pretrans)
                    translatedText = pretrans
                    //textareaElem2.innerText = translatedText;
                    textareaElem2.value = translatedText;
                }
            }

            textareaElem3 = record.querySelector("textarea#translation_" + rowId + "_3");
            //console.debug("elem3:", textareaElem3)
            if (textareaElem3 != null) {
                plural = plural + "_03"
                let pretrans = await findTransline(plural, destlang);
                if (pretrans != null) {
                    //console.debug("res:", pretrans)
                    translatedText = pretrans
                   // textareaElem3.innerText = translatedText;
                    textareaElem3.value = translatedText;
                }
            }

            previewElem = document.querySelector("#preview-" + row + " li:nth-of-type(2) .translation-text");
           // console.debug("previewElem 4207:",previewElem)
            if (previewElem != null) {
                previewElem.innerText = translatedText;
                previewElem.value = translatedText;
                var element1 = document.createElement("div");
                let myLi = document.querySelector("#preview-" + row + " .translation li:nth-of-type(2)");
                element1.setAttribute("class", "trans_local_div");
                element1.setAttribute("id", "trans_local_div");
                //PSS
                element1.appendChild(document.createTextNode(__("Local")));
                myLi.appendChild(element1);
            }
        }
    }

    current = await document.querySelector("#editor-" + row + " div.editor-panel__left div.panel-header span.panel-header__bubble");
    //console.debug("current:", current)
    current.innerText = "transFill"
    current.value = "transFill"
    select = document.querySelector(`#editor-${row} div.editor-panel__right div.panel-content .meta`);
    //select = next_editor.getElementsByClassName("meta");
    //console.debug("select 4224:",select)
    var status = select.querySelector("dd");
    //console.debug("status:",status)
    status.innerText = "transFill";
    status.value = "transFill";
   
}

function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function translatePage(apikey, apikeyCerebras, apikeyDeepl, apikeyMicrosoft, apikeyKimi, apikeyOpenAI, apikeyMistral, apikeyClaude, apikeyDeepSeek, apikeyTranslateio, apikeyNLP, OpenAIPrompt, transsel, destlang, postTranslationReplace, preTranslationReplace, formal, convertToLower, DeeplFree, OpenAISelect, MistralSelect, openAIWait, OpenAItemp, spellCheckIgnore, deeplGlossary, OpenAITone, DeepLWait, openAiGloss, ClaudePrompt, ClaudeModel, apikeyOllama, LocalOllama, ollamaModel, ollamaPrompt, apikeyLingvanex, apikeyGemini, GeminiModel, GeminiPrompt, LMStudioWait, apikeyOpenRouter, OpenRouterSelect, apikeygroq, groqSelect, BatchSize, KimiSelect, CerebrasSelect, laraAccessKeyId, laraAccessKeySecret, apikeyMeta, MetaSelect) {

    var myheader = document.querySelector('header');
    
    progressbar = document.querySelector(".indeterminate-progress-bar");
    inprogressbar = document.querySelector(".indeterminate-progress-bar__progress")
    //console.debug("glos:", openAiGloss)
    if (progressbar == null) {
        progressbar = createProgressBar();
        myheader.after(progressbar);
        progressbar.style.display = 'block';
    }
    else {
        // we need to remove the style of inprogress to see the animation again
        inprogressbar.style = ""
        progressbar.style.display = 'block';
    }

    //24-07-2023 PSS corrected an error causing DeepL, Google, and Microsoft to translate very slow
    if (transsel == 'OpenAI') {
        vartime = convertToNumber(openAIWait);
    }
    else if (transsel == 'Claude') {
        vartime = convertToNumber(openAIWait);
    }
    else if (transsel == 'groq') {
        vartime = convertToNumber(openAIWait);
    }
    else if (transsel == "LMStudio") {
        vartime = convertToNumber(openAIWait);
    }

    // console.debug("transsel:", transsel)
    

    if (transsel == "groq") {

        result = await translatePageGroq(
            apikeygroq,
            OpenAIPrompt,
            transsel,
            destlang,
            preTranslationReplace,
            postTranslationReplace,
            formal,
            convertToLower,
            groqSelect,
            OpenAItemp,
            spellCheckIgnore,
            OpenAITone,
            openAiGloss,
            BatchSize)
    }
    else if (transsel == "cerebras") {
        let URL = "https://api.cerebras.ai/v1/chat/completions";
        const result = await translatePageOpenAI(
            apikeyOpenAI,            // API key (OpenAI key, or your Cerebras key)
            OpenAIPrompt,            // shared prompt template ({{toLanguage}}, {{tone}}, {{glossary}}, {{text}})
            transsel,               // transsel (as passed to translatePageGroq)
            destlang,               // target language code, e.g. "nl"
            preTranslationReplace,  // pre-translation replace rules
            postTranslationReplace, // post-translation replace rules
            formal,                 // formal flag
            convertToLower,         // convertToLower flag
            OpenAISelect,           // selected model, e.g. "gpt-4" or "gpt-oss-120b"
            OpenAItemp,             // temperature
            spellCheckIgnore,       // spellCheckIgnore
            OpenAITone,             // tone, e.g. "formal" / "strict"
            openAiGloss,            // glossary source
            URL,                    // Cerebras endpoint URL (ignored for OpenAI) ← NEW
            BatchSize,
            apikeyMeta,
            MetaSelect,  
            apikeyCerebras,
            CerebrasSelect
        );

    }
    else if (transsel == "Claude") {
        let is_editor = false
        result = await translatePageClaude(
            apikeyClaude,
            ClaudePrompt,
            ClaudeModel,
            destlang,
            preTranslationReplace,
            postTranslationReplace,
            formal,
            convertToLower,
            is_editor,
            OpenAItemp,
            spellCheckIgnore,
            OpenAITone,
            openAiGloss
        )

    }

    else if (transsel == "kimi") {
        //console.debug("we translate with Kimi")
        let is_editor = false
        result = await translatePageKimi(destlang, apikeyKimi, OpenAIPrompt, formal, locale, convertToLower, editor, KimiSelect, OpenAItemp, spellCheckIgnore, OpenAITone, is_editor, openAiGloss,preTranslationReplace,postTranslationReplace)
    
    }
    else if (transsel == "koboldCpp") {
        //console.debug("we translate with koboldCpp")
        let is_editor = false
        let koboldUrl = "http://localhost:5001" 
        result = await translatePageKobold(koboldUrl, OpenAIPrompt, transsel, destlang, preTranslationReplace, postTranslationReplace, formal, convertToLower, OpenAItemp, spellCheckIgnore, OpenAITone, openAiGloss, 5)
    }
    else if (transsel == "OpenAI") {
        //   console.debug("we translate with openAI in batch")
        let URL = "";
        const result = await translatePageOpenAI(
            apikeyOpenAI,            // API key (OpenAI key, or your Cerebras key)
            OpenAIPrompt,            // shared prompt template ({{toLanguage}}, {{tone}}, {{glossary}}, {{text}})
            transsel,               // transsel (as passed to translatePageGroq)
            destlang,               // target language code, e.g. "nl"
            preTranslationReplace,  // pre-translation replace rules
            postTranslationReplace, // post-translation replace rules
            formal,                 // formal flag
            convertToLower,         // convertToLower flag
            OpenAISelect,           // selected model, e.g. "gpt-4" or "gpt-oss-120b"
            OpenAItemp,             // temperature
            spellCheckIgnore,       // spellCheckIgnore
            OpenAITone,             // tone, e.g. "formal" / "strict"
            openAiGloss,            // glossary source
            URL,                    // Cerebras endpoint URL (ignored for OpenAI) ← NEW
            BatchSize,             // optional; defaults to 10 if omitted
            apikeyMeta,
            MetaSelect,
            apikeyCerebras,
            CerebrasSelect
        );
    }

    else if (transsel == "meta") {
     //   console.debug("we translate with openAI in batch")
        let URL = "https://api.meta.ai/v1/chat/completions";
        const result = await translatePageOpenAI(
            apikeyOpenAI,            // API key (OpenAI key, or Meta key)
            OpenAIPrompt,            // shared prompt template ({{toLanguage}}, {{tone}}, {{glossary}}, {{text}})
            transsel,               // transsel (as passed to translatePageGroq)
            destlang,               // target language code, e.g. "nl"
            preTranslationReplace,  // pre-translation replace rules
            postTranslationReplace, // post-translation replace rules
            formal,                 // formal flag
            convertToLower,         // convertToLower flag
            OpenAISelect,           // selected model, e.g. "gpt-4" or "gpt-oss-120b"
            OpenAItemp,             // temperature
            spellCheckIgnore,       // spellCheckIgnore
            OpenAITone,             // tone, e.g. "formal" / "strict"
            openAiGloss,            // glossary source
            URL,                    // Cerebras endpoint URL (ignored for OpenAI) ← NEW
            BatchSize,               // optional; defaults to 10 if omitted
            apikeyMeta,
            MetaSelect,
            apikeyCerebras,
            CerebrasSelect
        );
    }
    else if (transsel == "openRouter") {
        //console.debug("we translate with openrouter")
        //console.debug("page openrouter:",openAiGloss)
        let is_editor = false
        result = await translatePageOpenRouter(
            apikeyOpenRouter, OpenAIPrompt, OpenRouterSelect,
            destlang, preTranslationReplace, postTranslationReplace,
            formal, convertToLower, is_editor, OpenAItemp,
            spellCheckIgnore, OpenAITone, openAiGloss,BatchSize
         );
    }
    else {
       
        var vartime = 100;
        var stop = false;
        var editor = false;
        var counter = 0;
        var myrecCount = 0;
        const is_pte = document.querySelector("#bulk-actions-toolbar-top") !== null;
        const checkboxSelector = is_pte ? '.checkbox input' : '.myCheckBox input';
        const checkedCount = Array.from(document.querySelectorAll(checkboxSelector)).filter(e => e.checked).length;
        

        if (transsel == "LMStudio") {
            result = await checkModelAndContinue(ollamaModel);
            if (!result) {
                return
            }
        }

      
        //console.debug("DeepL:",transsel,DeepLWait)
        else if (transsel == 'deepl') {
            // console.debug("we have deepl")
            timeout = 0
            vartime = convertToNumber(DeepLWait)
        }
        locale = checkLocale();
        // We need to fetch the setting for mocking

        if (typeof (Storage) !== "undefined") {
            interCept = localStorage.getItem("interXHR");
        }
        else {
            interCept = false;
            //console.debug("Cannot read localstorage, set intercept to false");
        }

        // Check if the value exists and is either "true" or "false"
        if (interCept === null || (interCept !== "true" && interCept !== "false")) {
            // If the value is not present or not a valid boolean value, set it to false
            interCept = false;
            localStorage.setItem("interXHR", interCept);
        }

        sendMessageToInjectedScript({ action: 'updateInterceptRequests', interceptRequests: interCept });

        // 19-06-2021 PSS added animated button for translation at translatePage
        let translateButton = document.querySelector(".wptfNavBarCont a.translation-filler-button");
        if (translateButton != null) {
            translateButton.innerText = __("Translate");
        }
        //console.debug("Button classname:", translateButton.className);
        // 30-10-2021 PSS fixed issue #155 let the button spin again when page is already translated
        if (translateButton.className == "translation-filler-button") {
            translateButton.className += " started";
        }
        else {
            translateButton.classList.remove("translation-filler-button", "started", "translated");
            translateButton.classList.remove("translation-filler-button", "restarted", "translated");
            translateButton.className = "translation-filler-button restarted";
        }
        if (typeof postTranslationReplace != "undefined" && postTranslationReplace.length != 0) {
            if (typeof preTranslationReplace != "undefined" && preTranslationReplace.length != 0) {
                // PSS 21-07-2022 Currently when using formal, the translation is still default #225
                setPostTranslationReplace(postTranslationReplace, formal);
                //console.debug("preTranslationReplace:", preTranslationReplace)
                setPreTranslationReplace(preTranslationReplace);
                
                myrecCount = document.querySelectorAll("tr.editor")
                tableRecords = document.querySelectorAll("tr.editor div.editor-panel__left div.panel-content").length;
                const translateButton = document.querySelector(".wptfNavBarCont a.translation-filler-button");
                const progressbar = document.querySelector(".indeterminate-progress-bar");
                
                let counter = 0;
                const currWindow = window.self;
                if (checkedCount === 0) {
                    // prompt to select all
                    let title = __("Translatepage");
                    return cuteAlert({
                        type: "question",
                        title: title,
                        message: __("There are no records selected, <br>are you sure you want to select all records?"),
                        confirmText: __("Confirm"),
                        cancelText: __("Cancel"),
                        myWindow: currWindow
                    }).then(async (e) => {
                        if (e === "confirm") {
                            await setcheckBox();
                            let noDiff = false
                            await setToonDiff({ toonDiff: noDiff });
                            for (const record of myrecCount) {
                                //  await delay(vartime); // Wait the delay before starting next iteration

                                let mytransType = "none";
                                const rowfound = record.id;
                                const match = rowfound.match(/^editor-(\d+(?:-\d+)?)$/);
                                const row = match ? match[1] : null;
                                preview = getPreview(row)
                                if (is_pte) {
                                    checkset = preview.querySelector("th.checkbox input");
                                }
                                else {
                                    checkset = preview.querySelector(".myCheckBox input");
                                }

                                if (!row) {
                                    console.debug(`No match found for record id: ${rowfound}`);
                                    continue;  // Skip to next record
                                }

                                counter++;
                                if (checkset.checked == true) {
                                    try {
                                        let mycontext = record.getElementsByClassName("context bubble")[0]?.innerText || "";
                                        mytransType = await handleType(
                                            row,
                                            record,
                                            destlang,
                                            transsel,
                                            apikey,
                                            apikeyDeepl,
                                            apikeyDeepSeek,
                                            apikeyMicrosoft,
                                            apikeyOpenAI,
                                            apikeyOpenRouter,
                                            apikeyMistral,
                                            apikeyClaude,
                                            apikeyTranslateio,
                                            apikeyNLP,
                                            OpenAIPrompt,
                                            transsel,
                                            destlang,
                                            postTranslationReplace,
                                            preTranslationReplace,
                                            formal,
                                            convertToLower,
                                            DeeplFree,
                                            OpenAISelect,
                                            OpenRouterSelect,
                                            openAIWait,
                                            OpenAItemp,
                                            spellCheckIgnore,
                                            deeplGlossary,
                                            OpenAITone,
                                            DeepLWait,
                                            openAiGloss,
                                            counter,
                                            editor,
                                            ClaudePrompt,
                                            ClaudeModel,
                                            apikeyOllama,
                                            LocalOllama,
                                            ollamaModel,
                                            ollamaPrompt,
                                            apikeyLingvanex,
                                            apikeyGemini,
                                            GeminiModel,
                                            GeminiPrompt,
                                            MistralSelect,
                                            LMStudioWait,
                                            apikeygroq,
                                            groqSelect,
                                            mycontext,
                                            laraAccessKeyId,
                                            laraAccessKeySecret,
                                            apikeyCerebras

                                        );

                                    } catch (err) {
                                        console.error(`Translation failed for row ${row}:`, err);
                                    }

                                    if (mytransType == "stop") {
                                        if (translateButton) {
                                            translateButton.classList.add("translated");
                                            translateButton.innerText = __("Translated");
                                        }

                                        if (progressbar) {
                                            progressbar.style.display = "none";
                                        }
                                        break
                                    }
                                    // When all rows are translated
                                    if (counter === myrecCount.length) {
                                        if (translateButton) {
                                            translateButton.classList.add("translated");
                                            translateButton.innerText = __("Translated");
                                        }

                                        if (progressbar) {
                                            progressbar.style.display = "none";
                                        }
                                        messageBox("info", __("Translation is ready"));
                                    }
                                }
                            }
                            if (translateButton) {
                                translateButton.classList.add("translated");
                                translateButton.innerText = __("Translated");
                            }
                            if (progressbar) {
                                progressbar.style.display = "none";
                            }
                            messageBox("info", __("Translation is ready"));

                            // await saveLocal_2(bulk_timer);
                        } else {
                            if (progressbar) {
                                progressbar.style.display = "none";
                            }

                            messageBox("info", __("Translatepage cancelled"));
                        }
                    });
                } else {
                    //const translateButton = document.querySelector(".wptfNavBarCont a.translation-filler-button");
                    //const progressbar = document.querySelector(".indeterminate-progress-bar");
                    //await delay(vartime); // Wait the delay before starting this iteration
                    for (const record of myrecCount) {
                        await delay(vartime); // Wait the delay before starting next iteration

                        let mytransType = "none";
                        const rowfound = record.id;
                        const match = rowfound.match(/^editor-(\d+(?:-\d+)?)$/);
                        const row = match ? match[1] : null;
                        preview = getPreview(row)
                        if (is_pte) {
                            checkset = preview.querySelector(".checkbox input");
                        }
                        else {
                            checkset = preview.querySelector(".myCheckBox input");
                        }

                        if (!row) {
                            console.debug(`No match found for record id: ${rowfound}`);
                            continue;  // Skip to next record
                        }
                        let mycontext = record.getElementsByClassName("context bubble")[0]?.innerText || "";

                        counter++;
                        if (checkset.checked == true) {
                            try {
                                mytransType = await handleType(row, record, destlang, transsel, apikey, apikeyDeepl, apikeyDeepSeek, apikeyMicrosoft, apikeyOpenAI, apikeyOpenRouter, apikeyMistral, apikeyClaude, apikeyTranslateio, apikeyNLP, OpenAIPrompt, transsel, destlang, postTranslationReplace, preTranslationReplace, formal, convertToLower, DeeplFree, OpenAISelect, OpenRouterSelect, openAIWait, OpenAItemp, spellCheckIgnore, deeplGlossary, OpenAITone, DeepLWait,
                                    openAiGloss,
                                    counter,
                                    editor,
                                    ClaudePrompt,
                                    ClaudeModel,
                                    apikeyOllama,
                                    LocalOllama,
                                    ollamaModel,
                                    ollamaPrompt,
                                    apikeyLingvanex,
                                    apikeyGemini,
                                    GeminiModel,
                                    GeminiPrompt,
                                    MistralSelect,
                                    LMStudioWait,
                                    apikeygroq,
                                    groqSelect,
                                    mycontext,
                                    laraAccessKeyId,
                                    laraAccessKeySecret
                                );

                            } catch (err) {
                                console.error(`Translation failed for row ${row}:`, err);
                            }

                            if (mytransType == "stop") {
                                if (translateButton) {
                                    translateButton.classList.add("translated");
                                    translateButton.innerText = __("Translated");
                                }

                                if (progressbar) {
                                    progressbar.style.display = "none";
                                }
                                break
                            }
                            // When all rows are translated
                            if (counter === myrecCount.length) {
                                if (translateButton) {
                                    translateButton.classList.add("translated");
                                    translateButton.innerText = __("Translated");
                                }

                                if (progressbar) {
                                    progressbar.style.display = "none";
                                }
                                messageBox("info", __("Translation is ready"));
                            }
                        }
                    }
                    if (translateButton) {
                        translateButton.classList.add("translated");
                        translateButton.innerText = __("Translated");
                    }
                    if (progressbar) {
                        progressbar.style.display = "none";
                    }
                    // if (mytransType != "stop") {
                    //      messageBox("info", __("Translation is ready"));
                    // }
                }
            }
            else {
                messageBox("error", __("Your pretranslate replace verbs are not populated add at least on line!"));
                // 07-07-2021 Fix for issue #98
                translateButton = document.querySelector(".paging a.translation-filler-button");
                translateButton.className += " after_error";
            }
        } else {
            messageBox("error", __("Your postreplace verbs are not populated add at least on line!"));
            // 07-07-2021 Fix for issue #98
            translateButton = document.querySelector(".paging a.translation-filler-button");
            translateButton.className += " after_error";
        }

        //console.debug("translatePage ready")
        if (progressbar) {
            progressbar.style.display = "none";
        }
    }
}


function check_span_missing(row, plural_line) {
    //console.debug("check_span_missing plural_line:",row,plural_line)
    let preview = document.querySelector("#preview-" + row + " td.translation");
    let spanmissing = preview.querySelector(" span.missing");
    //console.debug("check_span_missing:",spanmissing)
    if (spanmissing != null) {
        if (plural_line == "2") {
            // only remove when it is present and first plural line
            spanmissing.remove();
        }
        if (plural_line != "2") {
            var ul = document.createElement("ul");
            ul.classList.add('ul-plural');
            preview.appendChild(ul);
             //console.debug("ul found:",ul)
             //ul.className = "ul-plural"
            var li1 = document.createElement("li");
            li1.style.cssText = "text-align: -webkit-match-parent; padding-bottom: .2em; border-bottom: 1px dotted #72777c;";
            ul.appendChild(li1);
            var small = document.createElement("small");
            //  li1.appendChild(small);
            small.appendChild(document.createTextNode("Singular:"));
            var br = document.createElement("br");
            li1.appendChild(br);
            var myspan1 = document.createElement("span");
            myspan1.className = "translation-text";
            li1.appendChild(myspan1);
            myspan1.appendChild(document.createTextNode("empty"));
            // Also create the second li
           var li2 = document.createElement("li");
           ul.appendChild(li2);
           // var small = document.createElement("small");
           // li2.appendChild(small);
           //small.appendChild(document.createTextNode("Plural:"));
           //  var br = document.createElement("br");
           //  li2.appendChild(br);
           var myspan2 = document.createElement("span");
           myspan2.className = "translation-text";
           li2.appendChild(myspan2);
           myspan2.appendChild(document.createTextNode("empty"));
    }
    }
    else  {
    previewElem = document.querySelector("#preview-" + row + " .translation.foreign-text li:nth-of-type(1)");
    //console.debug("previewElem 5388:", previewElem)
    if (previewElem == null) {
        var ul = document.createElement("ul");
        var li1 = document.createElement("li");
        var small = document.createElement("small");
        
        small.appendChild(document.createTextNode("Singular:"));
        li1.appendChild(small);
        var br = document.createElement("br");
        li1.appendChild(br);
        ul.appendChild(li1)
        var myspan1 = document.createElement("span");
        myspan1.className = "translation-text";
        li1.appendChild(myspan1);

        // ul.classList.add('ul-plural');
         var li2 = document.createElement("li");
        var small = document.createElement("small");
        
        small.appendChild(document.createTextNode("Plural:"));
        li2.appendChild(small);
        var br = document.createElement("br");
        li2.appendChild(br);
        ul.appendChild(li2)
        var myspan1 = document.createElement("span");
        myspan1.className = "translation-text";
        li2.appendChild(myspan1);
        preview.appendChild(ul);
    }
    else {

   
    //console.debug("ul found:", ul)
    var li2 = document.createElement("li");
    // PSS 123
    var br = document.createElement("br");
    // li2.appendChild(br);
    var myspan2 = document.createElement("span");
    myspan2.className = "translation-text";
    // li2.appendChild(myspan2);
    previewElem.appendChild(myspan2)
    
    }
 
    }

}

async function checkEntry(rowId, postTranslationReplace, formal, convertToLower, spellCheckIgnore) {
    var translatedText;
    var editor;
    var plural;
    var preview;
    var preview_textElem;
    //console.debug("checkentry started")
    setPostTranslationReplace(postTranslationReplace, formal);
    editor = await document.querySelector(`#editor-${rowId} div.editor-panel__left div.panel-content`)

    // We need to populate the corrected preview as well
    preview = getPreview(rowId);
    preview_textElem = preview.getElementsByClassName("translation foreign-text");

    let original = editor.querySelector("span.original-raw").innerText;
    let text = editor.querySelector("textarea.foreign-text").value;
    let checkTranslateButton = await document.querySelector(`#editor-${rowId} .checktranslation-entry-my-button`)
    checkTranslateButton.className = "checktranslation-entry-my-button"
    if (toBoolean(DebugMode)) console.debug("Checkentry before replace:" ,text);
    translatedText = replaceVerbInTranslation(original, text, replaceVerb, debug = false, formal)
    // posprocess the translation
    translatedText = postProcessTranslation(original, translatedText, replaceVerb, translatedText, "checkEntry", convertToLower, spellCheckIgnore, locale);
    if (toBoolean(DebugMode)) console.debug("Checkentry before replace:" ,translatedText);
    translatedText = replaceVerbInTranslation(original, translatedText, replaceVerb, debug = false, formal)
    if (toBoolean(DebugMode)) console.debug("Checkentry after replace:" ,translatedText);
    textareaElem = editor.querySelector("textarea.foreign-text");
    if (textareaElem != null && typeof textareaElem != "undefined") {
        textareaElem.innerText = translatedText;
        textareaElem.value = translatedText;
        textareaElem.textContent =translatedText
        requestAnimationFrame(() => {
            textareaElem.style.height = "auto";
            textareaElem.style.height = textareaElem.scrollHeight + "px";
        });
        
    }
    //preview_textElem[0].innerHTML = translatedText
    preview_textElem[0].TextContent = translatedText
    preview_textElem[0].innerText = translatedText
    preview_textElem[0].value = translatedText
    // We need to get the original of the plural
    plural = await editor.querySelector(`#editor-${rowId} .source-string__plural span.original-raw`);
    if (plural != null) {
        original = plural.innerText;
        if (original != null) {
            let newrowId = rowId.split("-")[0];
            textareaElem1 = editor.querySelector("textarea#translation_" + newrowId + "_1");
            let pluralText = textareaElem1.value;
            translatedText = postProcessTranslation(original, pluralText, replaceVerb, text, "checkEntry", convertToLower, spellCheckIgnore, locale);
            translatedText = replaceVerbInTranslation(original, translatedText, replaceVerb, debug = false, formal)
          //  console.debug("translatedtext in checkentry:",translatedText)
            textareaElem1.value = translatedText
        }
    }
    if (checkTranslateButton != null) {
        checkTranslateButton.className = "checktranslation-entry-my-button ready";
        checkTranslateButton.style.color = 'white';
    }
}

async function setLowerCase(rowId, spellCheckIgnore) {
    var translatedText;
    var editor;
    editor = await document.querySelector(`#editor-${rowId} div.editor-panel__left div.panel-content`)
    let original = editor.querySelector("span.original-raw").innerText;
    let text = editor.querySelector("textarea.foreign-text").value;
    // posprocess the translation
    textareaElem = editor.querySelector("textarea.foreign-text");
    if (text != "") {
        translatedText = convert_lower(text, spellCheckIgnore);
        textareaElem.innerText = translatedText;
        textareaElem.value = translatedText;
        requestAnimationFrame(() => {
            textareaElem.style.height = "auto";
        });
        
        //textareaElem.style.height = textareaElem.scrollHeight + "px";
        // We need to get the original of the plural
        plural = await editor.querySelector(`#editor-${rowId} .source-string__plural span.original-raw`);
        if (plural != null) {
            original = plural.innerText;
            if (original != null) {
                let newrowId = rowId.split("-")[0];
                textareaElem1 = editor.querySelector("textarea#translation_" + newrowId + "_1");
                let pluralText = textareaElem1.value;
                translatedText = convert_lower(text, spellCheckIgnore);
                textareaElem1.value = translatedText
            }
        }
    }
}


// CHANGES vs original:
// 1. Added `koboldUrl` parameter at the end of the function signature
// 2. Added `koboldCpp` branch in the singular block (after "LMStudio")
// 3. Added `koboldCpp` branch in the plural block (after "LMStudio")

async function translateEntry(rowId, apikey, apikeyCerebras, apikeyDeepl, apikeyDeepSeek, apikeyTranslatio, apikeyMicrosoft, apikeyOpenAI, apikeyMistral, apikeyClaude, apikeyKimi, apikeyNLP, OpenAIPrompt, ClaudePrompt, transsel, destlang, postTranslationReplace, preTranslationReplace, formal, convertToLower, DeeplFree, OpenAISelect, MistralSelect, OpenAItemp, spellCheckIgnore, deeplGlossary, OpenAITone, openAiGloss, ClaudModel, apikeyOllama, LocalOllama, ollamaModel, ollamaPrompt, apikeyLingvanex, apikeyGemini, GeminiModel, GeminiPrompt, LMStudioWait, apikeyOpenRouter, OpenRouterSelect, apikeygroq, groqSelect, KimiSelect, CerebrasSelect, koboldUrl,apikeylara_accessKeyId,lara_accessKeySecret,apikeyMeta, MetaSelect) {
    var translateButton;
    var result;
    var DeepLWait = 0;
    errorstate = "OK"
    let myTextareaElem = ""
    locale = checkLocale();
    let myprompt = OpenAIPrompt
    if (transsel == "LMStudio") {
        result = await checkModelAndContinue(ollamaModel);
        if (!result) {
            return
        }
    }
     
   // console.debug("top_k:", Top_k)
    if (transsel == "LibreTrans") {
        const libreRunning = await isLibreTranslateRunning();
        if (libreRunning) {
            console.log("✅ LibreTranslate draait lokaal");
        } else {
            messageBox("error", "LibreTranslate server is not running!</br>Start the server to continue " + errorstate);
            console.debug("❌ LibreTranslate niet beschikbaar");
            return
        }
    }

    currWindow = window.self;
    if (typeof (Storage) !== "undefined") {
        interCept = localStorage.getItem("interXHR");
    } else {
        interCept = false;
    }
    if (interCept === null || (interCept !== "true" && interCept !== "false")) {
        interCept = false;
        localStorage.setItem("interXHR", interCept);
    }
    sendMessageToInjectedScript({ action: 'updateInterceptRequests', interceptRequests: interCept });

    translateButton = document.querySelector(`#translate-${rowId}-translation-entry-my-button`);
    if (translateButton == null) {
        translateButton = document.querySelector(`#translate-${rowId}--translation-entry-my-button`);
    }
    if (translateButton.className == "translation-entry-my-button") {
        translateButton.className += " started";
    } else {
        translateButton.classList.remove("translation-entry-my-button", "started", "translated");
        translateButton.classList.remove("translation-entry-my-button", "restarted", "translated");
        translateButton.className = "translation-entry-my-button restarted";
        translateButton.innerText = __("Translate")
    }
    let preview = document.querySelector(`#preview-${rowId} .translation.foreign-text`);
    let g = document.querySelector(`#editor-${rowId} div.editor-panel__left`);
    var current = g.querySelector("span.panel-header__bubble");
    var transtype = "";
    var plural_line = "";
    var checkplural = "";
    var myWindow = window.self
    var checkplural = document.querySelector(`#editor-${rowId} .source-string__plural span.original`);
    if (checkplural == null) {
        transtype = "single";
    } else {
        transtype = "plural";
        plural_line = "1";
    }
    detail_preview = getPreview(rowId)
    detail_glossary = detail_preview.querySelector(`.glossary-word`)
    if (detail_glossary != null) {
        detail_glossary = true
    } else {
        detail_glossary = false
    }

    if (typeof postTranslationReplace != "undefined" && postTranslationReplace.length != 0) {
        if (preTranslationReplace.length != 0) {
            setPostTranslationReplace(postTranslationReplace, formal);
            setPreTranslationReplace(preTranslationReplace);
            let e = document.querySelector(`#editor-${rowId} div.editor-panel__left div.panel-content`);
            let original = e.querySelector("span.original-raw").innerText;
            let mycontext = e.getElementsByClassName("context bubble")[0]?.innerText || "";
            //console.debug("Context:",mycontext)
            let toTranslate = true;
            let element = e.querySelector(".source-details__comment");
            if (element != null) {
                let comment = e.querySelector("#editor-" + rowId + " .source-details__comment p").innerText;
                toTranslate = checkComments(comment.trim());
            }

            myTextareaElem = e.querySelector("textarea.foreign-text");
            myTextareaElem.innerText = "";
            myTextareaElem.value = "";
            requestAnimationFrame(() => {
                myTextareaElem.style.height = "auto"
            });
            if (toTranslate) {
                let pretrans = await findTransline(original, destlang)
                if (pretrans == "notFound") {
                    if (transsel == "meta") {
                        let editor = true;
                        let URL = "https://api.meta.ai/v1/chat/completions";

                        result = await getTransOpenAI(original, destlang, e, apikeyOpenAI, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, editor, "1", OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss, transsel, URL, mycontext,apikeyMeta,MetaSelect,apikeyCerebras);
                        if (result == "Error 401") {
                            messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                        } else if (result == "Error 403") {
                            messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                        } else {
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                            }
                        }
                    }
                    if (transsel == "cerebras") {
                        let editor = true;
                        let URL = "https://api.cerebras.ai/v1/chat/completions";
                        
                        result = await getTransOpenAI(original, destlang, e, apikeyOpenAI, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, editor, "1", OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss, transsel, URL, mycontext, apikeyMeta, MetaSelect, apikeyCerebras, CerebrasSelect);
                        if (result == "Error 401") {
                            messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                        } else if (result == "Error 403") {
                            messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                        } else {
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                            }
                        }
                    }
                    if (transsel == "LaraTrans") {
                        is_editor = true
                        laraAccessKeyId = apikeylara_accessKeyId
                        laraAccessKeySecret = lara_accessKeySecret
                        const result = await translateWithLara(
                            original,
                            destlang,
                            e,
                            replacePreVerb,
                            rowId,
                            transtype,
                            plural_line,
                            formal,
                            locale,
                            convertToLower,
                            spellCheckIgnore,
                            is_editor,
                            laraAccessKeyId,
                            laraAccessKeySecret,
                            OpenAIPrompt,
                            openAiGloss,
                            mycontext
                        );
                    }
                    if (transsel == "LibreTrans") {
                        is_editor = true
                        result = await transLibre(original, destlang, e, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, OpenAItemp, spellCheckIgnore, OpenAITone, is_editor, openAiGloss)
                    }
                    else if (transsel == "alibaba") {
                        let editor = true;
                        
                        result = await getTransOpenAI(original, destlang, e, apikeyOpenAI, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, editor, "1", OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss, transsel, URL, mycontext, apikeyMeta, MetaSelect, apikeyCerebras, CerebrasSelect);
                        if (result == "Error 401") {
                            messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                        } else if (result == "Error 403") {
                            messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                        } else {
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                            }
                        }
                    }
                    else if (transsel == "translation_io") {
                        is_entry = true
                        result = await translateWithGolinguist(original, "nl-nl", e, rowId, apikeyTranslatio, replacePreVerb, spellCheckIgnore, transtype, plural_line, formal, locale, convertToLower, DeeplFree, spellCheckIgnore, deeplGlossary, is_entry)
                    }
                    else if (transsel == "google") {
                       // console.debug("google:", replacePreVerb)
                        result = await googleTranslate(original, destlang, e, apikey, replacePreVerb, rowId, transtype, plural_line, locale, convertToLower, spellCheckIgnore, deeplGlossary, is_entry);
                        if (errorstate == "Error 400") {
                            messageBox("error", __("API key not valid. Please pass a valid API key.<br>Please check your licence in the options!!!"));
                        } else {
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                            }
                        }
                    }
                    else if (transsel == "deepl") {
                        is_entry = true
                        deepLTranslate(original, destlang, e, apikeyDeepl, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, DeeplFree, spellCheckIgnore, deeplGlossary, is_entry, DeepLWait, mycontext)
                    }
                    else if (transsel == "microsoft") {
                        result = await microsoftTranslate(original, destlang, e, apikeyMicrosoft, replacePreVerb, rowId, transtype, plural_line, locale, convertToLower, spellCheckIgnore,openAiGloss);
                        if (result == "Error 401") {
                            messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                        } else if (result == "Error 403") {
                            messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                        } else {
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                            }
                        }
                    }
                    else if (transsel == "deepseek") {
                        let editor = true;
                        result = await translateWithDeepSeek(original, destlang, e, apikeyDeepSeek, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, editor, "1", OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss);
                        if (result == "Error 401") {
                            messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                        } else if (result == "Error 403") {
                            messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                        } else {
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                            }
                        }
                    }

                    else if (transsel == "kimi") {
                       
                        let editor = true;
                        result = await KimiTranslate(original, destlang, e, apikeyKimi, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, editor, "1", KimiSelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss);
                        
                        if (result == "Error 401") {
                            messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                        } else if (result == "Error 403") {
                            messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                        } else {
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                            }
                        }
                    }
                    else if (transsel == "OpenAI") {
                        let editor = true;
                        
                        result = await getTransOpenAI(original, destlang, e, apikeyOpenAI, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, editor, "1", OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss, transsel, URL, mycontext, apikeyMeta, MetaSelect, apikeyCerebras, CerebrasSelect);
                        if (result == "Error 401") {
                            messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                        } else if (result == "Error 403") {
                            messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                        } else {
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                            }
                        }
                    }
                    else if (transsel == "groq") {
                        let editor = true;
                        result = await groqTranslate(original, destlang, e, apikeygroq, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, editor, "1", groqSelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss, mycontext);
                        if (result == "Error 401") {
                            messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                        } else if (result == "Error 403") {
                            messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                        } else {
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                            }
                        }
                    }
                    else if (transsel == "openRouter") {
                        let editor = true;
                        result = await openRouterTranslate(original, destlang, e, apikeyOpenRouter, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, editor, "1", OpenRouterSelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss);
                        if (result == "Error 401") {
                            messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                        } else if (result == "Error 403") {
                            messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                        } else {
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                            }
                        }
                    }
                    else if (transsel == "Mistral") {
                        let editor = true;
                        result = await MistralTranslate(original, destlang, e, apikeyMistral, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, editor, "1", MistralSelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss);
                        if (result == "Error 401") {
                            messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                        } else if (result == "Error 403") {
                            messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                        } else {
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                            }
                        }
                    }
                    else if (transsel == "NLPCloud") {
                        result = await NLPCloudTranslate(original, destlang, e, apikeyNLP, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, true, "1", MistralSelect, OpenAItemp, spellCheckIgnore, OpenAITone, true, openAiGloss);
                        if (result == "Error 401") {
                            messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                        } else if (result == "Error 403") {
                            messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                        } else {
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                            }
                        }
                    }
                    else if (transsel == "Claude") {
                        let editor = true
                        let originals = [original]
                        const results = await translateLineByLine(apikeyClaude, originals, openAiGloss, destlang, e, rowId, transtype, plural_line, locale, convertToLower, current, editor, ClaudePrompt, OpenAITone, replacePreVerb, spellCheckIgnore, convertToLower, locale, OpenAItemp, ClaudModel);
                        if (results.success) {
                           // console.debug(results.translation);
                        }
                    }
                    else if (transsel === "lingvanex") {
                        let is_editor = true
                        result = await translateWithLingvanex(original, destlang, e, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, spellCheckIgnore, is_editor, apikeyLingvanex);
                    }
                    else if (transsel === "gemini") {
                        let is_editor = true
                        result = await translateWithGemini(original, destlang, e, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, spellCheckIgnore, is_editor, apikeyGemini, GeminiModel, GeminiPrompt);
                    }
                    else if (transsel === "Ollama") {
                        let is_editor = true
                        result = await translateWithOllama(original, destlang, e, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, OpenAItemp, spellCheckIgnore, OpenAITone, is_editor, openAiGloss, apikeyOllama, LocalOllama, ollamaModel, ollamaPrompt);
                        hideTranslationSpinner();
                    }
                    else if (transsel === "LMStudio") {
                        let is_editor = true
                        result = await translateWithLMStudio(original, destlang, e, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, OpenAItemp, spellCheckIgnore, OpenAITone, is_editor, openAiGloss, apikeyOllama, LocalOllama, ollamaModel, ollamaPrompt, LMStudioWait);
                        hideTranslationSpinner();
                    }
                    // ── NEW: KoboldCPP singular ──────────────────────────────────────
                    else if (transsel === "koboldCpp") {
                        let editor = true;
                        koboldUrl = "http://localhost:5001",
                        result = await KoboldAITranslate(original, destlang, e, koboldUrl, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, editor, "1", OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss, mycontext);
               
                        if (errorstate != "OK") {
                            messageBox("error", "KoboldCPP error: " + errorstate);
                        }
                    }
                    // ────────────────────────────────────────────────────────────────

                    showButton = document.getElementById("translate-" + rowId + "-translocal-entry-local-button")
                    if (showButton.style.visibility != "hidden") {
                        showButton.style.visibility = "hidden"
                    }
                    translateButton = document.querySelector(`#translate-${rowId}-translation-entry-my-button`);
                    if (translateButton == null) {
                        translateButton = document.querySelector(`#translate-${rowId}--translation-entry-my-button`);
                    }
                    translateButton.className += " translated";
                    translateButton.innerText = __("Translated");
                }
                else {
                    let translatedText = pretrans;
                    toastbox("info", "Local translation found", "1000", "Saving");
                    if (formal) {
                        translatedText = await replaceVerbInTranslation(original, translatedText, replaceVerb, debug = false, formal)
                    }
                    translatedText = await postProcessTranslation(original, translatedText, replaceVerb, "", "", convertToLower, "", locale);
                    myTextareaElem.innerText = translatedText;
                    myTextareaElem.value = translatedText;
                    current.innerText = "transFill";
                    current.value = "transFill";
                    document.getElementById("translate-" + rowId + "-translocal-entry-local-button").style.visibility = "visible";
                    translateButton = document.querySelector(`#translate-${rowId}-translation-entry-my-button`);
                    if (translateButton == null) {
                        translateButton = document.querySelector(`#translate-${rowId}--translation-entry-my-button`);
                    }
                    translateButton.className += " translated";
                    translateButton.innerText = __("Translated");
                }
            }
            else {
                let translatedText = original;
                if (toBoolean(formal)) {
                 //   console.debug("Formal is active")
                    translatedText = await replaceVerbInTranslation(original, translatedText, replaceVerb, debug = false, formal)
                }
                myTextareaElem.innerText = translatedText;
                myTextareaElem.value = translatedText;
                current.innerText = "transFill";
                current.value = "transFill";
                translateButton = document.querySelector(`#translate-${rowId}-translation-entry-my-button`);
                if (translateButton == null) {
                    translateButton = document.querySelector(`#translate-${rowId}--translation-entry-my-button`);
                }
                translateButton.className += " translated";
                translateButton.innerText = __("Translated");
            }

            let checkplural = document.querySelector(`#editor-${rowId} .source-string__plural span.original-raw`);
            if (checkplural != null) {
                let original = checkplural.innerText;
                var transtype = "plural";
                let pretrans = await findTransline(original, destlang);
                plural_line = "2";
                if (pretrans == "notFound") {
                    if (transsel == "cerebras") {
                        let editor = true;
                        let URL = "https://api.cerebras.ai/v1/chat/completions";
                        // console.debug("mycontext in cerebras:", mycontext)
                        result = await getTransOpenAI(original, destlang, e, apikeyOpenAI, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, editor, "1", OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss, transsel, URL, mycontext, apikeyMeta, MetaSelect, apikeyCerebras, CerebrasSelect);
                        if (result == "Error 401") {
                            messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                        } else if (result == "Error 403") {
                            messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                        } else {
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                            }
                        }
                    }
                    if (transsel == "LibreTrans") {
                        is_editor = true
                        result = await transLibre(original, destlang, e, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, OpenAItemp, spellCheckIgnore, OpenAITone, is_editor, openAiGloss)
                    }
                    else if (transsel == "alibaba") {
                        let editor = true;

                        result = await getTransOpenAI(original, destlang, e, apikeyOpenAI, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, editor, "1", OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss, transsel, URL, mycontext, apikeyMeta, MetaSelect, apikeyCerebras, CerebrasSelect);
                        if (result == "Error 401") {
                            messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                        } else if (result == "Error 403") {
                            messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                        } else {
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                            }
                        }
                    }
                    else if (transsel == "translation_io") {
                        is_entry = true
                        result = await translateWithGolinguist(original, "nl-nl", e, rowId, apikeyTranslatio, replacePreVerb, spellCheckIgnore, transtype, plural_line, formal, locale, convertToLower, DeeplFree, spellCheckIgnore, deeplGlossary, is_entry)
                    }
                    else if (transsel == "google") {
                        is_entry=false
                        result = await googleTranslate(original, destlang, e, apikey, replacePreVerb, rowId, transtype, plural_line, locale, convertToLower, spellCheckIgnore, deeplGlossary, is_entry);
                        if (errorstate == "Error 400") {
                            messageBox("error", __("API key not valid. Please pass a valid API key.<br>Please check your licence in the options!!!"));
                        } else {
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                            }
                        }
                    }
                    else if (transsel == "deepl") {
                        result = await deepLTranslate(original, destlang, e, apikeyDeepl, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, DeeplFree, spellCheckIgnore, deeplGlossary, false,DeepLWait,mycontext);
                        if (result == "Error 403") {
                            messageBox("error", __("Error in translation received status 403, authorisation refused.<br>Please check your licence in the options!!!"));
                        } else if (result == 'Error 404') {
                            messageBox("error", "Error in translation received status 404 The requested resource could not be found.");
                        } else if (result == "Error 400") {
                            messageBox("error", "Error in translation received status 400 with readyState == 3<br>Language: " + destlang + " not supported!");
                        } else if (result == "Error 456") {
                            messageBox("error", "Error 456 Quota exceeded. The character limit has been reached");
                        } else {
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                            }
                        }
                    }
                    else if (transsel == "NLPCloud") {
                        let editor = true;
                        result = await NLPCloudTranslate(original, destlang, e, apikeyNLP, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, editor, "1", MistralSelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss);
                        if (result == "Error 401") {
                            messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                        } else if (result == "Error 403") {
                            messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                        } else {
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                            }
                        }
                    }
                    else if (transsel == "microsoft") {
                        result = await microsoftTranslate(original, destlang, e, apikeyMicrosoft, replacePreVerb, rowId, transtype, plural_line, locale, convertToLower, spellCheckIgnore);
                        if (result == "Error 401") {
                            messageBox("error", "Error in translation received status 401000<br>The request is not authorized because credentials are missing or invalid.");
                        } else if (result == "Error 403") {
                            messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                        } else {
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                            }
                        }
                    }
                    else if (transsel == "deepseek") {
                        let editor = true;
                        result = await translateWithDeepSeek(original, destlang, e, apikeyDeepSeek, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, editor, "1", OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss);
                        if (result == "Error 401") {
                            messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                        } else if (result == "Error 403") {
                            messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                        } else {
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                            }
                        }
                    }
                    else if (transsel == "Mistral") {
                        let editor = true;
                        result = await MistralTranslate(original, destlang, e, apikeyMistral, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, editor, "1", OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss);
                        if (result == "Error 401") {
                            messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                        } else if (result == "Error 403") {
                            messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                        } else {
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                            }
                        }
                    }
                    else if (transsel == "openRouter") {
                        let editor = true;
                        
                        result = await openRouterTranslate(original, destlang, e, apikeyOpenRouter, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, editor, "1", OpenRouterSelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss);
                        if (result == "Error 401") {
                            messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                        } else if (result == "Error 403") {
                            messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                        } else {
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                            }
                        }
                    }
                    else if (transsel == "OpenAI") {
                        let editor = true;
                        result = await getTransOpenAI(original, destlang, e, apikeyOpenAI, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, editor, "1", OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss, transsel, URL, mycontext, apikeyMeta, MetaSelect, apikeyCerebras, CerebrasSelect);
                        if (result == "Error 401") {
                            messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                        } else if (result == "Error 403") {
                            messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                        } else {
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                            }
                        }
                    }
                    else if (transsel == "groq") {
                        let editor = true;
                        result = await groqTranslate(original, destlang, e, apikeygroq, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, editor, "1", groqSelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss,mycontext);
                        if (result == "Error 401") {
                            messageBox("error", __("Error in translation received status 401<br>The request is not authorized because credentials are missing or invalid."));
                        } else if (result == "Error 403") {
                            messageBox("error", "Error in translation received status 403 with readyState == 3<br>Language: " + destlang + " not supported!");
                        } else {
                            if (errorstate != "OK") {
                                messageBox("error", "There has been some uncatched error: " + errorstate);
                            }
                        }
                    }
                    else if (transsel === "lingvanex") {
                        let is_editor = true
                        result = await translateWithLingvanex(original, destlang, e, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, spellCheckIgnore, is_editor, apikeyLingvanex);
                    }
                    else if (transsel == "Claude") {
                        let editor = true
                        let originals = [original]
                        const results = await translateLineByLine(apikeyClaude, originals, openAiGloss, destlang, e, rowId, transtype, plural_line, locale, convertToLower, current, editor, ClaudePrompt, OpenAITone, replacePreVerb, spellCheckIgnore, convertToLower, locale, OpenAItemp, ClaudModel);
                    }
                    else if (transsel === "gemini") {
                        let is_editor = true
                        result = await translateWithGemini(original, destlang, e, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, spellCheckIgnore, is_editor, apikeyGemini, GeminiModel, GeminiPrompt);
                    }
                    else if (transsel === "Ollama") {
                        let is_editor = true
                        result = await translateWithOllama(original, destlang, e, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, OpenAItemp, spellCheckIgnore, OpenAITone, is_editor, openAiGloss, apikeyOllama, LocalOllama, ollamaModel, ollamaPrompt);
                        hideTranslationSpinner();
                    }
                    else if (transsel === "LMStudio") {
                        let is_editor = true
                        result = await translateWithLMStudio(original, destlang, e, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, OpenAItemp, spellCheckIgnore, OpenAITone, is_editor, openAiGloss, apikeyOllama, LocalOllama, ollamaModel, ollamaPrompt, LMStudioWait);
                        hideTranslationSpinner();
                    }
                    // ── NEW: KoboldCPP plural ────────────────────────────────────────
                    else if (transsel === "koboldCpp") {
                        let editor = true;
                        koboldUrl = "http://localhost:5001",
                            result = await KoboldAITranslate(original, destlang, e, koboldUrl, OpenAIPrompt, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, editor, "1", OpenAISelect, OpenAItemp, spellCheckIgnore, OpenAITone, "editor", openAiGloss,mycontext);
                        if (errorstate != "OK") {
                            messageBox("error", "KoboldCPP error: " + errorstate);
                        }
                    }
                    // ────────────────────────────────────────────────────────────────
                }
                else {
                    let translatedText = pretrans;
                    if (current != "null") {
                        let row = rowId.split("-")[0];
                        let f = document.querySelector(`#editor-${rowId} div.editor-panel__left div.panel-content`);
                        textareaElem1 = f.querySelector("textarea#translation_" + row + "_1");
                        textareaElem1.innerText = translatedText;
                        textareaElem1.value = translatedText;
                        textareaElem2 = f.querySelector("textarea#translation_" + row + "_2");
                        if (textareaElem2 != 'undefined' && textareaElem2 != null) {
                            textareaElem2.innerText = translatedText;
                            textareaElem2.value = translatedText;
                        }
                        await validateEntry(destlang, textareaElem1, "", "", rowId, locale, e, false, DefGlossary);
                    } else {
                        let f = document.querySelector(`#editor-${rowId} div.editor-panel__left div.panel-content`);
                        textareaElem1 = f.querySelector("textarea#translation_" + rowId + "_1");
                        textareaElem1.innerText = translatedText;
                        textareaElem1.value = translatedText;
                        textareaElem2 = f.querySelector("textarea#translation_" + row + "_2");
                        if (textareaElem2 != 'undefined' && textareaElem2 != null) {
                            textareaElem2.innerText = translatedText;
                            textareaElem2.value = translatedText;
                        }
                        await validateEntry(destlang, textareaElem1, "", "", rowId, locale, e, false, DefGlossary);
                        document.getElementById("translate-" + rowId + "-translocal-entry-local-button").style.visibility = "visible";
                    }
                }
            }

            let myleftPanel = await document.querySelector(`#editor-${rowId} .editor-panel__left`)
            result = await validateEntry(destlang, myTextareaElem, "", false, rowId, locale, e, false, DefGlossary);
            translateButton = document.querySelector(`#translate-${rowId}--translation-entry-my-button`);
        }
        else {
            messageBox("error", __("Your pretranslate replace verbs are not populated add at least on line!!"));
            let translateButton = document.querySelector(`#translate-${rowId}-translation-entry-my-button`);
            translateButton.className += " translated_error";
        }
    }
    else {
        messageBox("error", __("Your postreplace verbs are not populated add at least on line!"));
        let translateButton = document.querySelector(`#translate-${rowId}-translation-entry-my-button`);
        translateButton.className += " translated_error";
    }
}

async function saveLocal() {
    // 04-08-2022 PSS Bulksave does not save all records and "dismiss message" is not dismissed #228
    var counter = 0;
    var timeout = 0;
    var timout = 1000;
    vartime = 100;
    var MycopyClip;
    var is_pte = document.querySelector("#bulk-actions-toolbar-top") !== null;
    if (toBoolean(autoCopyClipBoard)) {
        MycopyClip = true;
    }
    autoCopyClipBoard = false;
    //console.debug("saveLocal started",is_pte)
    for (let preview of document.querySelectorAll("tr.preview.status-waiting")) {

        if (is_pte) {
            checkset = preview.querySelector(".checkbox input");
        }
        else {
            checkset = preview.querySelector(".myCheckBox input");
        }
        let rowfound = preview.id;
        row = rowfound.split("-")[1];
        let newrow = rowfound.split("-")[2];
        if (typeof newrow != "undefined") {
            newrowId = row.concat("-", newrow);
            row = newrowId;
        }
        // If a translation alreay has been saved, there is no checkbox available
        if (checkset != null) {
            if (checkset.checked) {
                counter++;
                //toastbox("info", "Saving suggestion: " + (i + 1), "600", "Saving", myWindow);
                let editor = preview.nextElementSibling;
                //console.debug("editor:",editor)
                // 06-07-2023 PSS changed to not open the editor anymore
                //preview.querySelector("td.actions .edit").click();
                if (editor != null) {
                    let rowfound = editor.id;
                    let editorRow = rowfound.split("-")[1];
                    // 27-09-2022 PSS added a fix for issue #246 do not show saved previews
                    // 11-02-2023 PSS added fix for issue #280 bulksave if waiting suggestions does not work
                    if (rowfound.split("-")[2] != null) {
                        editorRow = rowfound.split("-")[1] + "-" + rowfound.split("-")[2];
                    }
                    // if the record is a waiting we need to select the approve button issue #268
                    let current = document.querySelector(`#editor-${editorRow} span.panel-header__bubble`);
                    if (current.innerText == 'waiting' || current.innerText == 'transFill') {
                        //console.debug("we have a waiting")
                        // 06-07-2023 PSS changed to not open the editor anymore

                        let bulk_save = preview.querySelector(".tf-save-button");
                        bulk_save.click();
                        // else we need to select the save button
                        // editor.querySelector(".translation-actions__save").click();
                        // PSS confirm the message for dismissal
                        waitForMyElement('.gp-js-message', 1000,"5271")
                            .then(element => {
                                // console.log('Element found:', element);
                                // element.click();
                                // Do something with the element
                                let nothidden = document.querySelector(`#editor-${editorRow}`);
                                if (nothidden != null) {
                                    // console.debug("found not hidden")
                                    nothidden.classList.add("wptf-saved");
                                    nothidden.classList.remove("untranslated")
                                    //nothidden.classList.add("translated")
                                    nothidden.classList.remove("no-translations")
                                    nothidden.classList.add("has-translations")
                                    nothidden.classList.add("status-waiting")
                                    preview.classList.remove("wptf-translated")
                                    current.innerText = "Waiting"
                                }
                            })
                            .catch(error => {
                                console.error('Error:', error.message);
                            });
                    }
                }
            } else {
                if (preview != null) {
                    if (is_pte) {
                        rowchecked = preview.querySelector(".checkbox input");
                    }
                    else {
                        rowchecked = preview.querySelector(".myCheckBox input");
                    }
                    if (rowchecked != null) {
                        if (rowchecked.checked) {
                            rowchecked.checked = false;
                        }
                    }
                }
            }
        }
        else {
            console.debug("No checkbox available");
        }
        await delay(vartime * counter)
    }
    return counter;
}

// Function to walk through the HTML table
function walkThroughTable(selector, interval) {
    var timeout = 1000;
    var MycopyClip
   // console.debug("we walk through table")
    return new Promise((resolve, reject) => {
        const checkInterval = setInterval(() => {
            const element = document.querySelector(selector);
            if (element) {
                // console.log('Element found:', element);
                clearInterval(checkInterval);
                resolve(element);
            }
            // Walk through the HTML table here
            const tableRows = document.querySelectorAll('tr.preview.status-waiting');
            tableRows.forEach(preview => {
                // Do something with each row of the table
                let walkThroughId = setTimeout(() => {
                    let editor = preview.nextElementSibling;
                    if (editor != null) {
                        //  console.log("editor:", editor);
                        if (editor != null) {
                            let rowfound = editor.id;
                            let editorRow = rowfound.split("-")[1];
                            // 27-09-2022 PSS added a fix for issue #246 do not show saved previews
                            // 11-02-2023 PSS added fix for issue #280 bulksave if waiting suggestions does not work
                            if (rowfound.split("-")[2] != null) {
                                editorRow = rowfound.split("-")[1] + "-" + rowfound.split("-")[2];
                            }
                            let current = document.querySelector(`#editor-${editorRow} span.panel-header__bubble`);
                            if (current.innerText == 'waiting' || current.innerText == 'transFill') {
                                //console.debug("we have a waiting")
                                // 06-07-2023 PSS changed to not open the editor anymore
                                if (toBoolean(autoCopyClipBoard)) {
                                    MycopyClip = true;
                                }
                                autoCopyClipBoard = false;
                                let bulk_save = preview.querySelector(".tf-save-button");
                                bulk_save.click();
                                waitForMyElement('.gp-js-message', 300,"5359")
                            }
                        }
                    }
                }, timeout);
                timeout += 1000;
            });
            clearTimeout(walkThroughId)
        }, interval);
        
        resolve("Ready")
    });
}

function saveLocal_1() {
    // Usage example: Walk through the HTML table while waiting for an element with id "specificElement" every 500 milliseconds
    walkThroughTable('.gp-js-message', 100)
        .then(element => {
            console.debug("Done!!")
            // Do something with the found element
        })
        .catch(error => {
            console.error('Error:', error);
        });
}


// Function to perform an action on each record in the HTML table
function processTableRecords(selectorOrElements, action, interval = 0) {
    return new Promise((resolve, reject) => {
        const tableRows = Array.isArray(selectorOrElements)
            ? selectorOrElements
            : Array.from(document.querySelectorAll(selectorOrElements));

        let currentIndex = 0;
        let nextTimoutId;

        function processNextRecord() {
            if (currentIndex < tableRows.length) {
                const currentRow = tableRows[currentIndex];
                action(currentRow)
                    .then(() => {
                        nextTimoutId = setTimeout(processNextRecord, interval);
                        currentIndex++;
                    })
                    .catch(error => {
                        reject(error);
                    });
                clearTimeout(nextTimoutId);
            } else {
                resolve();
            }
        }

        processNextRecord();
    });
}

function hasTwoNumbers(row) {
    const parts = row.replace("editor-", "").split("-");
    return parts.length === 2 && parts.every(part => /^\d+$/.test(part));
}

function waitForFullRowId(firstPart, timeout = 4000) {
    return new Promise((resolve, reject) => {
        let resolved = false;

        const check = () => {
            const match = Array.from(document.querySelectorAll('tr[id^="preview-"]'))
                .find(el => el.id.startsWith(`preview-${firstPart}-`));

            if (match) {
                resolved = true;
                observer.disconnect();
                clearTimeout(timer);
                const fullRowId = match.id.replace("preview-", "");
                resolve(fullRowId);
            }
        };

        const observer = new MutationObserver(check);

        observer.observe(document.body, { childList: true, subtree: true });

        // Check immediately in case it's already there
        check();

        // Timeout fallback to avoid hanging forever
        const timer = setTimeout(() => {
            observer.disconnect();
            if (!resolved) {
                reject(new Error("Full row ID not found within timeout."));
            }
        }, timeout);
    });
}

function hideIncompletePreviewRows() {
    const rows = document.querySelectorAll('tr.status-waiting[id^="preview-"]');

    rows.forEach(row => {
        const id = row.id;
        const match = id.match(/^preview-(\d+)(?:-(\d+))?$/);
        // Hide the row if it doesn't have the second number
        if (match && !match[2]) {
            row.style.display = "none";
            //row.style.removeProperty("display");
           // console.debug("Hiding row with incomplete ID:", id);
        }
    });
}

function hideUntranslatedPreviewRows() {
    const timer = setTimeout(() => {
        const rows = document.querySelectorAll('tr.untranslated[id^="preview-"]');
        rows.forEach(row => {
            const id = row.id;
            const match = id.match(/^preview-(\d+)(?:-(\d+))?$/);
            // Hide the row if it doesn't have the second number
            if (match && !match[2]) {
               row.style.removeProperty("display");
                row.style.display = "none";
                row.style.display = "hidden";
            }
        });
    },100)
}

/* ---------- Improved bulkSave + saveLocal_2 (drop-in replacement) ---------- */

async function bulkSave(noDiff, bulk_timer) {
    // Keep original behavior: if no checkboxes selected, ask to select all.
    const is_pte = document.querySelector("#bulk-actions-toolbar-top") !== null;
    const checkboxSelector = is_pte ? '.checkbox input' : '.myCheckBox input';
    const checkedCount = Array.from(document.querySelectorAll(checkboxSelector)).filter(e => e.checked).length;

    const currWindow = window.self;

    if (checkedCount === 0) {
        // prompt to select all
        return cuteAlert({
            type: "question",
            title: "Bulk save",
            message: __("There are no records selected, <br>are you sure you want to select all records?"),
            confirmText: __("Confirm"),
            cancelText: __("Cancel"),
            myWindow: currWindow
        }).then(async (e) => {
            if (e === "confirm") {
                setmyCheckBox(e);
                await setToonDiff({ toonDiff: noDiff });
                await saveLocal_2(bulk_timer);
            } else {
                messageBox("info", "Bulk save cancelled");
            }
        });
    } else {
        // proceed with the rows already selected
        await setToonDiff({ toonDiff: noDiff });
        await saveLocal_2(bulk_timer);
    }
}

/* saveLocal_2: main loop and utilities */
async function saveLocal_2(bulk_timer = 0) {
    const debug = false;
    const perfNow = () => performance.now();
    StartObserver = false;
    enableInterceptSuggestions();

    // Progress bar insertion (keeps your original UI)
    //const template = `
    //<div class="indeterminate-progress-bar">
       // <div class="indeterminate-progress-bar__progress"></div>
    //</div>`;
    const myheader = document.querySelector('#wpadminbar');
    let progressbar = document.querySelector(".indeterminate-progress-bar");
    if (progressbar == null && myheader) {
        progressbar = createProgressBar();
        myheader.after(progressbar);
        progressbar.style.display = 'block';
    } else if (progressbar) {
        progressbar.style.display = 'block';
    }

    // Helper: wait for a selector (MutationObserver) with timeout.
    // If your global waitForMyElement exists, prefer that (keeps compatibility).
    async function waitForSelector(selector, timeoutMs = 5000) {
        if (typeof waitForMyElement === "function") {
            // keep using existing helper if available (preserves original logging/ids)
            try {
                const res = await waitForMyElement(selector, timeoutMs);
                return res;
            } catch (e) {
                return "Time-out reached";
            }
        }

        return new Promise((resolve) => {
            const el = document.querySelector(selector);
            if (el) return resolve(el);

            const observer = new MutationObserver(() => {
                const found = document.querySelector(selector);
                if (found) {
                    observer.disconnect();
                    resolve(found);
                }
            });
            observer.observe(document.documentElement || document.body, {
                childList: true,
                subtree: true,
            });

            setTimeout(() => {
                observer.disconnect();
                resolve("Time-out reached");
            }, timeoutMs);
        });
    }

    // Collect checked preview rows (keeps the original selector semantics)
    const checkedRows = Array.from(document.querySelectorAll('.wptf-translated input[type="checkbox"]:checked'))
        .map(cb => cb.closest('.wptf-translated'))
        .filter(row => row !== null);

    let counter = 0;    // saved count
    let line_read = 0;  // read count
    let My1copyClip = false;

    // Process each preview row serially
    for (const preview of checkedRows) {
        try {
            const success = await processRow(preview); // returns true if saved
            if (success) counter++;
        } catch (err) {
            // Always continue to next row
            if (debug) console.debug("processRow threw:", err);
        }

        // Wait bulk_timer ms before next row (if requested)
        if (bulk_timer > 0) {
            if (debug) console.debug(`Waiting ${bulk_timer} ms before next row...`);
            await new Promise(res => setTimeout(res, bulk_timer));
        }
    }

    // Final cleanup & summary
    // The command below makes the screen empty
    hideIncompletePreviewRows();
    hideUntranslatedPreviewRows();
    disableInterceptSuggestions();

    progressbar = document.querySelector(".indeterminate-progress-bar");
    if (progressbar) {
        progressbar.style.display = "none";
        StartObserver = true;
        const read = __("We have read:");
        const saved = __(" records and saved:");
        await messageBox("info", `${read} ${line_read} ${saved} ${counter}`);
        if (My1copyClip) autoCopyClipBoard = true;
    } else {
        if (debug) console.debug("no progressbar!");
    }

    /* ---------------- processRow: handles one preview row ---------------- */
    async function processRow(preview) {
        // local debug
        const debugRow = false;

        if (!preview) return false;
        const checkset = preview.querySelector('input[type="checkbox"]');
        if (!checkset || !checkset.checked) return false; // nothing to do

        line_read++;

        const previewId = preview.id || "";
        let myNewRow = "";
        if (!previewId) return false;
        const parts = previewId.split("-");
        if (parts.length >= 3) {
            myNewRow = `${parts[1]}-${parts[2]}`;
        } else {
            myNewRow = parts[1] || parts[0];
        }

        // Skip "old" rows
        if (myNewRow.includes("old")) {
            // hide? original code tried to set display hidden; keep minimal
            preview.style.display = "none";
            return false;
        }

        // Find editor
        const Edopen = document.querySelector(`#editor-${myNewRow}`);
        if (!Edopen || Edopen === "Time-out reached") {
            if (debugRow) console.debug("Editor not found for", myNewRow);
            return false;
        }

        const currentBubble = Edopen.querySelector('span.panel-header__bubble');
        const originalText = Edopen.querySelector("span.original-raw")?.innerText || "";

        // Only act when in waiting or transFill states (preserve original behavior)
        if (!currentBubble || !/(waiting|transFill)/i.test(currentBubble.innerText)) {
            // Not in a saveable state
            toastbox("info", "Problem with:" + originalText, "700", "Check record:");
            return false;
        }

        // Get references to suggest/save/approve UI
        const glotpress_suggest = Edopen.querySelector(".translation-actions__save");
        const glotpress_approve = Edopen.getElementsByClassName("button  is-primary approve");

        if (!glotpress_suggest) {
            if (debugRow) console.debug("No suggest button in editor", myNewRow);
            return false;
        }

        // Ensure suggest is enabled for clicking
        glotpress_suggest.classList.remove("disabled");

        // Manage clipboard flag (preserve original behaviour)
        if (toBoolean(autoCopyClipBoard)) My1copyClip = true;
        autoCopyClipBoard = false;

        const t_start = perfNow();

        try {
            // Step 1: Click edit (same as original)
            const editButton = preview.querySelector("td.actions a.action.edit");
            if (!editButton) {
                throw new Error("Edit button not found");
            }
            editButton.click();

            // Step 2: Wait for the editor area to appear (preserve original but improved)
            // Wait for suggestions-wrapper (editor container) first (short timeout),
            // then wait until the save button is present and not disabled (A2 readiness).
            const editorWrapper = await waitForSelector(`#editor-${myNewRow} .suggestions-wrapper`, 8000);
            if (editorWrapper === "Time-out reached") {
                throw new Error("Editor did not open");
            }

            // A2 readiness: wait for .translation-actions__save:not(.disabled) but only up to a reasonable timeout.
            const saveReady = await waitForSelector(`#editor-${myNewRow} .translation-actions__save:not(.disabled)`, 8000);
            if (saveReady === "Time-out reached") {
                // Fallback: the save button may exist but still disabled. Try to get the button itself (short wait).
                const fallbackSaveBtn = await waitForSelector(`#editor-${myNewRow} .translation-actions__save`, 2000);
                if (fallbackSaveBtn === "Time-out reached") {
                    throw new Error("Save button not available/ready");
                }
            }

            // Step 3: Click suggest/save
            // glotpress_suggest might be a stale reference if DOM re-rendered; requery just before clicking
            const suggestButton = document.querySelector(`#editor-${myNewRow} .translation-actions__save`);
            if (!suggestButton) throw new Error("Suggest button disappeared");
            suggestButton.click();

            // Step 4: Wait for first dismiss message (start save message)
            const t_dismiss1_start = perfNow();
            const recordDismiss = await waitForSelector(`.gp-js-message-dismiss`, 15000); // original timeout
            const t_dismiss1_end = perfNow();
            if (debugRow) console.debug(`Dismiss1 time: ${(t_dismiss1_end - t_dismiss1_start).toFixed(1)}ms`);

            const sleep = ms => new Promise(r => setTimeout(r, ms));

            if (recordDismiss !== "Time-out reached" && typeof recordDismiss.click === "function") {
                await sleep(500);          // give LT time to finish init before teardown
                recordDismiss.click();
            }
            // Step 5: Try to detect an immediate second dismiss (existing record error)
            const t_dismiss2_start = perfNow();
            const recordError = await waitForSelector(`.gp-js-message-dismiss`, 500); // short attempt
            const t_dismiss2_end = perfNow();
            if (debugRow) console.debug(`Dismiss2 time: ${(t_dismiss2_end - t_dismiss2_start).toFixed(1)}ms`);

            if (recordError !== "Time-out reached" && typeof recordError.click === "function") {
                // existing record: click dismiss + approve, then abort save flow for this row
                recordError.click();
                if (glotpress_approve && glotpress_approve[0]) {
                    try { glotpress_approve[0].click(); } catch (e) { /* ignore click errors */ }
                }
                if (debugRow) console.debug("Existing record detected; aborted current row.");
                // Throwing to get into catch below is consistent with original behaviour
                throw new Error("We have an existing record");
            }

            // Step 6: Wait for success confirmation
            const t_saved_start = perfNow();
            const recordSaved = await waitForSelector(`.gp-js-success`, 15000);
            const t_saved_end = perfNow();
            if (debugRow) console.debug(`Saved detection time: ${(t_saved_end - t_saved_start).toFixed(1)}ms`);

            if (recordSaved === "Time-out reached") {
                throw new Error("Record not saved");
            }

            // If we reached here, saving succeeded
            if (debug) {
                console.debug(`[${new Date().toISOString()}] Saved row ${myNewRow} in ${(perfNow() - t_start).toFixed(1)} ms`);
            }
            return true;

        } catch (err) {
            // On any error we gracefully skip this row and continue
            if (debug || debugRow) {
                console.debug("Saving failed for row", myNewRow, ":", err.message || err);
            }
            return false;
        } finally {
            // Always restore clipboard auto-flag or cleanup if needed
            // Note: original code set autoCopyClipBoard = false before; we already did that earlier
        }
    } // end processRow
}
/* -------------------------------------------------------------------------- */

function second(milliseconds) {
    return new Promise((resolve) => {
        (async () => {
            const date = Date.now();
            let currentDate = null;
            do {
                currentDate = Date.now();
            } while (currentDate - date < milliseconds);
        })();
        resolve("done waiting");
    });
}

// Function to wait for an element to be shown on the page
function waitForMyElement(selector, timeout, line) {
    var waitTimeoutID
    //console.debug("selector:",selector,line)
    return new Promise((resolve, reject) => {
        const startTime = Date.now();
        // Function to check if the element is visible
        function checkElement() {
            const element = document.querySelector(selector);
            if (element) {
               // console.debug("Found in:",element)
                // Element found, resolve the promise
                resolve(element);
            } else if (Date.now() - startTime >= timeout) {
                // Timeout reached, reject the promise
                clearTimeout(waitTimeoutID)
                resolve("Time-out reached")
                //reject(new Error(`Timeout (${timeout} ms) exceeded while waiting for element with selector "${selector}"`));
            } else {
                // Element not found, check again after a short delay
               waitTimeoutID = setTimeout(checkElement, 300); // Check again after 150 milliseconds
            }
        }

        // Initial check
        checkElement();
    });

}

function _waitForElement(selector, delay = 5, tries = 50) {
    const element = document.querySelector(selector);

    if (!window[`__${selector}`]) {
        window[`__${selector}`] = 0;
    }

    function _search() {
        return new Promise((resolve) => {
            window[`__${selector}`]++;
            // console.log("Search result:",window[`__${selector}`]);
            setTimeout(resolve, delay);
        });
    }

    if (element === null) {
        if (window[`__${selector}`] >= tries) {
            window[`__${selector}`] = 0;
            return Promise.reject(null);
        }

        return _search().then(() => _waitForElement(selector));
    } else {
        return Promise.resolve(element);
    }
}


function elementReady(selector) {
    var el;
    var timeout = 100;
    var findsel;
    var eleReadyID;
    return new Promise((resolve, reject) => {
        //console.debug("within elementReady",selector)
        // PSS issue #203 improvement
        setTimeout(() => {
            eleReadyID = document.querySelector(selector);
            //console.debug("el:",el)
        }, timeout);
        clearTimeout(eleReadyID)
        //console.debug("eltype:", typeof el);
        if (typeof el != null && typeof el != 'undefined') {
            resolve(el);

        }
        else {
            new MutationObserver((mutationRecords, observer) => {
                // Query for elements matching the specified selector
                // console.debug("new elementReady", selector);
                findsel = document.querySelectorAll(selector);
                //console.debug("findsel:", findsel.length,findsel);
                if (findsel.length != "0") {
                    Array.from(document.querySelectorAll(selector)).forEach((element) => {
                        resolve(selector);
                        //console.debug("resolved:",selector)
                        //Once we have resolved we don't need the observer anymore.
                        observer.disconnect();
                    });
                }
                else {
                    resolve("No suggestions");
                }
            })
                .observe(document.documentElement, {
                    childList: true,
                    subtree: true
                });
        }
    });
}

async function waitForElm(selector, newWind) {
    var mydoc;
    //console.debug("Selector:", selector,typeof newWind);
    if (typeof newWind == 'undefined') {
        //console.debug("No window supplied")
        newWind = window;
    }

    return new Promise(resolve => {
        if (newWind.document.querySelector(selector)) {
            //console.debug("Selector found");
            return resolve(newWind.document.querySelector(selector));
        }
        const observer = new MutationObserver(mutations => {
            if (newWind.document.querySelector(selector)) {
                //console.debug("In observer found");
                resolve(newWind.document.querySelector(selector));
                observer.disconnect();
            }
            else {
                //console.debug("Selector not found");
                resolve("No suggestions")
            }
        });

        observer.observe(newWind.document.body, {
            childList: true,
            subtree: true
        });
    });
}

/**
 ** function copied from stackoverflow created by eclanrs
 /**
 * Highlight keywords inside a DOM element
 * @param {string} elem Element to search for keywords in
 * @param {string[]} keywords Keywords to highlight
 * @param {boolean} caseSensitive Differenciate between capital and lowercase letters
 * @param {string} cls Class to apply to the highlighted keyword
 */
function highlight(elem, keywords, caseSensitive = false, cls = 'highlight') {
    // Sanitize: keep only non-empty strings, remove duplicates
    const clean = [...new Set(keywords.filter(k => typeof k === 'string' && k.trim() !== ''))];
    if (clean.length === 0) return;

    const flags = caseSensitive ? 'g' : 'gi';

    // Sort longer matches first to avoid highlighting keywords within keywords
    clean.sort((a, b) => b.length - a.length);

    // Escape special characters so keywords like "?" or "." are treated literally
    const keywordRegex = new RegExp(clean.map(escapeRegExp).join('|'), flags);

    Array.from(elem.childNodes).forEach(child => {
        if (child.nodeType !== 3) { // not a text node
            // Skip spans we created in an earlier pass, so repeated calls don't pile up
            if (child.classList && child.classList.contains(cls)) return;
            highlight(child, clean, caseSensitive, cls);
        } else if (keywordRegex.test(child.textContent)) {
            keywordRegex.lastIndex = 0; // reset after test() — 'g' regexes are stateful
            const text = child.textContent;
            const frag = document.createDocumentFragment();
            let lastIdx = 0;
            let match;
            while ((match = keywordRegex.exec(text)) !== null) {
                // Guard against zero-length matches — prevents infinite loop
                if (match[0].length === 0) { keywordRegex.lastIndex++; continue; }
                frag.appendChild(document.createTextNode(text.slice(lastIdx, match.index)));
                const span = document.createElement('span');
                span.textContent = match[0];
                span.classList.add(cls);
                frag.appendChild(span);
                lastIdx = match.index + match[0].length;
            }
            frag.appendChild(document.createTextNode(text.slice(lastIdx)));
            if (child.parentNode) {
                child.parentNode.replaceChild(frag, child);
            }
        }
    });
}

//# This function processes the result of the fetch
async function processTransl (original, translatedText, language, record, rowId, transtype, plural_line, locale, convertToLower, current) {
    var result;
    var myRowId = rowId;
    var previousCurrent = current
    let debug = false;
    var show_debug = false
    var preview;
    var select;
    var td_preview;
    var textareaElem;
    var textareaElem1;
    var textareaElem2;
    var textareaElem3;
    var textareaElem4;
    let formal = checkFormal(false);
    const start = Date.now()
    var mytranslatedText;
    var is_pte = document.querySelector("#bulk-actions-toolbar-top") !== null;
    //console.debug("formal:", formal)
    if (toBoolean(DebugMode)) {
        console.debug("processTransl translatedText:", translatedText)
        console.debug("processTransl ends with blank:",translatedText.endsWith(" "))
        console.debug("processTransl record:", record)
        console.debug("processTransl rowId:", myRowId)
        console.debug("processTransl transtype:", transtype)
        console.debug("processTransl plural_line:", plural_line)
        if (transtype == 'single') {
            console.debug("processTransl a single line", transtype)
        }
        else {
            console.debug("processTransl plural_line:", plural_line)
        }

    }
    if (toBoolean(formal)) {
        mytranslatedText = await replaceVerbInTranslation(original, translatedText, replaceVerb, debug = false, formal)
    }
    else {
        mytranslatedText = translatedText
    }
    //console.debug("processTransl mytranslatedText:", mytranslatedText)
  
    if (transtype == "single") {
        let isPlural = false
        //console.debug("processTransl:",record)
        textareaElem = await record.querySelector("textarea.foreign-text");
        textareaElem1 = textareaElem
        // PSS 29-03-2021 Added populating the value of the property to retranslate            
        textareaElem.value = mytranslatedText;
        textareaElem.textContent = mytranslatedText;
        //PSS 25-03-2021 Fixed problem with description box issue #13
        requestAnimationFrame(() => {
            textareaElem.style.height = "auto"
            textareaElem.style.height = textareaElem.scrollHeight + "px";
        });
        
        // We need to activate the cursor again obviously
        let inputId = `translation_${myRowId}_0`
        const inputElement = document.getElementById(inputId);
        if (inputElement) {
            inputElement.focus();    // Focus the input to show the cursor
        }
       
        preview = await getPreview(rowId)
        //console.debug("preview:", preview)
         if (typeof preview != "undefined" && preview != null) {
            td_preview = preview.querySelector("td.translation");
        }
        else {
            console.debug("problem with preview:", preview, myRowId)
        }
        // if we are in a single editor without preview, then no need to set the preview text
        if (td_preview != null) {
            //console.debug("we set the preview text:", mytranslatedText)
            td_preview.innerText = mytranslatedText;
            td_preview.innerValue = mytranslatedText;
        }
        myRowId = record.getAttribute("row");
        if (myRowId == null) {
            myRowId = rowId
        }
        // PSS this needs improvement
        let process_current = document.querySelector(`#editor-${myRowId} span.panel-header__bubble`);
        if (typeof process_current != 'undefined' && process_current != null) {
            process_current.innerText = "transFill"
            process_current.value = "transFill"

        }
        
        let prevcurrentClass = preview;
        prevcurrentClass.classList.replace("no-translations", "has-translations");
        if (translatedText != "No suggestions") {
            prevcurrentClass.classList.replace("untranslated", "status-waiting");
            prevcurrentClass.classList.replace("status-fuzzy", "status-waiting");
            prevcurrentClass.classList.add("wptf-translated");
        }
        else {
            prevcurrentClass.classList.replace("untranslated", "status-nosuggestions");
        }

        let leftPanel = await document.querySelector(`#editor-${rowId} .editor-panel__left`)
        result = await validateEntry(language, textareaElem, "", false, myRowId, locale, record, false, DefGlossary);
        
        remove_all_gloss(leftPanel, preview, isPlural, rowId)
        mark_glossary(leftPanel, result.toolTip, mytranslatedText, rowId, false)
        await mark_preview(preview, result.toolTip, mytranslatedText, rowId, false, 0)
        if (mytranslatedText == "No suggestions") {
            if (is_pte) {
                document.querySelector("#preview-" + rowId + " th input").checked = false;
            }
            else {
                document.querySelector("#preview-" + rowId + " td input").checked = false;
            }
        }   
    }
    else {
        // PSS 09-04-2021 added populating plural text
        // PSS 09-07-2021 additional fix for issue #102 plural not updated
       // console.debug("current innertext", current.innerText)
        //console.debug("We have a plural 7519")
        let isPlural = true
        //console.debug("current innertext", current.innerText) 
        if (current != "null" && current.innerText == "current" && current.innerText == "waiting" && current.innerText == "transFill" && current.innerText == "untranslated") {
            plural_row = myRowId.split("-")[0];
            //console.debug('rowId plural:', row)
            textareaElem1 = record.querySelector("textarea#translation_" + plural_row + "_0");
            //console.debug("processTransl texareaElem1:",textareaElem1)
        }
        else {
           //console.debug("we have a problem possibly untranslated")
           //console.debug("we have plural line:",plural_line)
            //check_span_missing(rowId, plural_line);
            let newrow = myRowId.split("-")[1];
            if (typeof newrow == "undefined") {
                //if (transtype != "single") {
                //    previewElem = document.querySelector("#preview-" + myRowId + " li:nth-of-type(1) .translation-text");
                   // console.debug('not single:',rowId,plural_line)
                 //   if (previewElem == null) {
                  //      check_span_missing(myRowId, plural_line);
                  //  }
               // }
                if (plural_line == 1) {
                    // We need to make sure the spans are present in the preview, otherwise we will not be able to update the preview text
                   await check_span_missing(myRowId, plural_line);
                   //console.debug("we update first line in plural:",translatedText)
                    //populate plural line if not already translated, so we can take original rowId
                    textareaElem1 = document.querySelector("textarea#translation_" + myRowId + "_0");
                    textareaElem1.innerText = mytranslatedText;
                    textareaElem1.value = mytranslatedText;
                    //PSS 25-03-2021 Fixed problem with description box issue #13
                    requestAnimationFrame(() => {
                        textareaElem1.style.height = "auto"
                    });

                    // textareaElem1.style.height = textareaElem1.scrollHeight + 'px';
                    // Select the first li
                    previewElem = document.querySelector("#preview-" + myRowId + " li:nth-of-type(1) .translation-text");

                    //console.debug("previewElem:",previewElem)
                    if (previewElem != null) {
                       previewElem.innerText = mytranslatedText;
                       //previewElem.innerHTML = mytranslatedText;
                       previewElem.value = mytranslatedText;
                    }
                   // result = await validateEntry(language, textareaElem1, "", "", myRowId, locale, record, true, DefGlossary);
                    if (textareaElem2 != null) {
                       // console.debug("plural line 1 we are updating the editor:", textareaElem2, plural_line)
                        await mark_preview(preview, result.toolTip, textareaElem2.textContent, myRowId, true, plural_line)
                    }
                    else if (textareaElem3 != null) {
                       await mark_preview(preview, result.toolTip, textareaElem3.textContent, myRowId, true, plural_line)
                    }
                    else if (textareaElem4 != null) {
                        await mark_preview(preview, result.toolTip, textareaElem4.textContent, myRowId, true, plural_line)
                    }
                }
                if (plural_line == 2) {
                    // Select the second li
                    //console.debug("we update second line in plural:", mytranslatedText)
                    await check_span_missing(myRowId, plural_line);
                    const root = document.querySelector("#preview-" + myRowId);
                    
                    // in de plural_line == 2 tak:
                    const translationSpans = document.querySelectorAll(
                        "#preview-" + myRowId + " td.translation .translation-text"
                    );
                    //console.debug("preview:",translationSpans)
                    //console.debug("translationSpans:", translationSpans.length, translationSpans,plural_line)
                    // 20-11-2026 We need to add 1 to the found preview otherwise the single line will be updated instead of the plural line, but if the label "locale" is present, then we need to subtract 1 from the found preview
                    let previewElem2 = translationSpans[plural_line] +1|| null;   // plural_line 2 -> index 1 = Plural-span, but if the label "locale" is present, then index 2 = Plural-span" 
                    if (previewElem2 == null) {
                       let previewElem2 = translationSpans[plural_line] -1|| null;   // plural_line 2 -> index 1 = Plural-span, but if the label "locale" is present, then index 2 = Plural-span" 

                    }
                    //console.debug("plural_line:", plural_line, "previewElem2:", previewElem2) 
                    if (previewElem2 != null && plural_line != 1) {
                        previewElem2.innerText = mytranslatedText;
                        previewElem2.value = mytranslatedText;
                    } else {
                        console.debug("Geen Plural translation-text voor rowId", myRowId, "| spans:", translationSpans.length);
                    }
                    //console.debug("previewElem:",previewElem2)
                    textareaElem2 = document.querySelector("textarea#translation_" + myRowId + "_1");
                    //console.debug("We have plural_line 2 we are updating the editor:",textareaElem2)
                    //console.debug("plural line 2 we are updating the editor:", textareaElem2, plural_line)
                    textareaElem2.innerText = mytranslatedText;
                    textareaElem2.value = mytranslatedText;
                    //PSS 25-03-2021 Fixed problem with description box issue #13
                    requestAnimationFrame(() => {
                        textareaElem2.style.height = "auto"
                    });

                    // Select the second li within the preview
                    previewElem = document.querySelector("#preview-" + myRowId + " li:nth-of-type(2) .translation-text");
                    //console.debug("preview in line2:",previewElem)
                    //console.debug("we are updating the second line in preview:")
                    if (previewElem != null) {
                        previewElem.innerText = mytranslatedText;
                        previewElem.value = mytranslatedText;
                    }
                    // the below code is for Russion plural handling
                    textareaElem3 = document.querySelector("textarea#translation_" + myRowId + "_2");
                    if (textareaElem3 != null) {
                        textareaElem3 = document.querySelector("textarea#translation_" + myRowId + "_2");
                        textareaElem3.innerText = mytranslatedText;
                        textareaElem3.value = mytranslatedText;
                    }
                    textareaElem4 = document.querySelector("textarea#translation_" + myRowId + "_3");
                    if (textareaElem4 != null) {
                        textareaElem4 = document.querySelector("textarea#translation_" + myRowId + "_3");
                        textareaElem4.innerText = mytranslatedText;
                        textareaElem4.value = mytranslatedText;
                    }
                    result = await validateEntry(language, textareaElem2, "", "", myRowId, locale, record, true, DefGlossary);

                  //  console.debug("result:", result.toolTip)

                    if (textareaElem2 != null) {
                        await mark_preview(preview, result.toolTip, textareaElem2.textContent, myRowId, true, plural_line)
                    }
                    else if (textareaElem3 != null) {           
                        await mark_preview(preview, result.toolTip, textareaElem3.textContent, myRowId, true, plural_line)
                    }
                    else if (textareaElem4 != null) {
                        await mark_preview(preview, result.toolTip, textareaElem4.textContent, myRowId, true, plural_line)
                    }
                }
             
            }
            else {
               //console.debug("myRowId:",myRowId,record)
                plural_row = myRowId.split("-")[0];
                if (plural_line == 1) {
                    //populate first line of plural line if already translated
                    // console.debug("record:", record)
                    let f = document.querySelector(`#editor-${rowId} div.editor-panel__left div.panel-content`);
                    //console.debug("f:",f)
                    textareaElem1 = f.querySelector("textarea#translation_" + plural_row + "_0");
                    //console.debug("textareaElem1:",textareaElem1)
                    textareaElem1.innerText = mytranslatedText;
                    textareaElem1.value = mytranslatedText;
                    // the below code is for Russion plural handling
                    textareaElem2 = document.querySelector("textarea#translation_" + myRowId + "_2");
                    if (textareaElem2 != null) {
                        textareaElem2 = document.querySelector("textarea#translation_" + myRowId + "_2");
                        textareaElem2.innerText = mytranslatedText;
                        textareaElem2.value = mytranslatedText;
                    }
                    textareaElem3 = document.querySelector("textarea#translation_" + myRowId + "_3");
                    if (textareaElem3 != null) {
                        textareaElem3 = document.querySelector("textarea#translation_" + myRowId + "_3");
                        textareaElem3.innerText = mytranslatedText;
                        textareaElem3.value = mytranslatedText;
                    }

                    previewElem = document.querySelector("#preview-" + myRowId + " li:nth-of-type(1) .translation-text");
                    //console.debug("previewElem 7043:",previewElem)
                    if (previewElem != null) {
                        previewElem.innerText = mytranslatedText;
                        previewElem.innerText = mytranslatedText;
                        previewElem.value = mytranslatedText;
                    }
                }
                else {
                    //populate plural line if  already translated
                    console.debug("it is plural!!",plural_line)
                    await check_span_missing(rowId, plural_line);
                    let f = document.querySelector(`#editor-${rowId} div.editor-panel__left div.panel-content`);
                    textareaElem1 = f.querySelector("textarea#translation_" + plural_row + "_1");
                    //console.debug("plural _1",textareaElem1)
                    // console.debug('newrow = not undefined!', row + "_1");
                    textareaElem1.innerText = mytranslatedText;
                    textareaElem1.value = mytranslatedText;
                    // the below code is for Russion plural handling
                    textareaElem2 = f.querySelector("textarea#translation_" + plural_row + "_2");
                    //console.debug("plural _2",textareaElem2)
                    if (textareaElem2 != null) {
                       // textareaElem2 = document.querySelector("textarea#translation_" + myRowId + "_2");
                        textareaElem2.innerText = mytranslatedText;
                        textareaElem2.value = mytranslatedText;
                    }
                    textareaElem3 = f.querySelector("textarea#translation_" + plural_row + "_3");
                    //console.debug("plural _3",textareaElem3)
                    if (textareaElem3 != null) {
                       // textareaElem3 = document.querySelector("textarea#translation_" + myRowId + "_3");
                        textareaElem3.innerText = mytranslatedText;
                        textareaElem3.value = mytranslatedText;
                    }

                    // We need to populate the preview for plural line if already translated
                    const li = document.querySelector(
                        "#preview-" + rowId + " .translation.foreign-text li:nth-of-type(2)"
                    );

                    if (li) {
                        let span = li.querySelector(".translation-text");   // whatever the span's class actually is

                        if (span) {
                            span.textContent = mytranslatedText;
                        } else {
                            span = document.createElement("span");
                            span.className = "translation-text";
                            span.textContent = mytranslatedText;
                            li.appendChild(span);
                             }
                    }
                }
            }
        }
    }

    current = current.innerText;
    // 23-09-2021 PSS if the status is not changed then sometimes the record comes back into the translation list issue #145
    if (previousCurrent == "untranslated" || current == "TransFill" || current == "Waiting" || current == "untranslated") {
        select = document.querySelector(`#editor-${myRowId} div.editor-panel__right div.panel-content .meta`);
    }
    else {
        select = record.parentElement
    }

    select = document.querySelector(`#editor-${rowId} div.editor-panel__right div.panel-content .meta`);
    //console.debug("now it should be set:",select)
    //select = next_editor.getElementsByClassName("meta");
    var status = select.querySelector("dd");
    status.innerText = "transFill";
    status.value = "transFill";

    // Translation completed
    translateButton = document.querySelector(`#translate-${rowId}-translation-entry-my-button`);
    // if row is already translated the rowId has different format, so we need to search with this different format
    if (translateButton == null) {
        translateButton = document.querySelector(`#translate-${myRowId}--translation-entry-my-button`);
    }
    if (translateButton != null) {
        translateButton.classList.remove("started", "translated");
        translateButton.classList.remove("restarted", "translated");
        translateButton.className += " translated";
        translateButton.innerText = __("Translated");
    }
    //14-09-2021 PSS changed the class to meet GlotDict behavior
    let currentClass = record;
    if (translatedText != "No suggestions") {
        currentClass.classList.replace("no-translations", "has-translations");
        currentClass.classList.replace("untranslated", "status-waiting");
        currentClass.classList.replace("status-fuzzy", "status-waiting");
        currentClass.classList.add("wptf-translated");
    }
    preview = getPreview(rowId)
    let prevcurrentClass = preview;
    if (translatedText != "No suggestions") {
        prevcurrentClass.classList.replace("no-translations", "has-translations");
        prevcurrentClass.classList.replace("untranslated", "status-waiting");
        prevcurrentClass.classList.replace("status-fuzzy", "status-waiting");
        prevcurrentClass.classList.add("wptf-translated");
    }
    else {
        prevcurrentClass.classList.replace("untranslated", "status-nosuggestions");
    }
    // 12-03-2022 PSS changed the background if record was set to fuzzy and new translation is set
    //prevcurrentClass.style.backgroundColor = "#ffe399";
    // preview = document.querySelector("#preview-" + myRowId)
    // if we do not have a preview, then it is not necessary to mark the quality
    if (preview != null && preview != 'undefined') {
        // await validateEntry(language, textareaElem1, "", "", myRowId, locale, record)
        //preview.scrollIntoView({ block: "end" });
    }
    // The line below is necessary to update the save button on the left in the panel
    previousCurrent.innerText = "transFill";
    previousCurrent.value = "transFill";
    const duration = ((Date.now() - start) / 1000).toFixed(2);
    if (toBoolean(DebugMode)) console.debug("processtransl is finished: ",duration, " "+mytranslatedText);
    return "OK";
}


function processPlaceholderSpaces(originalPreProcessed, translatedText) {
    if (!originalPreProcessed) return translatedText;

    // Match both DeepL (<x id="var0"/>) and Google ([0]) style placeholders
    const placeholderRegex = /<x id="var\d+"\/>|\[\d+\]/g;

    const orgMatches = [...originalPreProcessed.matchAll(placeholderRegex)].map(m => {
        const index = m.index;
        return {
            placeholder:  m[0],
            leadingSpace:
                index > 0 &&
                originalPreProcessed[index - 1] === ' ',
            trailingSpace:
                index + m[0].length < originalPreProcessed.length &&
                originalPreProcessed[index + m[0].length] === ' '
        };
    });

    let result = translatedText;

    for (const { placeholder, leadingSpace, trailingSpace } of orgMatches) {
        let transIndex = result.indexOf(placeholder);
        if (transIndex === -1) continue;

        if (toBoolean(DebugMode)) console.debug(`DEBUG Placeholder ${placeholder}: "${result}"`);

        // ---- Leading space ----
        const hasLeading = transIndex > 0 && result[transIndex - 1] === ' ';

        if (!leadingSpace && hasLeading) {
            // Remove leading spaces that are not in original
            let start = transIndex - 1;
            while (start >= 0 && result[start] === ' ') start--;
            result = result.slice(0, start + 1) + result.slice(transIndex);
            transIndex = start + 1;
        } else if (leadingSpace && !hasLeading) {
            // Insert missing leading space that original has but translation lost
            result = result.slice(0, transIndex) + ' ' + result.slice(transIndex);
            transIndex += 1;
        }

        // ---- Trailing space ----
        const endPos    = transIndex + placeholder.length;
        const hasTrailing = endPos < result.length && result[endPos] === ' ';

        if (trailingSpace && !hasTrailing && endPos < result.length) {
            // Insert missing trailing space — only if there is content after the placeholder
            result = result.slice(0, endPos) + ' ' + result.slice(endPos);
        } else if (!trailingSpace && hasTrailing) {
            // Remove extra trailing spaces
            let end = endPos;
            while (end < result.length && result[end] === ' ') end++;
            result = result.slice(0, endPos) + result.slice(end);
        }
    }

    if (toBoolean(DebugMode)) console.debug("processPlaceholderSpaces result:", result);
    return result;
}

function good_workingprocessPlaceholderSpaces(originalPreProcessed, translatedText) {
    if (!originalPreProcessed) return translatedText;

    // Match placeholders like <x id="var0"/>
    const placeholderRegex = /<x id="var\d+"\/>/g;

    const orgMatches = [...originalPreProcessed.matchAll(placeholderRegex)].map(m => {
        const index = m.index;
        return {
            placeholder: m[0],
            leadingSpace: index > 0 && originalPreProcessed[index - 1] === ' ',
            trailingSpace:
                index + m[0].length < originalPreProcessed.length &&
                originalPreProcessed[index + m[0].length] === ' '
        };
    });

    let result = translatedText;

    for (const { placeholder, leadingSpace, trailingSpace } of orgMatches) {
        let transIndex = result.indexOf(placeholder);
        if (transIndex === -1) continue;

      //  console.debug(`DEBUG Placeholder ${placeholder}: "${result}"`);

        // ---- Leading space ----
        const hasLeading = transIndex > 0 && result[transIndex - 1] === ' ';
        if (!leadingSpace && hasLeading) {
            // Remove spaces that are not in original
            let start = transIndex - 1;
            while (start >= 0 && result[start] === ' ') start--;
            result = result.slice(0, start + 1) + result.slice(transIndex);
            transIndex = start + 1;
        }
        // If original had leading space, leave it — do not insert

        // ---- Trailing space ----
        const endPos = transIndex + placeholder.length;
        const hasTrailing = endPos < result.length && result[endPos] === ' ';

        if (trailingSpace && !hasTrailing) {
            // Insert missing space if original has it
            result = result.slice(0, endPos) + ' ' + result.slice(endPos);
        } else if (!trailingSpace && hasTrailing) {
            // Remove extra space if original does not have it
            let end = endPos;
            while (end < result.length && result[end] === ' ') end++;
            result = result.slice(0, endPos) + result.slice(end);
        }
    }

    // console.debug("DEBUG processPlaceholderSpaces result:", result);
    return result;
}
// PSS 04-03-2021 Completely rewritten the processPlaceholderSpace function, because wrong replacements were made when removing blanks
function working_processPlaceholderSpaces(originalPreProcessed, translatedText) {
   // console.debug("translatedText:", translatedText) 
    if (originalPreProcessed == "") {
        //console.debug("preprocessed empty");
    }

    var placedictorg = {};
    var placedicttrans = {};
    var found = 0;
    var counter = 0;
    while (counter < 20) {
        // PSS 03-03-2021 find if the placeholder is present and at which position
        found = originalPreProcessed.search("[" + counter + "]");
      //  console.debug("OriginalPreprocessed:", originalPreProcessed)
      //  console.debug("processPlaceholderSpaces original found start:", found, " ", "[" + counter + "]");
        if (found == -1) {
            break;
        }
        // PSS if at beginning of the line we cannot have a blank before
        if (found == 1) {
            part = originalPreProcessed.substring(found - 1, found + 3);
            placedictorg[counter] = part;
        }
        else if (found == (originalPreProcessed.length) - 3) {
            // PSS if at end of line it is possible that no blank is behind
            // console.debug("found at end of line!!", found);
            part = originalPreProcessed.substring(found - 2, found + 2);
            placedictorg[counter] = part;
        }
        else {
            // PSS we are in the middle
            part = originalPreProcessed.substring(found - 2, found + 3);
            placedictorg[counter] = part;
        }
        //console.debug("processPlaceholderSpaces at matching in original line:", '"' + part + '"');
        counter++;
    }
    var lengteorg = Object.keys(placedictorg).length;
    if (lengteorg > 0) {
        counter = 0;
        while (counter < 20) {
            found = translatedText.search("[" + counter + "]");
            // console.debug("processPlaceholderSpaces found in translatedText start:", found, " ", "[" + counter + "]");
            if (found == -1) {
                break;
            }
            // PSS if at beginning of the line we cannot have a blank before       
            if (found == 1) {
                part = translatedText.substring(found - 1, found + 3);
                placedicttrans[counter] = part;
            }
            else if (found == (translatedText.length) - 3) {
                // PSS if at end of line it is possible that no blank is behind
                //console.debug("found at end of line!!", found);
                // 24-03-2021 find typo was placedictorg instead of placedicttrans
                part = translatedText.substring(found - 2, found + 2);
                //console.debug('found string at end of line:',part);
                placedicttrans[counter] = part;
            }
            else {
                // PSS we are in the middle	
                part = translatedText.substring(found - 2, found + 3);
                placedicttrans[counter] = part;
            }
            //console.debug("processPlaceholderSpaces at matching in translated line:", '"' + part + '"');
            counter++;
        }
        counter = 0;
        // PSS here we loop through the found placeholders to check if a blank is not present or to much
        while (counter < (Object.keys(placedicttrans).length)) {
            orgval = placedictorg[counter];
            let transval = placedicttrans[counter];
            if (placedictorg[counter] == placedicttrans[counter]) {
                //console.debug('processPlaceholderSpaces values are equal!');
            }
            else {
                // console.debug('processPlaceholderSpaces values are not equal!:', '"' + placedictorg[counter] + '"', " " + '"' + placedicttrans[counter] + '"');
                // console.debug('orgval', '"' + orgval + '"');
                if (typeof orgval != "undefined") {
                    if (orgval.startsWith(" ")) {
                        // console.debug("processPlaceholderSpaces in org blank before!!!");
                        if (!(transval.startsWith(" "))) {
                            // 24-03-2021 PSS found another problem when the placeholder is at the start of the line
                            found = translatedText.search("[" + counter + "]");
                            // console.debug('processPlaceholderSpaces found at :', found);
                            if (found != 1) {
                                // console.debug("processPlaceholderSpaces in trans no blank before!!!");
                                repl = transval.substr(0, 1) + " " + transval.substr(1,);
                                translatedText = replaceAt(translatedText, transval, repl);
                            }
                        }
                    }
                    else {
                        transval = placedicttrans[counter];
                        repl = transval.substr(1,);
                        // console.debug("processPlaceholderSpaces no blank before in org!");
                        if (transval.startsWith(" ")) {
                            //  console.debug("processPlaceholderSpaces apparently blank in front in trans!!!");
                            translatedText = replaceAt(translatedText, transval, repl);
                            // console.debug("processPlaceholderSpaces blank in front removed in trans", translatedText);
                        }
                    }
                    if (!(orgval.endsWith(" "))) {
                        //console.debug("processPlaceholderSpaces apparently in org no blank behind!!!");
                        // console.debug('processPlaceholderSpaces values are not equal!:', '"' + orgval + '"', " ", '"' + transval + '"');
                        if (transval.endsWith(" ")) {
                            // console.debug("processPlaceholderSpaces in trans blank behind!!!");
                            //console.debug('processPlaceholderSpaces values are not equal!:', orgval, transval);
                            // 11-03 PSS changed this to prevent removing the blank if the translated is not at the end of the line
                            // 16-03-2021 PSS fixed a problem with the tests because blank at the end was not working properly
                            found = translatedText.search("[" + counter + "]");
                            //23-03-2021 PSS added another improvement to the end of the line 
                            foundorg = originalPreProcessed.search("[" + counter + "]");
                            //  console.debug('found at:', found);
                            if (found != (originalPreProcessed.length) - 2) {
                                //if (foundorg===found){
                                repl = transval.substring(0, transval.length - 1);
                                translatedText = replaceAt(translatedText, transval, repl);
                                //  console.debug("processPlaceholderSpaces blank in behind removed in trans", translatedText);
                                //}
                            }
                            else {
                                repl = transval.substring(0, transval.length) + " ";
                                translatedText = replaceAt(translatedText, transval, repl);
                            }
                        }
                    }
                }
                else {
                    if (!(transval.endsWith(" "))) {
                        // console.debug("processPlaceholderSpaces no blank behind!!!");
                        // 11-03-2021 PSS changed this to prevent removing a blank when at end of line in trans
                        // 16-03-2021 PSS fixed a problem with the tests because blank at the end was not working properly
                        found = translatedText.search("[" + counter + "]");
                        //  console.debug("found at:", found);
                        //  console.debug("length of line:", translatedText.length);
                        if (found != (translatedText.length) - 2) {
                            // console.debug("found at end of line:", found);
                            repl = transval.substring(0, transval.length - 1) + " " + transval.substring(transval.length - 1,);
                            translatedText = replaceAt(translatedText, transval, repl);
                        }
                        else {
                            repl = transval.substring(0, transval.length) + " ";
                            translatedText = replaceAt(translatedText, transval, repl);
                        }
                    }
                }
            }
            counter++;
        }
    }
    else {
        //console.debug("processPlaceholderBlank no placeholders found",translatedText);
        return translatedText;
    }
    // console.debug("processPlaceholderSpaces final result:", translatedText);
    return translatedText;
}

async function bulkSaveToLocal() {
    //event.preventDefault();
    var counter = 0;
    var checkboxCounter = 0;
    var checkset
    var row;
    var myWindow;
    var nextpreview;
    var is_pte = document.querySelector("#bulk-actions-toolbar-top") !== null;
    //console.debug("Am I PTE?",is_pte)
    currWindow = window.self;
    var recordsFound = false
    document.querySelectorAll("tr.preview").forEach((preview) => {
        if (is_pte) {
            checkset = preview.querySelector(".checkbox input");
        }
        else {
            checkset = preview.querySelector(".myCheckBox input");
        }
        if (checkset != null) {
            //Only waiting and current are allowed to store
            if (preview.classList.contains("status-current") || preview.classList.contains("status-waiting"))
                recordsFound = true
            if (checkset.checked == true) {
                checkboxCounter++;
            }
        }
        else {
            console.debug("checkset == null")
        }
    });
    //console.debug("counter:",checkboxCounter)
    if (checkboxCounter == 0) {
        if (recordsFound == true) {
            cuteAlert({
                type: "question",
                title: __("Bulk save to local"),
                message: __("There are no records selected, <br>are you sure you want to select all records?"),
                confirmText: "Confirm",
                cancelText: "Cancel",
                myWindow: currWindow
            }).then(async (e) => {
                if (e == ("confirm")) {
                    setmyCheckBox(e );
                    counter = saveToLocal();
                    cuteAlert({
                        type: "info",
                        title: __("Bulk save to local"),
                        message: __("All records are selected and processed: ") + RecCount,
                        confirmText: "Confirm",
                        cancelText: "Cancel",
                        myWindow: currWindow
                    })
                }
                else {
                    messageBox("info", __("Bulk save cancelled"));
                }

            })
        }
    } else {
        counter = saveToLocal();
        let errMessage = __("Records are processed: ")
        let infoMessage = __("Bulk save to local")
        cuteAlert({
            type: "info",
            title: infoMessage,
            message: errMessage + RecCount,
            confirmText: "Confirm",
            cancelText: "Cancel",
            myWindow: currWindow
        })
    }
}

async function saveToLocal() {
    var counter = 0;
    var row;
    RecCount = 0;
    var is_pte = document.querySelector("#bulk-actions-toolbar-top") !== null;
    document.querySelectorAll("tr.preview").forEach((preview) => {
        if (is_pte) {
            checkset = preview.querySelector(".checkbox input");
        }
        else {
            checkset = preview.querySelector(".myCheckBox input");
        }
        if (typeof checkset != 'undefined') {
            if (checkset != null) {
                if (checkset.checked) {
                    //console.debug("checkbox set:", checkset.checked)
                    if (preview.classList.contains("status-current") || preview.classList.contains("status-waiting")) {
                        let rowfound = preview.id;
                        row = rowfound.split("-")[1];
                        let newrow = rowfound.split("-")[2];
                        if (typeof newrow != "undefined") {
                            newrowId = row.concat("-", newrow);
                            row = newrowId;
                        }
                        counter++;
                        // do not show message = false
                        addTransline(row, false)
                    }
                }
            }
        }
    });
    RecCount = counter
    return counter;
}

async function onCopySuggestionClicked(target,rowId,replaceVerb) {
    chrome.storage.local.get(["postTranslationReplace", "convertToLower", "spellCheckIgnore", "ForceFormal"], async function (data) {
        var translatedText = ""
        var textareaElem
        locale = checkLocale();
        let formal = checkFormal(false);
        var editor =""
       
        let convertToLower = data.convertToLower
        let spellCheckIgnore = data.spellCheckIgnore
        // Tiny sleep to make sure the text is copied
        sleep(50)
        let myEditor = document.querySelector(`#${rowId}`)
        editor = myEditor.getElementsByClassName("editor-panel__left")
        textareaElem = editor[0].querySelector("textarea.foreign-text");
        editor = editor[0].querySelector(".panel-content")
        let original = editor.querySelector("span.original-raw").innerText;
        let text = editor.querySelector("textarea.foreign-text").value;
        const currentLocale = checkLocale().toUpperCase();   // of de locale-var die hier al bestaat
        const postTranslationReplace = getReplaceForLocale(data.postTranslationReplace, currentLocale);
        setPostTranslationReplace(postTranslationReplace, formal)
        //console.debug("onCopySuggestionClicked replaceVerb:", replaceVerb)
        if (formal) {
            translatedText = await replaceVerbInTranslation(original, text, replaceVerb, debug = false, toBoolean(formal))
            //console.debug("onCopySuggestionClicked formal translatedText:", translatedText)
        }
        else {
            translatedText = text
        }
        translatedText = await  postProcessTranslation(original, translatedText, replaceVerb, translatedText, "checkEntry", convertToLower, spellCheckIgnore, locale);
       
        if (textareaElem != null && typeof textareaElem != "undefined") {
          textareaElem.innerText = translatedText;
          textareaElem.value = translatedText;
          textareaElem.textContent =translatedText
          requestAnimationFrame(() => {
            textareaElem.style.height = "auto";
            textareaElem.style.height = textareaElem.scrollHeight + "px";
           });
        }
        
        current = "untranslated"
        rowId = rowId.replace("editor-", "")
        result = await validate(locale, original, translatedText, locale, false, rowId, false, DefGlossary);
        var leftPanel = await document.querySelector(`#editor-${rowId} .editor-panel__left`)
        await mark_glossary(leftPanel, result.toolTip, translatedText, rowId, false)
        // Click listener on textarea
        mytextarea[0].addEventListener("click", (target) => {
            //if (detail_glossary) {
                let lp = document.querySelector(`#editor-${rowId} .editor-panel__left`);
                start_editor_mutation_server(mytextarea, "Details", lp);
           // }
            StartObserver = true;
        });
    })
}

async function copyOrgRecords(event) {
     if (event) {
        event.preventDefault();
     }
    var counter = 0;
    var row;
    RecCount = 0;
    currWindow = window.self;
    var is_pte = document.querySelector("#bulk-actions-toolbar-top") !== null;
    document.querySelectorAll("tr.preview").forEach((preview) => {
        if (is_pte) {
            checkset = preview.querySelector(".checkbox input");
        }
        else {
            checkset = preview.querySelector(".myCheckBox input");
        }
        if (typeof checkset != 'undefined') {
            if (checkset != null) {
                if (checkset.checked) {
                   let rowfound = preview.id;
                   row = rowfound.split("-")[1];
                   let newrow = rowfound.split("-")[2];
                   if (typeof newrow != "undefined") {
                            newrowId = row.concat("-", newrow);
                            row = newrowId;
                    }
                    let original = document.querySelector(`#editor-${row} div.editor-panel__left div.panel-content .original`).textContent;
                    let originalForeighn = document.querySelector(`#editor-${row} div.editor-panel__left div.panel-content .translation-wrapper .foreign-text`);
                    let previewText = preview.querySelector(".foreign-text")
                    originalForeighn.textContent = original
                    originalForeighn.value = original
                    //originalForeighn.innerHTML = original
                    previewText.textContent = original
                    previewText.value = original
                    // we need to set the status to "transfill to be able to save it"
                    let currec = document.querySelector(`#editor-${row} div.editor-panel__left div.panel-header`);
                    if (currec != null) {
                       var current = currec.querySelector("span.panel-header__bubble");
                       current.innerText = "transFill";
                    }
                    // Set the preview to waiting
                    mark_as_translated(row, current, true, preview);
                    counter++;
                       
                }
            }
        }
    });
    RecCount = counter
    if (RecCount != 0) {
        let errMessage = __("Records are processed: ")
        let infoMessage = __("Bulk copy originals<br> Select Confirm to save them")
       await cuteAlert({
            type: "question",
            title: infoMessage,
            message: errMessage + RecCount,
            confirmText: "Confirm",
            cancelText: "Cancel",
            myWindow: currWindow
        }).then((e) => {
            if (e === "confirm") {
                startBulkSave()
            } else {
                messageBox("info", __("Records not saved"));
            }
        });
    }
    else {
        // alert("Debug: keuzebox is net getoond. Keuze ")
        let errMessage = __("No records are processed, as you did not select them! ")
        let infoMessage = __("Bulk copy originals")
        await cuteAlert({
            type: "error",
            title: infoMessage,
            message: errMessage + RecCount,
            confirmText: "Confirm",
            cancelText: "Cancel",
            myWindow: currWindow
        })
       // alert("Debug: keuzebox is net getoond. Keuze = e")
     }
}

function checkBlankLabels() {
  const rows = document.querySelectorAll(".preview.status-waiting");
  //console.debug("checkBlankLabels rows:", rows);
  rows.forEach(row => {
    const originalText = row.querySelector(".original-text")?.textContent ?? "";
    const previewText = row.querySelector(".translation-text")?.textContent ?? "";

    const origStartsWithBlank = originalText.startsWith(" ");
    const origEndsWithBlank = originalText.endsWith(" ");
    const previewStartsWithBlank = previewText.startsWith(" ");
    const previewEndsWithBlank = previewText.endsWith(" ");

    const origEndsWithPeriod = originalText.endsWith(".");
    const previewEndsWithPeriod = previewText.endsWith(".");

    const origEndsWithQuestion = originalText.endsWith("?");
    const previewEndsWithQuestion = previewText.endsWith("?");

    const origEndsWithExclamation = originalText.endsWith("!");
    const previewEndsWithExclamation = previewText.endsWith("!");

    const labels = [];

    if (origStartsWithBlank && !previewStartsWithBlank) {
      labels.push("Missing start blank in preview");
    }
    if (!origStartsWithBlank && previewStartsWithBlank) {
      labels.push("Additional blank at start");
    }
    if (origEndsWithBlank && !previewEndsWithBlank) {
      labels.push("Missing blank at the end");
    }
    if (!origEndsWithBlank && previewEndsWithBlank) {
      labels.push("Additional blank at the end");
    }
    if (origEndsWithPeriod && !previewEndsWithPeriod) {
      labels.push("Missing period in preview");
    }
    if (!origEndsWithPeriod && previewEndsWithPeriod) {
      labels.push("Additional period in preview");
    }
    if (origEndsWithQuestion && !previewEndsWithQuestion) {
      labels.push("Missing question mark in preview");
    }
    if (!origEndsWithQuestion && previewEndsWithQuestion) {
      labels.push("Additional question mark in preview");
    }
    if (origEndsWithExclamation && !previewEndsWithExclamation) {
      labels.push("Missing exclamation mark in preview");
    }
    if (!origEndsWithExclamation && previewEndsWithExclamation) {
      labels.push("Additional exclamation mark in preview");
    }
    //console.debug("checkBlankLabels labels:", labels);
      const translationSpan = row.querySelector(".translation-text");
      if (translationSpan && labels.length > 0) {
          const labelsContainer = document.createElement("span");
          labelsContainer.className = "blank-labels";
          labelsContainer.style.cssText = "display:inline-block; background-color:#fff3cd; color:#856404; padding:2px 6px; border-radius:4px; font-size:0.85em;";

          labels.forEach(labelText => {
              const label = document.createElement("span");
              label.className = "blank-label";
              label.textContent = labelText;
              labelsContainer.appendChild(label);
          });

          // Bouw het geheel (br, br, container) en voeg in één keer in ná translationSpan.
          // .after() is het nette equivalent van insertAdjacentElement('afterend', ...)
          translationSpan.after(
              document.createElement("br"),
              document.createElement("br"),
              labelsContainer
      );
    }
  });
}