// Every translator: preProcessOriginal followed by postProcessTranslation must give back the original.
// Add a new API to this list and you see at once if its placeholders are restored.
describe("postProcessTranslation - round trip for every translator", function () {

    const TRANSLATORS = ["alibaba", "cerebras", "claude", "deepl", "DeepSeek", "gemini", "google", "groq", "Kimi",
        "KoboldCPP", "lara", "LibreTrans", "lingvanex", "LMstudio", "meta", "microsoft", "NLPCLoud", "Ollama",
        "OpenAI", "openRouter"];

    // Tag for preProcessOriginal when it is not the same as the tag for postProcessTranslation
    const PRE_TAG = { DeepSeek: "OpenAI" };

    const ORIGINALS = [
        "Hello %1$s and %2$s",
        "&quot;%s&quot; deleted",
        '<a href="%1$s">Link</a> by %2$s',
        "%.2f of %s",
        "Use <code>x</code> and <b>bold</b>",
        "Use <code>%s</code> and %d items",
        "One \u2013 two <b>three</b>",
        "Card #1",
        "Line one\nline two",
    ];

    beforeEach(function () {
        window.DebugMode = false;
        window.no_period = false;
        window.Rearrange_Sentences = false;
        window.spaceMap = {};
        tokenStore.clear();
    });

    TRANSLATORS.forEach(function (translator) {
        ORIGINALS.forEach(function (original) {
            it(translator + ": " + JSON.stringify(original), async function () {
                const pre = await preProcessOriginal(original, [], PRE_TAG[translator] || translator);
                const result = postProcessTranslation(original, pre, [], pre, translator, false, "", "nl");
                expect(result).toEqual(original);
            });
        });
    });

    // Broken tokens as returned by models, seen with OpenAI
    [
        '<x id="special_var1/>', '<x id=special_var1/>', "<x id='special_var1'/>", '<x id=\\"special_var1\\"/>',
        '<x id="special_var1" / >', '<x id="special_var1"></x>', '<x id="special_var1">', '<x id=\u201Cspecial_var1\u201D/>',
    ].forEach(function (broken) {
        it("restores the broken token " + broken, async function () {
            const original = "<b>Note: read this";
            const pre = await preProcessOriginal(original, [], "OpenAI");
            const translated = pre.replace('<x id="special_var1"/>', () => broken);
            expect(postProcessTranslation(original, translated, [], pre, "OpenAI", false, "", "nl")).toEqual(original);
        });
    });

    it("does not mix strings that are translated at the same time", async function () {
        const first = "Hello %s world";
        const pre = await preProcessOriginal(first, [], "deepl");
        await preProcessOriginal("Count %d items", [], "deepl");
        expect(postProcessTranslation(first, pre, [], pre, "deepl", false, "", "nl")).toEqual(first);
    });
});
