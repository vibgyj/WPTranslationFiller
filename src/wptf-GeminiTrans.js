/**
 * Calls Gemini via background.js
 */
async function translateWithGemini(original, destlang, record, replacePreVerb, rowId, transtype, plural_line, formal, locale, convertToLower, spellCheckIgnore, is_editor, apiKeyGemini, GeminiModel, GeminiPrompt, OpenAITone) {
    // Strip [[COMMENT]] lines, then fill static placeholders once.
    if (typeof stripPromptComments === "function") {
        GeminiPrompt = stripPromptComments(GeminiPrompt);
    }
    let myprompt = GeminiPrompt
    if (destlang === "nl") myprompt = myprompt.replaceAll("{{toLanguage}}", "Dutch");
    else if (destlang === "de") myprompt = myprompt.replaceAll("{{toLanguage}}", "German");
    else if (destlang === "fr") myprompt = myprompt.replaceAll("{{toLanguage}}", "French");
    else if (destlang === "uk") myprompt = myprompt.replaceAll("{{toLanguage}}", "Ukrainian");
    else if (destlang === "es") myprompt = myprompt.replaceAll("{{toLanguage}}", "Spanish");
    else if (destlang === "it") myprompt = myprompt.replaceAll("{{toLanguage}}", "Italia");
    else if (destlang === "pt") myprompt = myprompt.replaceAll("{{toLanguage}}", "Portuguese");
    else if (destlang === "ru") myprompt = myprompt.replaceAll("{{toLanguage}}", "Russian");
    else myprompt = myprompt.replaceAll("{{toLanguage}}", destlang);

    // Tone chosen in the options, for formal we add the correct form of address
    // The part before "-" is used, so nl-be, de-ch and fr-ca are handled as well
    let geminiTone = (OpenAITone || "informal").toLowerCase();
    if (geminiTone === "formal") {
        const baseLang = destlang.toLowerCase().split("-")[0];
        if (baseLang === "nl") geminiTone += " and use 'u' instead of 'je'";
        else if (baseLang === "de") geminiTone += " and use 'Sie' instead of 'du'";
        else if (baseLang === "fr") geminiTone += " and use 'vous' instead of 'tu'";
    }
    myprompt = myprompt.replaceAll("{{tone}}", geminiTone);

    let originalPreProcessed = await preProcessOriginal(
        original,
        replacePreVerb,
        "gemini"
    );
    originalPreProcessed = originalPreProcessed + '\u200B'
    // console.debug("Glossary:", GLOBAL_GLOSSARY) 
    // Without tags, otherwise a term like "id" matches <x id="special_var1"/>
    // geminiGlossaryToString() is in wptf-translatePageGemini.js
    const filteredGloss = geminiGlossaryToString(pruneGlossary(
        GLOBAL_GLOSSARY,
        originalPreProcessed.replace(/<[^>]*>/g, " "),
        record
    ));


    //console.debug("Filtered glossary (line breaks):", filteredGloss)
    //  const compactGloss = filteredGloss.replace(/\n+/g, "|");
    //console.debug("Filtered glossary:", compactGloss)
    // Replace glossary and language names
    myprompt = myprompt.replaceAll("{{OpenAiGloss}}", () => filteredGloss);
    //  var convertedGlossary = GLOBAL_GLOSSARY;
    //   myprompt = myprompt.replaceAll("{{OpenAiGloss}}", convertedGlossary);


    let sourceLang = "en"
    let targetLang = destlang
    const prompt = `
             Translate from ${sourceLang} to ${targetLang}.
             follow the following rules ${myprompt}
            Text:
            ${originalPreProcessed}
            `.trim();
    formal = false
    let max_Tokens = estimateMaxTokens(originalPreProcessed);
    let prompt_tokens = estimateMaxTokens(prompt);
    max_Tokens = max_Tokens
    return new Promise((resolve) => {
        chrome.runtime.sendMessage(
            {
                action: "Gemini",
                data: {
                    apiKey: apiKeyGemini,
                    text: originalPreProcessed,
                    sourceLang: "en",
                    targetLang: destlang,
                    formal,
                    locale,
                    model: GeminiModel,
                    prompt: prompt,
                    max_tokens: max_Tokens,
                    Top_p,
                    Top_k
                }
            },
            (response) => {
                if (!response) {
                    const errMsg = "No response from background.js";
                    console.debug(errMsg);
                    // alert(`Gemini Error: ${errMsg}`);
                    messageBox("error", "Gemini eorror: " + errMsg);
                    resolve({ success: false, error: errMsg });
                    return;
                }

                if (!response.success) {
                    if (toBoolean(is_editor)) {
                        console.debug("Gemini Error:", response.error);
                        messageBox("error", "Gemini eorror: " + response.error);
                        resolve(response);
                    }
                    else {
                        console.debug("Gemini Error:", response.error);
                        resolve("NOK")
                    }
                    return;
                }

                var translatedText = response.translation;

                // if (convertedGlossary) {
                //    translatedText = applyOpenAiGlossary(
                //      translatedText,
                //     convertedGlossary
                //);
                // }

                let finalText = postProcessTranslation(
                    original,
                    translatedText,
                    replaceVerb,
                    originalPreProcessed,
                    "gemini",
                    convertToLower,
                    spellCheckIgnore,
                    locale
                );
                //console.debug("Final text:", "'" + finalText + "'");
                //console.debug("Original text:", "'" + original + "'");
                processTransl(
                    original,
                    finalText,
                    destlang,
                    record,
                    rowId,
                    transtype,
                    plural_line,
                    locale,
                    convertToLower,
                    "untranslated"
                );

                resolve(response);
            }
        );
    });
}