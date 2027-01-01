/**
 * GlotPress glossary QA sweep — batch edition
 * -----------------------------------------------------------------------------
 * Walks the visible translations table. For every row whose ORIGINAL contains
 * one or more glossary words, it checks whether each glossary word is translated
 * as the glossary suggests. Glossary words WITHOUT a translation in the glossary
 * are ignored (not checked, not counted, not highlighted).
 *
 * DATE FORMAT: every row is also checked for dates written in a format that is
 * wrong for the locale (for nl: 2023.02.14 instead of 14-02-2023). Such rows
 * show up in the same list and the same note as the glossary problems, with the
 * correct form as suggestion. Also when the original has the same date (e.g. a
 * changelog line "2023.02.14 - version 1.0.0"): the translation must still use
 * the locale's format. Set per locale in LOCALES.dateFormat.
 * The date check covers waiting, current and fuzzy rows (cfg.dateStatuses);
 * the glossary check only waiting rows (cfg.statuses). Non-waiting rows show
 * their status in the list, e.g. "[current]".
 *
 * WORDS RUN TOGETHER: rows are also checked for words that were written
 * together by mistake, e.g. "kanSUBRE" or "WooCommerceProductabonnement...".
 * Two signals: a brand/product name from the original (a word with capitals
 * inside, like "WooCommerce" or "SUBRE") glued to other letters, or a capital
 * in the middle of a word ("kanSUBRE") that the original doesn't have. Words
 * from the addon's ignore list count as known names. Same rows as the date
 * check (cfg.gluedStatuses). This is not a full grammar check.
 *
 * PROJECT NAMES: when the comment of a row contains "Plugin Name of the plugin"
 * or "Theme Name of the theme" (any capitals, any mix of plugin/theme), the
 * translation must be identical to the original. If it differs, the row ALWAYS
 * gets "changes requested" with the remark "We do not translate Project Names",
 * one by one, also in batch mode and also after choosing "Reject" in row-by-row
 * mode. The other checks are skipped for these rows: a glossary word inside a
 * name must not be translated. Statuses: cfg.nameStatuses.
 *
 * FIRST QUESTION (before anything happens): "Batch" or "Row by row".
 *
 *   ROW BY ROW — the original behaviour. A second question asks "Create"
 *     (changes requested with glossary reason + note) or "Reject" (hard reject).
 *     Every flagged row is handled on its own, so one mail per row.
 *
 *   BATCH
 *     1. SCAN (changes nothing): all rows are checked, problems are collected.
 *     2. REVIEW: a modal lists the problems. Each row has a checkbox, so false
 *        positives can be unticked; the combined note is editable. Then:
 *          - "Bulk reject: save now" : tick the selected rows in the table, choose
 *                                  "Reject" in the bulk dropdown, click Apply,
 *                                  paste the combined note in the text box that
 *                                  opens and save it -> ONE action.
 *                                  Selected project names go first, each with
 *                                  its own "changes requested".
 *          - "Bulk reject: prepare"  : same, but does NOT save; you check the note
 *                                  and click save yourself. Project names
 *                                  are left alone here.
 *          - "Reject without comment": reject the selected rows in one bulk
 *                                  action, WITHOUT note and without the
 *                                  feedback dialog.
 *          - "Cancel" / Esc      : change nothing.
 *
 *   PAGE BUTTON "Reject without comment" — added next to the bulk toolbar as
 *     soon as this file is pasted. Tick rows in the table yourself, click it,
 *     confirm: the ticked rows are rejected without comment and the page
 *     reloads. DryRun does NOT apply to this button; the confirmation does.
 *
 *   DRY RUN — no questions; scan and show the list (only "Copy note" / "Close").
 *
 * Run it from the browser console on a GlotPress translation-set page (filter to
 * waiting first: add ?filters[status]=waiting).
 *
 *   DryRun = true;  glossaryQaSweep();                  // scan + show list only
 *   DryRun = false; glossaryQaSweep();                  // scan, show list, then act
 *   glossaryQaSweep({ onlyRow: '33706261-158682287' }); // scope to one row (testing)
 *
 * After a run, the findings and the combined note stay available in the console:
 *   window.glossaryQaLast       // array of findings
 *   window.glossaryQaLastNote   // the note that was (or would be) sent
 *
 * NOTE: the bulk-toolbar selectors (cfg.bulk*) are configurable. If the bulk
 * "Reject" option, the Apply button or the text box can't be found, the note is
 * copied to the clipboard and the rows stay ticked, so you can finish by hand.
 */

// Flip this and re-run. true = dry run (safe), false = perform the actions.
var DryRun = true;

// -----------------------------------------------------------------------------
// LOCALE PROFILES — the only language-specific part. The matching engine below
// is locale-agnostic; each profile supplies the bits that depend on the target
// language. To support a new locale, add an entry here — no engine changes.
//
//   exactTerms      : short terms that must match as a WHOLE word, not inside a
//                     compound (e.g. "site" must not be found in "website").
//   compoundHeads   : exact terms that may still START a compound word
//                     ("site" in "sitebeheerder", never in "website").
//   wrongForms      : wrong word -> correct word; the wrong one is always reported
//                     (optional).
//   singular(word)  : reduce a word to a comparison stem, i.e. strip the plural.
//   inflectionMatch : is `tok` an inflected form of candidate `cand`? Return
//                     false to disable inflection tolerance for a language.
//   dateFormat      : wrong date pattern + suggested correct form (optional).
//   separableParticles, verbStem, participleInfix
//                   : separable verbs ("voeg … toe" for "toevoegen"). Optional;
//                     leave out for languages without them.
//   phraseSkips     : extra source-word skips on top of SOURCE_PHRASE_SKIPS.
// A locale WITHOUT an entry here gets NEUTRAL_LOCALE (basic checks only).
// -----------------------------------------------------------------------------
const LOCALES = {
    // Dutch — the calibrated default.
    nl: {
        // EXCEPTION LIST: glossary translations that must appear exactly as
        // written (only a plural "s" is allowed). No inflection tolerance, so a
        // look-alike is reported: "alt-tekst" for "alt-text". Add terms here.
        exactTerms: ['site', 'website', 'tab', 'log', 'content', 'alt-text'],
        // Exact terms that may be the FIRST part of a compound: "sitebeheerder",
        // "websitebeheerder", "contentblok", "alt-textveld". Not "tab" (tabel)
        // or "log" (logo, login, logisch): those would accept unrelated words.
        compoundHeads: ['site', 'website', 'content', 'alt-text'],
        compoundMinRest: 3,   // the part after the term must be at least this long
        // WRONG FORMS: words that are never accepted as a glossary translation,
        // with the correct form. Needed because the tolerant matching sees
        // "berichttypes" as a form of "berichttype" / "berichttypen". Whole words
        // only, lowercase. Ignored if the glossary itself lists the wrong form.
        wrongForms: { berichttypes: 'berichttypen' },
        // Separable verbs: a glossary translation such as "toevoegen" or
        // "aanpassen" is also accepted when the translation splits it:
        // "Voeg een product toe", "Pas de instellingen aan", or uses the
        // participle "toegevoegd" / "aangepast". Longest particles first.
        separableParticles: ['terecht', 'samen', 'terug', 'door', 'over', 'voor', 'vast',
            'aan', 'bij', 'mee', 'toe', 'uit', 'weg', 'af', 'in', 'na', 'om', 'op'],
        // Stem of a verb, to recognise its forms: "voegen" -> "voeg",
        // "passen" -> "pas", "stellen" -> "stel".
        verbStem: (verb) => verb.replace(/en$/, '').replace(/(.)\1$/, '$1'),
        // Word-family stems of a glossary translation. A word in the
        // translation that CONTAINS one of these stems counts as a form of it,
        // so a verb and its noun are interchangeable: "koppelen" also accepts
        // "koppeling", "accountkoppeling", "gekoppelde", "koppel"; "koppeling"
        // also accepts "koppelen". Stems shorter than 5 letters are not used
        // (too many unrelated words would match).
        wordStems: (w) => {
            const out = [];
            if (/ingen$/.test(w)) out.push(w.slice(0, -5));            // koppelingen -> koppel
            else if (/ing$/.test(w)) out.push(w.slice(0, -3));         // koppeling   -> koppel
            if (/en$/.test(w)) {
                const stem = w.replace(/en$/, '').replace(/(.)\1$/, '$1');   // koppelen -> koppel
                out.push(stem);
                // Long vowel written double in a closed syllable: beheren -> beheer,
                // repareren -> repareer. Only a single a/e/o/u between consonants.
                const m = stem.match(/^(.*[^aeiou])([aeou])([^aeiouj])$/);
                if (m) out.push(m[1] + m[2] + m[2] + m[3]);
            }
            return out.filter((s) => s.length >= 5);
        },
        // What comes between particle and verb in the participle: "toe|ge|voegd".
        participleInfix: 'ge',
        singular: (w) => w.replace(/['’]?s$/, ''),   // drop trailing "s" / "'s"
        // Dutch inflects by suffix (beschikbaar~beschikbare, deactiveer~deactivering):
        // the candidate must be almost fully a prefix of the token.
        inflectionMatch: (cand, tok, cfg) => {
            const shared = sharedPrefixLen(cand, tok);
            return shared >= cfg.prefixLength && shared >= cand.length - cfg.stemSlack;
        },
        prefixLength: 4,   // min shared stem length before an inflected form counts
        stemSlack: 2,      // how many trailing chars an inflection may differ by
        // Wrong date format: yyyy.mm.dd (2023.02.14). Correct for nl: dd-mm-jjjj.
        // The look-arounds keep it from matching inside longer dotted numbers.
        dateFormat: {
            wrong: /(?<![\d.])(\d{4})\.(\d{1,2})\.(\d{1,2})(?!\.?\d)/g,
            suggest: (m) => {
                const [, y, mo, d] = m;
                if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31) return null;  // not a date
                return `${d.padStart(2, '0')}-${mo.padStart(2, '0')}-${y}`;
            },
        },
    },
};

// NEUTRAL PROFILE — used for a locale without its own entry in LOCALES. Only
// the checks that don't depend on the language run: glossary terms must
// appear as written (no inflection, no plural, no separable verbs), and there
// is no date-format check. The "written together" check still runs.
const NEUTRAL_LOCALE = {
    exactTerms: [],
    compoundHeads: [],
    singular: (w) => w,
    inflectionMatch: () => false,
    prefixLength: 4,
    stemSlack: 0,
    dateFormat: null,
};

// SOURCE-LANGUAGE RULES — these depend on the ENGLISH original, not on the
// target language, so they apply to every locale. A profile in LOCALES may add
// its own entries under `phraseSkips`.
//
// Glossary words that are NOT checked when the original word right after them
// makes it a different term: "log in", "log-in", "log out", "log on"... Those
// are verbs ("inloggen", "afmelden"), not the noun "log" from the glossary.
// Key = glossary word (singular), value = the words that may follow.
const SOURCE_PHRASE_SKIPS = {
    log: ['in', 'out', 'on', 'off', 'into', 'onto'],
};

// The addon's translator __() only exists inside the addon. Pasted into the
// plain browser console it is missing, so fall back to the English text.
if (typeof __ !== 'function') {
    globalThis.__ = (text) => text;
}

// UI text goes through the addon's translator when it is available.
// Fill numbered placeholders after translating: qaSprintf('%1$s of %2$s', a, b).
// Translators may reorder %1$s / %2$s; a plain %s is filled in order.
function qaSprintf(text, ...args) {
    let i = 0;
    return String(text)
        .replace(/%(\d+)\$s/g, (m, n) => String(args[Number(n) - 1] ?? ''))
        .replace(/%s/g, () => String(args[i++] ?? ''));
}

function notify(type, msg) {
    if (typeof messageBox === 'function') messageBox(type, msg);
    else console[type === 'warning' ? 'warn' : 'log']('[glossaryQA]', msg);
}

// =============================================================================
// MAIN
// =============================================================================
async function glossaryQaSweep(options = {}) {
    if (!(await waitForPageCheck(options))) return [];

    const cfg = buildConfig(options);
    if (!cfg.hasProfile) {
        notify('info', qaSprintf(__('No glossary profile for locale "%s": only the basic checks run (no inflection, no date format).'), cfg.locale));
    }

    // ---- STEP 0: first choice — batch or row by row ------------------------
    // Row by row = the original behaviour (incl. the Create / Reject question).
    // Batch      = scan everything, show the list, then one bulk action.
    if (!cfg.dryRun) {
        const mode = await askChoice(
            __('Glossary check'),
            __('Do you want to handle the problems in one batch, or row by row?'),
            __('Batch'), __('Row by row'));
        if (mode === null) { notify('info', __('Glossary check aborted')); return []; }
        cfg.mode = mode ? 'batch' : 'per-row';

        if (cfg.mode === 'per-row') {
            const create = await askChoice(
                __('Create changes requested'),
                __('Do you want to request changes, or reject the translations?'),
                __('Create'), __('Reject'));
            if (create === null) { notify('info', __('Glossary check aborted')); return []; }
            cfg.action = create ? 'changesrequested' : 'reject';
        }
    }

    // Merge the stored brand/ignore list from settings with anything configured.
    cfg.ignorePhrases = [...(cfg.ignorePhrases || []), ...await loadIgnoreList()];

    // ---- PHASE 1: scan, change nothing -------------------------------------
    const { findings, report, scanned } = scanRows(cfg);
    const byId = new Map(report.map((r) => [r.row, r]));

    window.glossaryQaLast = findings.map(({ row, ...rest }) => rest);

    if (findings.length === 0) {
        notify('info', __('Glossary check is ready: no problems found'));
        return report;
    }

    // Row by row: act directly on every flagged row, like before.
    if (cfg.mode === 'per-row') {
        for (const item of findings) {
            await processRow(item, cfg, byId.get(item.rowId));
        }
        notify('info', __('Glossary Check is ready'));
        return report;
    }

    // ---- PHASE 2 (batch / dry run): show the problems, let the user decide --
    const decision = await showReviewModal(findings, scanned, cfg);
    window.glossaryQaLastNote = decision ? decision.note : '';

    if (!decision || decision.action === 'cancel' || decision.action === 'close') {
        if (!cfg.dryRun) notify('info', __('Glossary check aborted, nothing was changed'));
        return report;
    }

    const chosen = findings.filter((f) => decision.ids.includes(f.rowId));
    findings
        .filter((f) => !decision.ids.includes(f.rowId))
        .forEach((f) => { byId.get(f.rowId).status = 'skipped-by-user'; });

    if (chosen.length === 0) {
        notify('info', __('No rows selected, nothing was changed'));
        return report;
    }

    if (decision.action === 'bulk-reject-no-comment') {
        window.glossaryQaLastNote = '';
        await rejectWithoutComment(chosen.map((f) => f.row), cfg, byId);
        return report;
    }

    // Project names never go into the bulk reject: each one gets its own
    // "changes requested" (first, because the bulk save may reload the page).
    const names = chosen.filter(isNameFinding);
    const others = chosen.filter((f) => !isNameFinding(f));
    const save = decision.action === 'bulk-send';
    let failed = [];
    if (names.length && save) {
        failed = await requestChangesForNames(names, cfg, byId);
    } else if (names.length) {
        names.forEach((f) => { byId.get(f.rowId).status = 'name-not-handled'; });
    }

    if (others.length) await bulkChangesRequested(others, decision.note, save, cfg, byId);

    if (names.length && !save) {
        notify('warning', qaSprintf(__('%s project name(s) were left alone: "changes requested" can only be saved directly. Use "save now" for those.'), names.length));
    } else if (failed.length) {
        notify('warning', qaSprintf(__('%1$s of %2$s project name(s) could not be confirmed as "changes requested". Please check them; the rows are listed in the console.'), failed.length, names.length));
    } else if (!others.length) {
        notify('info', qaSprintf(__('Glossary check is ready: changes requested for %s project name(s).'), names.length));
    }
    return report;
}

// Two-button question via the addon's cuteAlert.
// Resolves true (confirm), false (cancel button) or null (closed without a choice).
async function askChoice(title, message, confirmText, cancelText) {
    if (typeof cuteAlert !== 'function') {
        return confirm(`${message}\n\nOK = ${confirmText}\n${__('Cancel')} = ${cancelText}`);
    }
    const choice = await cuteAlert({
        type: 'question',
        title,
        message,
        confirmText,
        cancelText,
        myWindow: typeof currWindow !== 'undefined' ? currWindow : window,
    });

    // cuteAlert versions differ in what they resolve with, so accept the common forms.
    if (choice === 'confirm' || choice === true) return true;
    if (choice === 'cancel' || choice === false) return false;
    const c = String(choice || '').toLowerCase();
    if (c && c === String(confirmText).toLowerCase()) return true;
    if (c && c === String(cancelText).toLowerCase()) return false;
    return null;
}

// =============================================================================
// SETUP
// =============================================================================

// Don't start while the page-open check is still running — the two overlap and
// cause save (403) errors. That check shows an indeterminate progress bar; wait
// for it to finish, and if it's still going after a timeout, warn and abort.
async function waitForPageCheck(options) {
    const barSelector = options.progressBarSelector || '.indeterminate-progress-bar';
    const running = () => {
        const bar = document.querySelector(barSelector);
        return !!bar && getComputedStyle(bar).display !== 'none' && bar.getClientRects().length > 0;
    };
    if (!running()) return true;

    const hasSpinner = typeof showTranslationSpinner === 'function'
        && typeof hideTranslationSpinner === 'function';
    if (hasSpinner) showTranslationSpinner(__('Waiting for the page check to finish…'));
    const cleared = await waitFor(() => !running(), options.progressWait || 60000, 250);
    if (hasSpinner) hideTranslationSpinner();

    if (!cleared) {
        notify('warning', __('The page check is still running — wait until it finishes, then run the glossary check again.'));
        return false;
    }
    return true;
}

function buildConfig(options) {
    // Detect the current locale from the page. checkLocale() is provided by the
    // addon; options.locale is only an override for console testing.
    const rawLocale = options.locale
        || (typeof checkLocale === 'function' ? checkLocale() : null)
        || 'nl';
    const locale = String(rawLocale).toLowerCase().split(/[_-]/)[0];
    // No profile for this locale: neutral checks only, never the Dutch rules.
    const hasProfile = Object.prototype.hasOwnProperty.call(LOCALES, locale);
    const profile = hasProfile ? LOCALES[locale] : NEUTRAL_LOCALE;

    // Merge the source-language skips with the profile's own, per word.
    const phraseSkips = { ...SOURCE_PHRASE_SKIPS };
    for (const [word, next] of Object.entries(profile.phraseSkips || {})) {
        phraseSkips[word] = [...new Set([...(phraseSkips[word] || []), ...next])];
    }

    return {
        locale,
        hasProfile,
        warningText: __('Please translate the glossary term(s) as declared within the glossary shown below:'),
        // Second line under warningText. Set to '' (e.g. glossaryQaSweep({ glossaryHintText: '' }))
        // to leave it out.
        glossaryHintText: __('Be aware that some reported verbs may in fact be grammatically correct.'),
        dateWarningText: __('Please use the correct date format, as shown below:'),
        gluedWarningText: __('Please check the word(s) below, they seem to be written together:'),
        nameWarningText: __('We do not translate Project Names'),

        // --- selectors: editor (per-row mode) -------------------------------
        glossaryWordSelector: '.glossary-word',
        translationTextSelector: '.translation-text',
        // Label the addon adds on a new line under a translation that comes from
        // the local database. It is not part of the translation. The fixed texts
        // are for the plain console, where __() doesn't translate.
        localLabels: [...new Set([__('Local'), 'Local', 'Lokaal'])],
        glossaryCheckboxSelector: 'input[name="feedback_reason"][value="glossary"]',
        // Feedback reason ticked for a wrong date format.
        dateReasonSelector: 'input[name="feedback_reason"][value="style"]',
        // Feedback reason ticked for words written together.
        gluedReasonSelector: 'input[name="feedback_reason"][value="grammar"]',
        // Feedback reason ticked for a translated project name. If the form has no
        // such reason, only the remark is filled in.
        nameReasonSelector: 'input[name="feedback_reason"][value="branding"]',
        standardTextSelector: 'textarea[name="feedback_comment"]',
        translatorSelector: 'a[href*="profiles.wordpress.org"]',
        // Label of the Meta field that holds the translator (UI language may vary).
        translatedByLabel: /^\s*(translated by|vertaald door|übersetzt von|traduit par|traducido por)\s*:?\s*$/i,
        rejectSelector: 'button.reject',
        changesRequestedSelector: 'button.changesrequested',
        editSelector: 'a.action.edit',
        metaTabSelector: 'li.tab-meta',
        activeTabClass: 'current',

        // --- selectors: bulk toolbar (batch mode) ---------------------------
        rowCheckboxSelector: 'th.checkbox input[type="checkbox"]',   // per-row tick box in the table
        bulkFormSelector: 'form.bulk-actions, #bulk-actions-toolbar-top, #bulk-actions-toolbar-bottom',
        bulkActionSelector: 'select[name="bulk[action]"], #bulk-action, select.bulk-action',
        // The bulk dropdown has a "Reject" entry; "Apply" then opens a text box
        // for the feedback, which is saved with its own button.
        bulkActionValues: ['reject'],
        bulkActionLabel: /^\s*(reject|afwijzen)\s*$/i,     // fallback on option text
        bulkApplySelector: 'input[type="submit"], button[type="submit"], .button, button',
        bulkApplyLabel: /apply|toepassen/i,
        bulkReasonSelector: 'input[name="feedback_reason"][value="glossary"]',  // ticked if present
        bulkCommentSelector: 'textarea',                    // the text box that opens after Apply
        bulkSaveSelector: 'button, input[type="submit"], input[type="button"]',
        bulkSaveLabel: /save|opslaan|submit|reject|afwijzen|send|verstuur|verzend|bevestig|confirm|ok\b/i,
        bulkCancelLabel: /cancel|annuleer|annuleren|close|sluit|sluiten|^\s*[×x✕]\s*$/i,
        bulkPreferBottom: true,   // use the toolbar under the table when there are two
        bulkRowIdsName: 'bulk[row-ids]',  // hidden field GlotPress posts the row ids in

        // --- behaviour -------------------------------------------------------
        action: 'changesrequested',
        matchMode: 'prefix',
        exactTerms: profile.exactTerms,
        compoundHeads: profile.compoundHeads || [],
        compoundMinRest: profile.compoundMinRest || 3,
        wrongForms: profile.wrongForms || {},
        phraseSkips,
        separableParticles: profile.separableParticles || [],
        verbStem: profile.verbStem || null,
        wordStems: profile.wordStems || null,
        participleInfix: profile.participleInfix || '',
        singular: profile.singular,
        inflectionMatch: profile.inflectionMatch,
        prefixLength: profile.prefixLength,
        stemSlack: profile.stemSlack,
        dateFormat: profile.dateFormat || null,

        onlyRow: null,
        statuses: ['waiting'],                        // rows checked for glossary terms
        dateStatuses: ['waiting', 'current', 'fuzzy'], // rows checked for the date format
        dateSkipIfInOriginal: false, // true = don't flag a date that is also in the original
        gluedCheck: true,                              // false = no "written together" check
        gluedStatuses: ['waiting', 'current', 'fuzzy'], // rows checked for words written together
        gluedMinBrandLength: 3,  // shortest brand name from the original that is checked
        nameStatuses: ['waiting', 'current', 'fuzzy'],  // rows checked for project names; [] = off
        // Comments that mark the original as a project name.
        nameCommentPattern: /\b(plugin|theme)\s+name\s+of\s+the\s+(plugin|theme)\b/i,
        nameSaveTimeout: 10000,   // ms to wait until GlotPress has saved a project-name row
        ignorePhrases: [],
        excerptLength: 80,        // chars of the original shown in the bulk note
        openTimeout: 5000,
        buttonTimeout: 4000,
        pollStep: 200,
        dryRun: DryRun,
        logActions: false,
        logHighlight: false,
        highlightStep: 250,
        actionDelay: 2000,
        saveTimeout: 180000,      // ms to keep the spinner up while the bulk save runs
        bulkDialogTimeout: 60000, // ms to wait for the WordPress reject dialog after Apply
        ...options,
    };
}

// =============================================================================
// PHASE 1 — SCAN
// =============================================================================
function scanRows(cfg) {
    const statuses = cfg.statuses || ['waiting'];
    const dateStatuses = cfg.dateFormat ? (cfg.dateStatuses || statuses) : [];
    // The date check also covers CURRENT translations: after a waiting one is
    // rejected, the row shows the current translation, which may carry the same
    // wrong date. The glossary check stays limited to cfg.statuses.
    const gluedStatuses = cfg.gluedCheck ? (cfg.gluedStatuses || statuses) : [];
    const nameStatuses = cfg.nameStatuses || [];
    const allStatuses = [...new Set([...statuses, ...dateStatuses, ...gluedStatuses, ...nameStatuses])];
    const statusSelector = allStatuses.map((s) => `tr.preview.status-${s}`).join(', ');
    const statusOf = (row) => allStatuses.find((s) => row.classList.contains(`status-${s}`)) || '';
    const rows = [...document.querySelectorAll(statusSelector)];
    const report = [];
    const findings = [];
    let scanned = 0;

    for (const row of rows) {
        if (cfg.onlyRow && !(row.id || '').includes(cfg.onlyRow)) continue;

        // Project name? Decided before checkComments(), which may skip these rows.
        const status = statusOf(row);
        const isName = nameStatuses.includes(status) && isProjectNameRow(row, cfg);

        // Other rows that must not be translated (author, URI): skip.
        const comment = rowComment(row);
        if (!isName && comment && typeof checkComments === 'function'
            && checkComments(comment) === false) continue;

        // A project name must stay as it is, so no other check applies to it.
        const checkGlossary = !isName && statuses.includes(status);
        const checkDates = !isName && dateStatuses.includes(status);
        const checkGlued = !isName && gluedStatuses.includes(status);

        const original = row.querySelector('td.original');
        let glossaryWords = checkGlossary && original ? [...original.querySelectorAll(cfg.glossaryWordSelector)] : [];
        glossaryWords = dropProtected(glossaryWords, original, cfg);
        glossaryWords = dropPlaceholders(glossaryWords, original);
        glossaryWords = dropPhraseSkips(glossaryWords, original, cfg);
        glossaryWords = glossaryWords.filter((w) => expectedFor(w).length > 0);

        scanned++;
        const translation = readTranslation(row, cfg);
        // Every row is scanned now (for dates too), so the original cell may be
        // missing: never read textContent from null.
        const originalEl = original ? (original.querySelector('.original-text') || original) : null;
        // Same text as before (whitespace collapsed), plus a map from positions
        // in the raw cell text to positions in this text, for the markings.
        const collapsed = collapseWithMap((originalEl && originalEl.textContent) || '');
        const originalText = collapsed.text;

        // All kinds of problem end up in one list.
        const missing = [
            ...(isName ? findNameIssues(rawOriginal(row) || originalText, translation) : []),
            ...(glossaryWords.length ? unmetGlossary(glossaryWords, translation, cfg) : []),
            ...(checkDates ? findDateIssues(originalText, translation, cfg) : []),
            ...(checkGlued ? findGluedWords(originalText, translation, cfg) : []),
        ];

        if (missing.length === 0) {
            report.push({ row: row.id, status: 'ok' });
            continue;
        }

        const editor = getEditorFor(row);

        // Where the missing glossary words are in the original: exactly the
        // spans the check counted, so skipped ones ("log" in "Log in", inside
        // a {placeholder} or a brand name) are not marked.
        const missWords = new Set(missing.filter((m) => kindOf(m) === 'glossary').map((m) => normalize(m.word)));
        const originalMarks = originalEl
            ? glossaryWords
                .filter((w) => missWords.has(normalize(w.textContent)) && originalEl.contains(w))
                .map((w) => markRange(w, originalEl, collapsed))
                .filter(Boolean)
            : [];

        findings.push({
            rowId: row.id,
            row,
            original: originalText,
            originalMarks,
            translation,
            status,
            missing,
            translator: editor ? translatorName(editor, cfg) : '',
            handle: editor ? translatorHandle(editor, cfg) : '',
        });
        report.push({
            row: row.id,
            status: cfg.dryRun ? 'would-flag' : 'flagged',
            rowStatus: status,
            missing,
            translation,
        });
    }
    return { findings, report, scanned };
}

// Collapse whitespace like `.replace(/\s+/g, ' ').trim()`, and keep a map:
// map[i] = position in the collapsed text of raw position i.
function collapseWithMap(raw) {
    let out = '';
    const map = new Array(raw.length + 1);
    let prevSpace = true;   // true at the start: drops leading whitespace
    for (let i = 0; i < raw.length; i++) {
        map[i] = out.length;
        if (/\s/.test(raw[i])) {
            if (!prevSpace) { out += ' '; prevSpace = true; }
        } else {
            out += raw[i];
            prevSpace = false;
        }
    }
    map[raw.length] = out.length;
    if (out.endsWith(' ')) out = out.slice(0, -1);
    for (let i = 0; i < map.length; i++) if (map[i] > out.length) map[i] = out.length;
    return { text: out, map };
}

// [start, end] of a glossary-word span in the collapsed original text.
function markRange(span, root, collapsed) {
    try {
        const r = document.createRange();
        r.setStart(root, 0);
        r.setEndBefore(span);
        const rawStart = r.toString().length;
        const rawEnd = rawStart + (span.textContent || '').length;
        let s = collapsed.map[rawStart];
        let e = collapsed.map[rawEnd];
        while (s < e && collapsed.text[s] === ' ') s++;
        while (e > s && collapsed.text[e - 1] === ' ') e--;
        return e > s ? [s, e] : null;
    } catch (err) {
        return null;
    }
}

// The text with the given ranges wrapped in <mark>. Built from text nodes
// only (no innerHTML), so the original's text can never inject markup.
function markedText(text, ranges, title) {
    const frag = document.createDocumentFragment();
    const sorted = [...(ranges || [])].sort((a, b) => a[0] - b[0]);
    let pos = 0;
    for (const [s, e] of sorted) {
        if (s < pos) continue;   // overlapping: skip
        if (s > pos) frag.appendChild(document.createTextNode(text.slice(pos, s)));
        const m = document.createElement('mark');
        m.style.cssText = 'background:#f9d65c;color:#1d2327;padding:0 2px;border-radius:2px;font-weight:600;';
        m.textContent = text.slice(s, e);
        if (title) m.title = title;
        frag.appendChild(m);
        pos = e;
    }
    if (pos < text.length) frag.appendChild(document.createTextNode(text.slice(pos)));
    return frag;
}

// =============================================================================
// PHASE 2a — REVIEW MODAL
// Resolves with { action, ids, note } or null.
// =============================================================================
function showReviewModal(findings, scanned, cfg) {
    return new Promise((resolve) => {
        const el = (tag, style, text) => {
            const n = document.createElement(tag);
            if (style) n.style.cssText = style;
            if (text != null) n.textContent = text;
            return n;
        };

        const selected = new Set(findings.map((f) => f.rowId));
        let noteEdited = false;

        // --- frame ---
        // Almost full screen: the width follows the screen (a small margin on
        // all sides), so long translations fit without being cut off.
        const overlay = el('div', 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:100000;display:flex;align-items:center;justify-content:center;padding:1vh 1vw;box-sizing:border-box;font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;');
        const box = el('div', 'background:#fff;color:#1d2327;width:100%;height:100%;display:flex;flex-direction:column;border-radius:6px;box-shadow:0 10px 40px rgba(0,0,0,.3);');
        overlay.appendChild(box);

        const header = el('div', 'padding:14px 18px;border-bottom:1px solid #dcdcde;');
        header.appendChild(el('h2', 'margin:0 0 4px;font-size:17px;', __('Glossary check: problems found')));
        const summary = el('div', 'color:#50575e;');
        header.appendChild(summary);
        box.appendChild(header);

        // --- toolbar: select all + translator filter ---
        const toolbar = el('div', 'padding:8px 18px;display:flex;gap:16px;align-items:center;border-bottom:1px solid #f0f0f1;');
        const allLabel = el('label', 'display:flex;gap:6px;align-items:center;cursor:pointer;');
        const allBox = el('input');
        allBox.type = 'checkbox';
        allBox.checked = true;
        allLabel.append(allBox, document.createTextNode(__('Select all')));
        toolbar.appendChild(allLabel);

        const translators = [...new Set(findings.map((f) => f.translator || ''))];
        let filterSel = null;
        if (translators.length > 1) {
            const fl = el('label', 'display:flex;gap:6px;align-items:center;');
            fl.appendChild(document.createTextNode(__('Translator') + ':'));
            filterSel = el('select');
            filterSel.appendChild(new Option(__('All'), '*'));
            translators.forEach((n) => filterSel.appendChild(new Option(n || __('(unknown)'), n)));
            fl.appendChild(filterSel);
            toolbar.appendChild(fl);
            toolbar.appendChild(el('span', 'color:#8c8f94;', __('Tip: one batch per translator keeps each mail personal.')));
        }
        box.appendChild(toolbar);

        // --- findings table ---
        const scroll = el('div', 'overflow:auto;flex:1 1 auto;min-height:120px;padding:0 18px;');
        // Fixed layout with set column widths: the text columns share the room
        // and long text wraps instead of widening the table.
        const table = el('table', 'width:100%;border-collapse:collapse;table-layout:fixed;');
        const colgroup = el('colgroup');
        ['32px', '31%', '35%', '22%', '12%'].forEach((w) => {
            const col = el('col');
            col.style.width = w;
            colgroup.appendChild(col);
        });
        table.appendChild(colgroup);
        const thead = el('thead');
        const hr = el('tr', 'text-align:left;position:sticky;top:0;background:#fff;z-index:1;');
        ['', __('Original'), __('Translation'), __('Problem(s)'), __('Translator')]
            .forEach((h) => hr.appendChild(el('th', 'padding:8px 6px;border-bottom:2px solid #dcdcde;', h)));
        thead.appendChild(hr);
        table.appendChild(thead);
        const tbody = el('tbody');
        table.appendChild(tbody);
        scroll.appendChild(table);
        box.appendChild(scroll);

        const boxes = new Map();
        const trs = new Map();
        for (const f of findings) {
            const tr = el('tr', 'border-bottom:1px solid #f0f0f1;vertical-align:top;');
            const c0 = el('td', 'padding:6px;');
            const cb = el('input');
            cb.type = 'checkbox';
            cb.checked = true;
            cb.addEventListener('change', () => {
                cb.checked ? selected.add(f.rowId) : selected.delete(f.rowId);
                refresh();
            });
            c0.appendChild(cb);
            boxes.set(f.rowId, cb);

            // The full text, wrapped: nothing is cut off any more.
            const wrap = 'white-space:pre-wrap;overflow-wrap:anywhere;';
            // Missing glossary words are marked in yellow.
            const orig = el('td', 'padding:6px;cursor:pointer;color:#2271b1;' + wrap);
            orig.appendChild(markedText(f.original, f.originalMarks, __('Glossary word not translated as in the glossary')));
            orig.title = __('Show this row in the table');
            orig.addEventListener('click', () => flashRow(f.row));

            // Show the status when it isn't "waiting": rejecting a CURRENT
            // translation removes the approved text, so that should be visible.
            const tr2 = el('td', 'padding:6px;' + wrap, f.translation
                + (f.status && f.status !== 'waiting' ? ` [${f.status}]` : ''));
            const miss = el('td', 'padding:6px;white-space:pre-line;overflow-wrap:anywhere;', f.missing.map(formatMissingLine).join('\n'));
            // Project name: show the remark that will be sent below the problem.
            if (isNameFinding(f)) miss.appendChild(el('div', 'margin-top:4px;color:#b32d2e;font-weight:600;', cfg.nameWarningText));
            const who = el('td', 'padding:6px;color:#50575e;overflow-wrap:anywhere;',
                [f.translator, f.handle ? `@${f.handle}` : ''].filter(Boolean).join('\n') || '—');
            who.style.whiteSpace = 'pre-line';

            tr.append(c0, orig, tr2, miss, who);
            tbody.appendChild(tr);
            trs.set(f.rowId, tr);
        }

        // --- editable note ---
        const noteWrap = el('div', 'padding:10px 18px;border-top:1px solid #dcdcde;');
        const noteHead = el('div', 'display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;');
        noteHead.appendChild(el('strong', '', __('Note for the bulk request (you can edit it)')));
        const regen = el('a', 'cursor:pointer;color:#2271b1;', __('Regenerate'));
        regen.addEventListener('click', () => { noteEdited = false; refresh(); });
        noteHead.appendChild(regen);
        noteWrap.appendChild(noteHead);
        // Project names get their own remark, so it is shown apart from the note.
        const nameRemark = el('div', 'margin-bottom:6px;color:#b32d2e;');
        noteWrap.appendChild(nameRemark);
        const note = el('textarea', 'width:100%;height:130px;font:12px/1.4 monospace;box-sizing:border-box;');
        note.addEventListener('input', () => { noteEdited = true; });
        noteWrap.appendChild(note);
        box.appendChild(noteWrap);

        // --- buttons ---
        const footer = el('div', 'padding:12px 18px;border-top:1px solid #dcdcde;display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;');
        box.appendChild(footer);
        const btnBase = 'padding:6px 12px;border-radius:3px;cursor:pointer;font-size:13px;border:1px solid #2271b1;';
        const button = (label, kind, onClick) => {
            const styles = {
                primary: 'background:#2271b1;color:#fff;',
                secondary: 'background:#f6f7f7;color:#2271b1;',
                danger: 'background:#fff;color:#b32d2e;border-color:#b32d2e;',
            };
            const b = el('button', btnBase + styles[kind], label);
            b.type = 'button';
            b.addEventListener('click', onClick);
            footer.appendChild(b);
            return b;
        };

        const finish = (action) => {
            document.removeEventListener('keydown', onKey, true);
            overlay.remove();
            resolve({ action, ids: [...selected], note: note.value });
        };
        const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); finish('cancel'); } };
        document.addEventListener('keydown', onKey, true);

        const actionButtons = [];
        if (cfg.dryRun) {
            button(__('Copy note'), 'secondary', async () => {
                await copyToClipboard(note.value);
                notify('info', __('Note copied to clipboard'));
            });
            button(__('Close'), 'primary', () => finish('close'));
        } else {
            button(__('Cancel'), 'secondary', () => finish('cancel'));
            actionButtons.push(button(__('Reject without comment'), 'danger', () => finish('bulk-reject-no-comment')));
            actionButtons.push(button(__('Bulk reject: prepare, I save myself'), 'secondary', () => finish('bulk-prepare')));
            actionButtons.push(button(__('Bulk reject: save now'), 'primary', () => finish('bulk-send')));
        }

        // --- live state ---
        function visibleFindings() {
            const who = filterSel ? filterSel.value : '*';
            return findings.filter((f) => who === '*' || (f.translator || '') === who);
        }
        function refresh() {
            const vis = new Set(visibleFindings().map((f) => f.rowId));
            for (const f of findings) {
                trs.get(f.rowId).style.display = vis.has(f.rowId) ? '' : 'none';
                // rows hidden by the filter are never part of the batch
                if (!vis.has(f.rowId)) { selected.delete(f.rowId); boxes.get(f.rowId).checked = false; }
            }
            const chosen = findings.filter((f) => selected.has(f.rowId));
            const names = chosen.filter(isNameFinding);
            allBox.checked = chosen.length > 0 && chosen.length === vis.size;
            nameRemark.style.display = names.length ? '' : 'none';
            nameRemark.textContent = `${qaSprintf(__('Remark for %s project name(s):'), names.length)} ${cfg.nameWarningText}`;
            summary.textContent = qaSprintf(__('%1$s of %2$s checked rows have problems — %3$s selected'),
                findings.length, scanned, chosen.length)
                + (names.length ? ` — ${qaSprintf(__('%s project name(s): changes requested one by one, not in the note below'), names.length)}` : '')
                + (cfg.dryRun ? ` — ${__('DRY RUN: nothing will be changed')}` : '');
            if (!noteEdited) note.value = formatBulkMessage(chosen.filter((f) => !isNameFinding(f)), cfg);
            actionButtons.forEach((b) => { b.disabled = chosen.length === 0; b.style.opacity = chosen.length ? '1' : '.5'; });
        }

        allBox.addEventListener('change', () => {
            for (const f of visibleFindings()) {
                boxes.get(f.rowId).checked = allBox.checked;
                allBox.checked ? selected.add(f.rowId) : selected.delete(f.rowId);
            }
            refresh();
        });
        if (filterSel) filterSel.addEventListener('change', () => {
            visibleFindings().forEach((f) => { selected.add(f.rowId); boxes.get(f.rowId).checked = true; });
            refresh();
        });

        refresh();
        document.body.appendChild(overlay);
    });
}

function flashRow(row) {
    if (!row) return;
    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const old = row.style.outline;
    row.style.outline = '3px solid #dba617';
    setTimeout(() => { row.style.outline = old; }, 2000);
}

// =============================================================================
// PHASE 2b — BULK: tick rows, choose "Reject", Apply, paste note, (save)
// =============================================================================
// Wrapper: the spinner is shown from the moment the choice is made until the
// whole bulk action is done (or handed back to the user). Messages are shown
// only after the spinner is gone, so the two never overlap.
async function bulkChangesRequested(items, noteText, autoSubmit, cfg, byId) {
    const spinner = startSpinner(autoSubmit
        ? __('Rejecting the selected rows, please wait…')
        : __('Preparing the bulk reject, please wait…'));
    let result;
    try {
        result = await bulkRun(items, noteText, autoSubmit, cfg, byId, spinner);
    } catch (err) {
        result = ['warning', String(err && err.message || err)];
    } finally {
        spinner.stop();
    }
    if (result && result.focus) {
        result.focus.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (typeof result.focus.focus === 'function') result.focus.focus();
    }
    if (result) notify(result[0], result[1]);
}

async function bulkRun(items, noteText, autoSubmit, cfg, byId, spinner) {
    const setStatus = (status) => items.forEach((it) => { byId.get(it.rowId).status = status; });

    // 1. Tick exactly the chosen rows in the translations table.
    document.querySelectorAll(`tr.preview ${cfg.rowCheckboxSelector}`)
        .forEach((cb) => { if (cb.checked) cb.click(); });

    let ticked = 0;
    for (const it of items) {
        const cb = it.row.querySelector(cfg.rowCheckboxSelector);
        if (cb) {
            if (!cb.checked) cb.click();
            ticked++;
        } else {
            byId.get(it.rowId).status = 'no-row-checkbox';
        }
        highlightMissing(it.row, it.missing, cfg);
    }
    if (ticked === 0) {
        await copyToClipboard(noteText);
        return ['warning', __('Could not tick the rows in the table. The note is on your clipboard.')];
    }

    // Always keep a copy of the note on the clipboard, as a safety net.
    await copyToClipboard(noteText);

    // 2. Pick the bulk toolbar and choose "Reject" in the dropdown.
    const form = pickBulkForm(cfg);
    const select = form && form.querySelector(cfg.bulkActionSelector);
    const option = select && ([...select.options].find((o) => cfg.bulkActionValues.includes(o.value))
        || [...select.options].find((o) => cfg.bulkActionLabel.test(o.textContent)));

    if (!option) {
        setStatus('bulk-option-missing');
        return Object.assign(['warning', __('The rows are ticked, but the bulk "Reject" option was not found. The note is on your clipboard: choose Reject, click Apply and paste it.')], { focus: form });
    }
    select.value = option.value;
    select.dispatchEvent(new Event('change', { bubbles: true }));

    // 3. Click "Apply" — that opens the feedback text box.
    const apply = [...form.querySelectorAll(cfg.bulkApplySelector)]
        .find((b) => b !== select && !isOwnButton(b) && cfg.bulkApplyLabel.test(b.value || b.textContent || ''));
    if (!apply) {
        setStatus('bulk-apply-missing');
        return Object.assign(['warning', __('Rows ticked and "Reject" chosen, but the Apply button was not found. Click Apply yourself; the note is on your clipboard.')], { focus: form });
    }
    if (cfg.logActions) console.log('[glossaryQA] BULK APPLY', items.map((i) => i.rowId));
    apply.click();

    // 4. Wait for the text box that Apply opened (a visible textarea that is not
    //    inside a row editor), tick the glossary reason if offered, paste.
    const comment = await waitForEl(() =>
        [...document.querySelectorAll(cfg.bulkCommentSelector)].find((ta) =>
            ta.getClientRects().length > 0 && !ta.closest('tr.editor, .editor')),
        cfg.bulkDialogTimeout, 200);

    if (!comment) {
        setStatus('bulk-textbox-missing');
        return ['warning', __('Apply was clicked, but the text box did not appear. Paste the note yourself; it is on your clipboard.')];
    }

    // Reason checkbox(es): glossary and/or style (date format), depending on
    // what was found. They may sit anywhere in the dialog: search upwards too.
    for (const sel of reasonSelectors(items.flatMap((it) => it.missing), cfg, true)) {
        const reason = findUpwards(comment, (scope) =>
            [...scope.querySelectorAll(sel)].find((r) => !r.closest('tr.editor, .editor')));
        if (reason && !reason.checked) reason.click();
    }

    comment.value = noteText;
    comment.dispatchEvent(new Event('input', { bubbles: true }));
    comment.dispatchEvent(new Event('change', { bubbles: true }));

    // 5. Save, or leave it for the user.
    //    Dialog buttons often live in a button bar OUTSIDE the form that holds
    //    the textarea, so walk up from the textarea until a matching visible
    //    button turns up (never the Apply button, never inside a row editor).
    const isSave = (b) => b !== apply
        && !isOwnButton(b)
        && b.getClientRects().length > 0
        && !b.closest('tr.editor, .editor')
        && !b.disabled
        && cfg.bulkSaveLabel.test(buttonLabel(b))
        && !cfg.bulkApplyLabel.test(buttonLabel(b));
    // The nearest group of visible buttons around the text box.
    const nearButtons = () => findUpwards(comment, (scope) => {
        const list = [...scope.querySelectorAll('button, input[type="submit"], input[type="button"], a.button')]
            .filter((b) => b.getClientRects().length > 0 && b !== apply && !isOwnButton(b) && !b.closest('tr.editor, .editor'));
        return list.length ? list : null;
    }) || [];
    // One poll that tries both: a button with a known label, or — fallback —
    // the only non-cancel button next to the text box, whatever its label.
    const findSave = () => {
        const byLabel = findUpwards(comment, (scope) =>
            [...scope.querySelectorAll(cfg.bulkSaveSelector)].find(isSave));
        if (byLabel) return byLabel;
        const candidates = nearButtons().filter((b) => !cfg.bulkCancelLabel.test(buttonLabel(b)) && !b.disabled);
        return candidates.length === 1 ? candidates[0] : null;
    };
    const save = await waitForEl(findSave, cfg.buttonTimeout, 100);
    const near = save ? [] : nearButtons();

    const describe = (b) => `"${buttonLabel(b)}" <${b.tagName.toLowerCase()}`
        + (b.id ? ` id="${b.id}"` : '') + (b.className ? ` class="${b.className}"` : '') + '>';
    if (save) {
        if (cfg.logActions) console.log('[glossaryQA] save button:', describe(save));
    } else if (autoSubmit) {
        // Plain text, so it is readable without expanding anything.
        console.warn('[glossaryQA] save button not found. Visible buttons near the text box:\n'
            + (near.length ? near.map(describe).join('\n') : '(none)'));
    }

    if (autoSubmit && save) {
        setStatus('bulk-rejected-with-note');
        if (cfg.logActions) console.log('[glossaryQA] BULK SAVE', items.map((i) => i.rowId));

        // Saving can take a while on translate.wordpress.org. Show the spinner
        // until the text box is gone (dialog closed) or the page reloads — a
        // reload ends this script and removes the spinner by itself.
        spinner.update(__('Saving the bulk reject, please wait…'));
        save.click();
        const closed = await waitFor(
            () => !comment.isConnected || comment.getClientRects().length === 0,
            cfg.saveTimeout, 500);

        if (closed) {
            return ['info', __('Glossary check is ready: the selected rows were rejected with the note.')];
        }
        setStatus('bulk-save-slow');
        return ['warning', __('Saving is taking longer than expected. Check the page before running the check again.')];
    }

    setStatus('bulk-prepared');
    return Object.assign([autoSubmit ? 'warning' : 'info', autoSubmit
        ? __('The note is filled in, but the save button was not found. Please click it yourself.')
        : __('Everything is ready: check the ticked rows and the note, then click save yourself.')], { focus: comment });
}

// =============================================================================
// PHASE 2d — REJECT WITHOUT COMMENT
// Ticks the given rows, sets the bulk action to "Reject" and posts the bulk form
// directly. The native submit skips the page's submit handlers, so the feedback
// dialog never opens and no comment is sent. GlotPress normally fills the row
// ids in one of those handlers, so we fill them ourselves. The page reloads.
// =============================================================================
async function rejectWithoutComment(rows, cfg, byId) {
    const setStatus = (status) => {
        if (!byId) return;
        rows.forEach((r) => { const e = byId.get(r.id); if (e) e.status = status; });
    };
    const ids = rows.map(rowKey).filter(Boolean);
    if (ids.length === 0) {
        notify('info', __('No rows selected, nothing was changed'));
        return false;
    }

    const form = pickBulkForm(cfg);
    const select = form && form.querySelector(cfg.bulkActionSelector);
    const option = select && ([...select.options].find((o) => cfg.bulkActionValues.includes(o.value))
        || [...select.options].find((o) => cfg.bulkActionLabel.test(o.textContent)));
    if (!option) {
        setStatus('bulk-option-missing');
        notify('warning', __('The bulk "Reject" option was not found, nothing was changed.'));
        return false;
    }

    // Tick exactly these rows in the table, so what you see matches what is sent.
    document.querySelectorAll(`tr.preview ${cfg.rowCheckboxSelector}`)
        .forEach((cb) => { if (cb.checked) cb.click(); });
    rows.forEach((r) => {
        const cb = r.querySelector(cfg.rowCheckboxSelector);
        if (cb && !cb.checked) cb.click();
    });

    select.value = option.value;

    let field = form.querySelector(`[name="${cfg.bulkRowIdsName}"]`);
    if (!field) {
        field = document.createElement('input');
        field.type = 'hidden';
        field.name = cfg.bulkRowIdsName;
        form.appendChild(field);
    }
    field.value = ids.join(',');

    if (cfg.logActions) console.log('[glossaryQA] BULK REJECT WITHOUT COMMENT', ids);
    setStatus('bulk-rejected-no-comment');
    startSpinner(qaSprintf(__('Rejecting %s row(s) without comment, please wait…'), ids.length));
    HTMLFormElement.prototype.submit.call(form);   // the page reloads; that ends the script
    return true;
}

// GlotPress row id ("33706261-158682287") as the bulk form expects it.
function rowKey(row) {
    return row.getAttribute('row') || (row.id || '').replace(/^preview-/, '');
}

// Show a waiting spinner. Uses the addon's spinner when available, otherwise a
// small overlay of our own. Returns { stop() }.
function startSpinner(message) {
    if (typeof showTranslationSpinner === 'function' && typeof hideTranslationSpinner === 'function') {
        let on = true;
        showTranslationSpinner(message);
        return {
            update: (msg) => { if (on) { hideTranslationSpinner(); showTranslationSpinner(msg); } },
            stop: () => { if (on) { on = false; hideTranslationSpinner(); } },
        };
    }
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(255,255,255,.6);z-index:100001;'
        + 'display:flex;align-items:center;justify-content:center;font:14px sans-serif;';
    const box = document.createElement('div');
    box.style.cssText = 'display:flex;gap:10px;align-items:center;background:#fff;padding:14px 18px;'
        + 'border-radius:6px;box-shadow:0 4px 20px rgba(0,0,0,.2);';
    const wheel = document.createElement('div');
    wheel.style.cssText = 'width:18px;height:18px;border:3px solid #dcdcde;border-top-color:#2271b1;'
        + 'border-radius:50%;';
    wheel.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(360deg)' }], { duration: 800, iterations: Infinity });
    const label = document.createTextNode(message);
    box.append(wheel, label);
    ov.appendChild(box);
    document.body.appendChild(ov);
    return { update: (msg) => { label.textContent = msg; }, stop: () => ov.remove() };
}

// Buttons this script adds itself ("Reject without comment"). They must never
// be mistaken for GlotPress's Apply or the dialog's save button: that clicked
// our own button during "Bulk reject: save now" and hung behind the spinner.
var OWN_BUTTON_CLASS = 'gqa-reject-no-comment';
function isOwnButton(b) {
    return !!(b && b.closest && b.closest('.' + OWN_BUTTON_CLASS));
}

// Visible text of a button-like element (value for <input>, text otherwise).
function buttonLabel(b) {
    return String(b.value || b.textContent || b.getAttribute('aria-label') || b.title || '').trim();
}

// Run `finder(scope)` on the element's ancestors, nearest first, and return
// the first truthy result. Stops at <body>.
function findUpwards(el, finder) {
    for (let scope = el.parentElement; scope && scope !== document.documentElement; scope = scope.parentElement) {
        const hit = finder(scope);
        if (hit) return hit;
        if (scope === document.body) break;
    }
    return null;
}

// The bulk toolbar(s). GlotPress can render one above and one below the table.
function pickBulkForm(cfg) {
    const forms = [...document.querySelectorAll(cfg.bulkFormSelector)]
        .filter((f) => !f.closest('tr.editor, .editor'));
    const visible = forms.filter((f) => f.getClientRects().length > 0);
    const pool = visible.length ? visible : forms;
    return cfg.bulkPreferBottom ? pool[pool.length - 1] : pool[0];
}

// Find an element of the bulk feedback form: first inside the toolbar, then
// anywhere on the page (a modal), but never inside a row editor.
function findBulkEl(selector, form, mustBeVisible) {
    const ok = (el) => !el.closest('tr.editor, .editor') && (!mustBeVisible || el.getClientRects().length > 0);
    const inForm = form ? [...form.querySelectorAll(selector)].find(ok) : null;
    return inForm || [...document.querySelectorAll(selector)].find(ok) || null;
}

async function copyToClipboard(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch (e) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;left:-9999px;';
        document.body.appendChild(ta);
        ta.select();
        let ok = false;
        try { ok = document.execCommand('copy'); } catch (e2) { /* ignore */ }
        ta.remove();
        return ok;
    }
}

// =============================================================================
// PHASE 2c — PER ROW (the original behaviour)
// =============================================================================
// Changes requested for every project-name row, one by one. Waits until GlotPress
// has replaced the row, so a page reload by a following bulk save can't cut off
// the request. Returns the rows that failed or could not be confirmed.
async function requestChangesForNames(names, cfg, byId) {
    const failed = [];
    for (const item of names) {
        const entry = byId.get(item.rowId);
        await processRow(item, cfg, entry);
        if (entry.status === 'changes-requested') {
            const saved = await waitFor(
                () => !item.row.isConnected || !item.row.classList.contains(`status-${item.status}`),
                cfg.nameSaveTimeout, 200);
            if (!saved) entry.status = 'changes-requested-unconfirmed';
        }
        if (entry.status !== 'changes-requested') {
            failed.push(item);
            console.warn('[glossaryQA] project name:', item.rowId, entry.status, entry.error || '');
        }
    }
    return failed;
}

async function processRow(item, cfg, entry) {
    const { row, missing: missingInfo } = item;
    try {
        const editor = await openEditor(row, cfg);
        if (!editor) {
            entry.status = 'editor-not-active';
            closeEditor(row, cfg);
            return;
        }

        // A project name is always "changes requested", never rejected.
        if (cfg.action === 'reject' && !isNameFinding(item)) {
            activateMetaTab(editor, row, cfg);
            const rej = await waitForEl(() => visibleEl(editor.querySelector(cfg.rejectSelector)), cfg.buttonTimeout);
            if (rej) {
                highlightMissing(row, missingInfo, cfg);
                rej.click();
                entry.status = 'rejected';
            } else {
                entry.status = 'reject-button-missing';
                closeEditor(row, cfg);
            }
            await wait(cfg.actionDelay);
            return;
        }

        if (cfg.logActions) console.log('[glossaryQA] START', row.id, '|', missingInfo.map((m) => m.word).join(', '));
        activateMetaTab(editor, row, cfg);
        const reasonSels = reasonSelectors(missingInfo, cfg, false);
        const firstReason = await waitForEl(
            () => reasonSels.map((sel) => editor.querySelector(sel)).find(Boolean)
                || (isNameFinding(item) && editor.querySelector(cfg.standardTextSelector)), cfg.buttonTimeout);
        if (!firstReason) {
            entry.status = 'feedback-form-not-ready';
            closeEditor(row, cfg);
            return;
        }

        await wait(cfg.pollStep);
        activateMetaTab(editor, row, cfg);
        // Single tick per reason; the native change does the rest.
        for (const sel of reasonSels) {
            const cb = editor.querySelector(sel);
            if (cb && !cb.checked) cb.click();
        }

        const tb = editor.querySelector(cfg.standardTextSelector);
        if (tb) {
            tb.value = formatRowMessage(missingInfo, translatorHandle(editor, cfg), translatorName(editor, cfg), cfg);
            tb.dispatchEvent(new Event('input', { bubbles: true }));
            tb.dispatchEvent(new Event('change', { bubbles: true }));
        }

        const btn = await waitForEl(() => visibleEl(editor.querySelector(cfg.changesRequestedSelector)), cfg.buttonTimeout);
        if (btn) {
            highlightMissing(row, missingInfo, cfg);
            if (cfg.logActions) console.log('[glossaryQA] CLICK', row.id, '| nonce:', btn.getAttribute('data-nonce'));
            try { btn.click(); } catch (clickErr) {
                if (cfg.logActions) console.warn('[glossaryQA] click threw', row.id, clickErr && clickErr.message);
            }
            entry.status = 'changes-requested';
            for (let i = 0; i < 6; i++) {
                await wait(cfg.highlightStep);
                highlightMissing(row, missingInfo, cfg);
            }
        } else {
            entry.status = 'changesrequested-not-shown';
            closeEditor(row, cfg);
        }
        await wait(cfg.actionDelay);
    } catch (err) {
        entry.status = 'action-error';
        entry.error = String(err && err.message || err);
    }
}

// =============================================================================
// MESSAGES
// =============================================================================
// The kinds of problem, in the order they appear in a note. Glossary problems
// have no `kind` field (they come from unmetGlossary).
var PROBLEM_KINDS = ['name', 'glossary', 'date', 'glued'];
function kindOf(m) { return m.kind || 'glossary'; }
function isNameFinding(item) { return item.missing.some((m) => kindOf(m) === 'name'); }
function kindWarning(kind, cfg) {
    // The glossary warning gets the hint line under it (if set).
    const glossary = [cfg.warningText, cfg.glossaryHintText].filter(Boolean).join('\n');
    return { name: cfg.nameWarningText, glossary, date: cfg.dateWarningText, glued: cfg.gluedWarningText }[kind];
}
function kindLabel(kind) {
    if (kind === 'name') return __('project name');
    if (kind === 'date') return __('date format');
    if (kind === 'glued') return __('written together');
    return '';
}

function formatMissingLine(m) {
    const exp = (m.expected || []).join(', ');
    const label = kindLabel(kindOf(m));
    if (label) return `• ${m.word} → ${exp} (${label})`;
    const count = m.needed > 1 ? ` (${m.found}/${m.needed})` : '';
    return exp ? `• ${m.word} → ${exp}${count}` : `• ${m.word}${count}`;
}

// "@handle" — a wordpress.org mention, so the translator gets a mail even
// without opt-in. Only a real handle is mentioned: "@Display Name" could match
// someone else's username and mail the wrong person, so no handle = no mention.
function mention(handle) {
    return handle ? `@${handle}` : '';
}

// Note for a single row (per-row mode).
function formatRowMessage(missing, handle, name, cfg) {
    const who = mention(handle);
    const greeting = who ? [qaSprintf(__('Hi %s,'), who)] : [];
    const out = [...greeting];
    for (const kind of PROBLEM_KINDS) {
        const list = missing.filter((m) => kindOf(m) === kind);
        if (list.length) out.push(kindWarning(kind, cfg), ...list.map(formatMissingLine));
    }
    return out.join('\n');
}

// The opening line(s) of a note: one per kind of problem that occurs.
function warningLines(missing, cfg) {
    return PROBLEM_KINDS
        .filter((kind) => missing.some((m) => kindOf(m) === kind))
        .map((kind) => kindWarning(kind, cfg));
}

// One combined note for a batch. Each string gets a short quote of the original
// so the translator can find it. With several translators the entries are
// grouped per translator; with one, the note opens with a personal greeting.
function formatBulkMessage(items, cfg) {
    if (!items.length) return '';
    const groups = new Map();
    for (const it of items) {
        const k = mention(it.handle);   // "@handle" (or '' if unknown)
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(it);
    }
    const single = groups.size === 1;
    const out = [];
    const onlyWho = [...groups.keys()][0];
    if (single && onlyWho) out.push(qaSprintf(__('Hi %s,'), onlyWho));
    out.push(...warningLines(items.flatMap((it) => it.missing), cfg));

    for (const [who, list] of groups) {
        if (!single) out.push('', `— ${who || '?'} —`);
        for (const it of list) {
            out.push('', `"${excerpt(it.original, cfg.excerptLength)}"`);
            it.missing.forEach((m) => out.push(formatMissingLine(m)));
        }
    }
    return out.join('\n');
}

function excerpt(s, n) {
    s = (s || '').replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
}

// =============================================================================
// MATCHING ENGINE (unchanged)
// =============================================================================
// The translators' comment in the row's editor, or ''. The editor is in the page
// even when it is closed, so nothing has to be opened. The editor's id has no
// "preview-" in it, unlike row.id.
function rowComment(row) {
    const editor = getEditorFor(row);
    const el = editor && (editor.querySelector('.source-details__comment p')
        || editor.querySelector('.source-details__comment'));
    return el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '';
}

// The untouched original from the row's editor, or '' if it isn't there.
function rawOriginal(row) {
    const editor = getEditorFor(row);
    const el = editor && editor.querySelector('span.original-raw');
    return el ? el.textContent || '' : '';
}

// Is the original a project name, according to its comment? True for comments
// that contain cfg.nameCommentPattern (any capitals), and for every comment with
// "name" in it that the addon's checkComments() marks as not to be translated.
function isProjectNameRow(row, cfg) {
    const comment = rowComment(row);
    if (!comment) return false;
    if (cfg.nameCommentPattern && cfg.nameCommentPattern.test(comment)) return true;
    return /\bname\b/i.test(comment)
        && typeof checkComments === 'function' && checkComments(comment) === false;
}

// A project name must be identical to the original, capitals included. Only
// differences in whitespace are ignored. Same shape as the other problems.
function findNameIssues(originalText, translation) {
    const clean = (t) => (t || '').normalize('NFC').replace(/\s+/g, ' ').trim();
    const original = clean(originalText);
    const translated = clean(translation);
    if (!original || !translated || original === translated) return [];
    return [{ kind: 'name', word: translated, expected: [original], needed: 1, found: 0 }];
}

// Dates in a format that is wrong for the locale (cfg.dateFormat). Returned in
// the same shape as a missing glossary term, with kind 'date', so they flow
// through the list, the note and the bulk action unchanged. A date copied from
// the original is flagged too (changelogs): set cfg.dateSkipIfInOriginal = true
// to leave those alone instead.
function findDateIssues(originalText, translation, cfg) {
    const rule = cfg.dateFormat;
    if (!rule || !translation) return [];
    const out = [];
    const seen = new Set();
    for (const m of translation.matchAll(rule.wrong)) {
        const text = m[0];
        if (seen.has(text)) continue;
        if (cfg.dateSkipIfInOriginal && (originalText || '').includes(text)) continue;
        const suggestion = rule.suggest(m);
        if (!suggestion) continue;
        seen.add(text);
        out.push({ kind: 'date', word: text, expected: [suggestion], needed: 1, found: 0 });
    }
    return out;
}

// Words written together by mistake. Two signals:
//  A. a brand/product name from the original glued to other letters:
//     "kanSUBRE" (SUBRE), "WooCommerceProductabonnement" (WooCommerce).
//     A brand is an original word with a capital after its first letter
//     (WooCommerce, SUBRE, iPhone), or a word from the addon's ignore list.
//     Hyphens separate words, so "WooCommerce-product" is fine; a plural
//     "s" right after the brand ("SUBREs") is allowed too.
//  B. a lowercase letter directly followed by a capital ("kanSUBRE") in a
//     word that doesn't occur in the original or the ignore list.
// Returned in the same shape as the other problems, with kind 'glued' and a
// suggested split ("kan SUBRE").
function findGluedWords(originalText, translation, cfg) {
    if (!translation) return [];
    const split = (t) => (t || '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const known = new Set(split(originalText));
    const ignoreWords = (cfg.ignorePhrases || []).flatMap((p) => split(p));
    ignoreWords.forEach((w) => known.add(w));

    const isBrand = (w) => w.length >= cfg.gluedMinBrandLength && /\p{Lu}/u.test(w.slice(1));
    const brands = [...new Set([...known].filter(isBrand))]
        .sort((a, b) => b.length - a.length);   // longest first: "WooCommerce" before "Commerce"

    const out = [];
    const seen = new Set();
    for (const tok of split(translation)) {
        if (seen.has(tok) || known.has(tok)) continue;

        let suggestion = null;
        const brand = brands.find((b) => tok.includes(b) && tok !== b && tok !== `${b}s`);
        if (brand) {
            suggestion = tok.split(brand).join(` ${brand} `).replace(/\s+/g, ' ').trim();
        } else if (/\p{Ll}\p{Lu}/u.test(tok)) {
            suggestion = tok.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2');
        }
        if (!suggestion || suggestion === tok) continue;

        seen.add(tok);
        out.push({ kind: 'glued', word: tok, expected: [`${suggestion}?`], needed: 1, found: 0 });
    }
    return out;
}

// Feedback-reason checkboxes to tick for a set of problems.
function reasonSelectors(missing, cfg, bulk) {
    const sel = {
        name: cfg.nameReasonSelector,
        glossary: bulk ? cfg.bulkReasonSelector : cfg.glossaryCheckboxSelector,
        date: cfg.dateReasonSelector,
        glued: cfg.gluedReasonSelector,
    };
    return PROBLEM_KINDS
        .filter((kind) => missing.some((m) => kindOf(m) === kind))
        .map((kind) => sel[kind]);
}

function readTranslation(row, cfg) {
    const cell = row.querySelector('td.translation');
    if (!cell) return '';
    const parts = [...cell.querySelectorAll(cfg.translationTextSelector)];
    return (parts.length ? parts : [cell])
        .map((n) => textWithoutLocalLabel(n, cfg)).join(' ').trim();
}

// Text of an element without the addon's "Local" label (cfg.localLabels) at the
// end. The label is only dropped when it is a separate piece of text that is
// not preceded by a space on the same line, so a translation that really is
// "Lokaal", or ends in " Lokaal", stays complete.
function textWithoutLocalLabel(root, cfg) {
    const pieces = [];
    const collect = (node) => {
        if (node.nodeType === 3) pieces.push(node.nodeValue || '');
        else[...node.childNodes].forEach(collect);
    };
    collect(root);
    while (pieces.length && !pieces[pieces.length - 1].trim()) pieces.pop();

    const last = pieces[pieces.length - 1] || '';
    const before = pieces.slice(0, -1).join('');
    if (before.trim() && (cfg.localLabels || []).includes(last.trim())) {
        const gap = (before + last.match(/^\s*/)[0]).match(/\s*$/)[0];
        if (!gap || gap.includes('\n')) return before;
    }
    return pieces.join('');
}

// Returns the glossary translations of a glossary-word span. Empty, unparseable
// or placeholder ("-", "?") translations count as "no translation" -> [].
function expectedFor(wordSpan) {
    let list;
    try {
        list = JSON.parse(wordSpan.dataset.translations || '[]');
    } catch (e) {
        return [];
    }
    if (!Array.isArray(list)) return [];
    return list
        .map((e) => String((e && e.translation) || '').trim())
        .filter((x) => x && !/^[-–—_?.\s]+$/.test(x));
}

// Returns a list of glossary terms that aren't translated enough times.
function unmetGlossary(glossaryWords, translationText, cfg) {
    // A {placeholder} in the translation doesn't count as a translation either.
    const haystack = normalize(String(translationText || '').replace(GQA_BRACE_PLACEHOLDER_RE, ' '));
    const tokens = haystack
        .split(/[^\p{L}\p{N}-]+/u)
        .map((x) => x.replace(/^-+|-+$/g, ''))
        .filter(Boolean);

    const groups = new Map();
    for (const w of glossaryWords) {
        const key = normalize(w.textContent);
        if (!key) continue;
        const expected = expectedFor(w);
        if (expected.length === 0) continue;
        if (!groups.has(key)) {
            groups.set(key, { word: w.textContent.trim(), count: 0, expectedRaw: [], candidates: [] });
        }
        const g = groups.get(key);
        g.count += 1;
        for (const raw of expected) {
            if (!g.expectedRaw.includes(raw)) g.expectedRaw.push(raw);
            for (const cand of raw.split(/[\/,;|]+/).map(normalize).filter(Boolean)) {
                if (!g.candidates.includes(cand)) g.candidates.push(cand);
            }
        }
    }

    const missing = [];
    for (const g of groups.values()) {
        if (g.candidates.length === 0) continue;
        const singleCands = g.candidates.filter((c) => !/\s/.test(c));
        const phraseCands = g.candidates.filter((c) => /\s/.test(c));
        const phraseSatisfied = phraseCands.some((phrase) =>
            phrase.split(/\s+/).filter(Boolean)
                .every((wordCand) => tokens.some((tok) => tokenMatches(tok, [wordCand], g.word, cfg)))
        );

        const separableOk = separableSatisfied(singleCands, tokens, cfg);

        const used = new Array(tokens.length).fill(false);
        let found = 0;
        for (let need = 0; need < g.count; need++) {
            const idx = singleCands.length
                ? tokens.findIndex((tok, i) => !used[i] && tokenMatches(tok, singleCands, g.word, cfg))
                : -1;
            if (idx !== -1) { used[idx] = true; found += 1; continue; }
            if (phraseSatisfied || separableOk) { found += 1; continue; }
            break;
        }
        if (found < g.count) {
            // Rejected because of a wrong form? Then also show the correct form.
            const words = g.candidates.flatMap((c) => c.split(/\s+/));
            const corrections = tokens
                .map((tok) => wrongFormOf(tok, cfg))
                .filter((right) => right && tokenMatches(right, words, g.word, cfg));
            const expected = [...new Set([...g.expectedRaw, ...corrections])];
            missing.push({ word: g.word, expected, needed: g.count, found });
        }
    }
    return missing;
}

// Separable verbs (cfg.separableParticles). True when one of the candidates,
// e.g. "toevoegen", appears split in the translation: the particle as its own
// word ("toe") plus a form of the verb ("voeg", "voegt", "voegde"), or as a
// participle with "ge" after the particle ("toegevoegd", "aangepast").
function separableSatisfied(cands, tokens, cfg) {
    // Both the particles and the stem rule come from the locale profile; a
    // locale without them has no separable-verb tolerance.
    const particles = cfg.separableParticles || [];
    if (!particles.length || typeof cfg.verbStem !== 'function') return false;

    const isVerbForm = (tok, verb) => {
        const stem = cfg.verbStem(verb);
        if (stem.length < 2) return false;
        if (tok.startsWith(stem) && tok.length - stem.length <= 3) return true;  // voeg, voegt, voegde, voegen
        return typeof cfg.inflectionMatch === 'function' && cfg.inflectionMatch(verb, tok, cfg);
    };

    return cands.some((cand) => particles.some((p) => {
        if (!cand.startsWith(p)) return false;
        const verb = cand.slice(p.length);
        if (verb.length < 3) return false;
        // Split: "Voeg een product toe", "Pas de instellingen aan".
        if (tokens.includes(p) && tokens.some((t) => t !== p && isVerbForm(t, verb))) return true;
        // Participle: "toegevoegd", "aangepast" (infix from the profile).
        const pre = p + (cfg.participleInfix || '');
        return tokens.some((t) => t.startsWith(pre) && isVerbForm(t.slice(pre.length), verb));
    }));
}

// The correct form if `tok` is a known wrong form (cfg.wrongForms), else ''.
function wrongFormOf(tok, cfg) {
    const forms = cfg.wrongForms || {};
    return Object.prototype.hasOwnProperty.call(forms, tok) ? forms[tok] : '';
}

function tokenMatches(tok, candidates, sourceWord, cfg) {
    // A known wrong form never counts, unless the glossary itself uses it.
    if (wrongFormOf(tok, cfg) && !candidates.includes(tok)) return false;

    const src = normalize(sourceWord);
    const terms = cfg.exactTerms || [];
    const singular = cfg.singular || ((w) => w);
    const stems = terms.map(singular);
    const isExactTerm = (w) => stems.includes(singular(w));
    const heads = (cfg.compoundHeads || []).map(singular);
    const isCompoundHead = (w) => heads.includes(singular(w));

    return candidates.some((cand) => {
        if (isExactTerm(cand) || isExactTerm(src)) {
            if (singular(tok) === singular(cand)) return true;
            // Compound with the term in FRONT ("sitebeheerder", "site-instellingen")
            // is fine for terms in cfg.compoundHeads. The term at the end or in the
            // middle ("website" for "site") still doesn't count.
            return isCompoundHead(cand)
                && tok.startsWith(cand)
                && tok.length - cand.length >= (cfg.compoundMinRest || 3);
        }
        if (tok.includes(cand)) return true;
        if (cand === src) return false;
        // Same word family (locale profile): "koppeling" for "koppelen".
        if (typeof cfg.wordStems === 'function' && cfg.wordStems(cand).some((s) => tok.includes(s))) return true;
        if (cfg.matchMode === 'prefix' && typeof cfg.inflectionMatch === 'function') {
            return cfg.inflectionMatch(cand, tok, cfg);
        }
        return false;
    });
}

function sharedPrefixLen(a, b) {
    let i = 0;
    const n = Math.min(a.length, b.length);
    while (i < n && a[i] === b[i]) i++;
    return i;
}

function normalize(s) {
    return (s || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

// =============================================================================
// DOM HELPERS (unchanged)
// =============================================================================
function getEditorFor(row) {
    if (row.id) {
        const ed = document.getElementById(row.id.replace(/^preview-/, 'editor-'));
        if (ed) return ed;
    }
    const sib = row.nextElementSibling;
    if (sib && sib.classList.contains('editor')) return sib;
    return null;
}

async function openEditor(row, cfg) {
    const editSelector = (cfg && cfg.editSelector) || 'a.action.edit';
    const timeout = (cfg && cfg.openTimeout) || 5000;
    const visible = (ed) => !!ed && ed.getClientRects().length > 0;
    const opener = () => row.querySelector(editSelector) || row.querySelector('td.translation') || row;

    for (let attempt = 0; attempt < 2; attempt++) {
        if (!visible(getEditorFor(row))) opener().click();
        const ok = await waitFor(() => visible(getEditorFor(row)), Math.ceil(timeout / 2));
        if (ok) return getEditorFor(row);
    }
    return null;
}

function activateMetaTab(editor, row, cfg) {
    const rowId = (row.id || '').replace(/^preview-/, '');
    const tab = editor.querySelector(cfg.metaTabSelector)
        || document.querySelector(`${cfg.metaTabSelector}[data-row-id="${rowId}"]`);
    if (tab && !tab.classList.contains(cfg.activeTabClass)) tab.click();
    return tab;
}

// Placeholders such as {orders} or {order_number} are code, not text: a
// glossary word inside them is never checked. Within a placeholder anything
// goes except another brace or a line break.
var GQA_BRACE_PLACEHOLDER_RE = /\{[^{}\n]*\}/g;

// Removes glossary-word spans that (partly) lie inside a {placeholder} of the
// original. Positions are measured in the cell's text, like dropProtected.
function dropPlaceholders(spans, cell) {
    if (!cell || !spans.length) return spans;
    const text = cell.textContent || '';
    const ranges = [...text.matchAll(GQA_BRACE_PLACEHOLDER_RE)].map((m) => [m.index, m.index + m[0].length]);
    if (!ranges.length) return spans;

    return spans.filter((span) => {
        let start;
        try {
            const r = document.createRange();
            r.setStart(cell, 0);
            r.setEndBefore(span);
            start = r.toString().length;
        } catch (e) {
            return true;
        }
        const end = start + span.textContent.length;
        return !ranges.some(([ps, pe]) => start < pe && end > ps);
    });
}

// Removes glossary-word spans that are the first part of a two-word term in
// the original, such as "log" in "Log in" / "log-in" / "logs out"
// (cfg.phraseSkips). The span's position is measured in the cell's text, like
// dropPlaceholders; the word right after it decides.
function dropPhraseSkips(spans, cell, cfg) {
    const skips = cfg.phraseSkips || {};
    if (!cell || !spans.length || !Object.keys(skips).length) return spans;
    const singular = cfg.singular || ((w) => w);
    const text = cell.textContent || '';

    return spans.filter((span) => {
        const word = normalize(span.textContent);
        const next = skips[word] || skips[singular(word)];
        if (!next || !next.length) return true;
        let start;
        try {
            const r = document.createRange();
            r.setStart(cell, 0);
            r.setEndBefore(span);
            start = r.toString().length;
        } catch (e) {
            return true;
        }
        const after = text.slice(start + span.textContent.length);
        const m = after.match(/^[\s\u00a0\-–]+(\p{L}+)/u);
        return !(m && next.includes(m[1].toLowerCase()));
    });
}

function dropProtected(spans, cell, cfg) {
    const phrases = (cfg.ignorePhrases || []).filter(Boolean);
    if (!phrases.length || !cell || !spans.length) return spans;

    const lower = cell.textContent.toLowerCase();
    const ranges = [];
    for (const phrase of phrases) {
        const p = String(phrase).toLowerCase().trim();
        if (!p) continue;
        let idx = lower.indexOf(p);
        while (idx !== -1) {
            ranges.push([idx, idx + p.length]);
            idx = lower.indexOf(p, idx + p.length);
        }
    }
    if (!ranges.length) return spans;

    return spans.filter((span) => {
        let start;
        try {
            const r = document.createRange();
            r.setStart(cell, 0);
            r.setEndBefore(span);
            start = r.toString().length;
        } catch (e) {
            return true;
        }
        const end = start + span.textContent.length;
        const inside = ranges.some(([bs, be]) => bs <= start && end <= be && (be - bs) > (end - start));
        return !inside;
    });
}

async function loadIgnoreList() {
    try {
        if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return [];
        const call = chrome.storage.local.get('spellCheckIgnore');
        const res = (call && typeof call.then === 'function')
            ? await call
            : await new Promise((resolve) => chrome.storage.local.get('spellCheckIgnore', resolve));
        const raw = res && res.spellCheckIgnore;
        if (!raw) return [];
        return String(raw).split('\n').map((s) => s.trim()).filter(Boolean);
    } catch (e) {
        return [];
    }
}

// The profile link of the person who made THIS translation. Only the link in
// the "Translated by:" field of the Meta panel counts. The editor also holds
// profile links of other people (Other locales, History, Discussion, approver),
// and taking the first link on the editor mentioned the wrong person — e.g. the
// en-GB translator instead of the nl one. No "Translated by" -> null, so nobody
// gets mentioned rather than the wrong person.
function translatorLink(editor, cfg) {
    for (const dt of editor.querySelectorAll('dt')) {
        if (!cfg.translatedByLabel.test(dt.textContent || '')) continue;
        const dd = dt.nextElementSibling;
        if (!dd || dd.tagName !== 'DD') continue;
        const link = dd.querySelector(cfg.translatorSelector);
        if (link) return link;
    }
    if (cfg.logActions) console.warn('[glossaryQA] no "Translated by" field found in', editor.id);
    return null;
}

// The translator's wordpress.org username (handle), used for the @-mention.
// Taken from the profile URL (profiles.wordpress.org/<handle>/), or else from
// the "(handle)" part of the link text. Returns '' if neither is found.
function translatorHandle(editor, cfg) {
    try {
        const link = translatorLink(editor, cfg);
        if (!link) return '';
        const fromUrl = (link.getAttribute('href') || '').match(/profiles\.wordpress\.org\/([^\/?#\s]+)/i);
        if (fromUrl) return decodeURIComponent(fromUrl[1]);
        const fromText = (link.textContent || '').match(/\(([^)\s]+)\)\s*$/);
        return fromText ? fromText[1] : '';
    } catch (e) {
        return '';
    }
}

function translatorName(editor, cfg) {
    try {
        const link = translatorLink(editor, cfg);
        if (!link) return '';
        return (link.textContent || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
    } catch (e) {
        return '';
    }
}

function highlightMissing(row, missingInfo, cfg) {
    try {
        const baseId = row.id.replace(/-old$/, '');
        const candidates = [
            document.getElementById(baseId),
            ...document.querySelectorAll(`[id^="${baseId}"]`),
            row,
        ].filter(Boolean);
        const live = candidates.find((el) => !/-old$/.test(el.id) && el.getClientRects().length > 0)
            || candidates.find((el) => !/-old$/.test(el.id))
            || row;

        const scope = live.querySelector('.original .original-text')
            || live.querySelector('.original-text')
            || live.querySelector('td.original')
            || live.querySelector('.original')
            || live;
        const wanted = new Set(missingInfo.filter((m) => kindOf(m) === 'glossary')
            .map((m) => (m.word || '').toLowerCase().trim()));
        const spans = scope
            ? dropPhraseSkips(dropPlaceholders([...scope.querySelectorAll(cfg.glossaryWordSelector)], scope), scope, cfg)
            : [];
        if (cfg.logHighlight) {
            console.log('[glossaryQA] highlight', row.id, '-> live', live.id,
                '| wanted:', [...wanted], '| spans:', spans.map((s) => (s.textContent || '').toLowerCase().trim()));
        }
        if (!spans.length || !wanted.size) return;
        spans.forEach((span) => {
            const x = (span.textContent || '').toLowerCase().trim();
            if (wanted.has(x) && expectedFor(span).length > 0) span.classList.add('highlight');
        });
    } catch (e) {
        if (cfg.logHighlight) console.warn('[glossaryQA] highlight error', row.id, e && e.message);
    }
}

function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }

function closeEditor(row, cfg) {
    try {
        const ed = getEditorFor(row);
        const closer = (ed && ed.querySelector('a.close, .editor-panel .close'))
            || row.querySelector((cfg && cfg.editSelector) || 'a.action.edit');
        if (closer) closer.click();
    } catch (e) { /* ignore */ }
}

async function waitFor(pred, timeout = 2000, step = 50) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
        try { if (pred()) return true; } catch (e) { /* keep waiting */ }
        await wait(step);
    }
    try { return !!pred(); } catch (e) { return false; }
}

function visibleEl(el) {
    return el && el.getClientRects().length > 0 ? el : null;
}

async function waitForEl(getter, timeout = 3000, step = 150) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
        try { const el = getter(); if (el) return el; } catch (e) { /* keep waiting */ }
        await wait(step);
    }
    try { return getter() || null; } catch (e) { return null; }
}
// =============================================================================
// PAGE BUTTON — "Reject without comment"
// Installed next to the bulk toolbar(s) as soon as this file is pasted. Pasting
// the file again replaces the buttons instead of adding more.
// =============================================================================
function installRejectWithoutCommentButton(options = {}) {
    const cfg = buildConfig(options);
    const BTN_CLASS = OWN_BUTTON_CLASS;
    document.querySelectorAll(`.${BTN_CLASS}`).forEach((b) => b.remove());

    const forms = [...document.querySelectorAll(cfg.bulkFormSelector)]
        .filter((f) => !f.closest('tr.editor, .editor'));
    if (forms.length === 0) {
        console.debug('[glossaryQA] Bulk toolbar not found: "Reject without comment" button not added.');
        return;
    }

    const label = __('Reject without comment');
    for (const form of forms) {
        const btn = document.createElement('button');
        btn.type = 'button';               // never triggers the form's own submit
        btn.className = `button ${BTN_CLASS}`;
        btn.textContent = label;
        btn.style.marginLeft = '8px';

        btn.addEventListener('click', async () => {
            const rows = [...document.querySelectorAll('tr.preview')].filter((r) => {
                const cb = r.querySelector(cfg.rowCheckboxSelector);
                return cb && cb.checked;
            });
            if (rows.length === 0) {
                notify('info', __('No rows selected, nothing was changed'));
                return;
            }
            // No DryRun here: DryRun belongs to the glossary sweep and is true by
            // default, which made this button only list rows. The confirmation
            // below is the safety step; after "Reject" it really rejects.
            const ok = await askChoice(
                __('Reject without comment'),
                qaSprintf(__('Reject %s selected row(s) without comment?'), rows.length),
                __('Reject'), __('Cancel'));
            if (ok !== true) return;
            await rejectWithoutComment(rows, cfg);
        });

        const apply = [...form.querySelectorAll(cfg.bulkApplySelector)]
            .find((b) => cfg.bulkApplyLabel.test(buttonLabel(b)));
        if (apply) apply.insertAdjacentElement('afterend', btn);
        else form.appendChild(btn);
    }
}

try {
    // Alleen op projectpagina's met vertalingen
    if (location.pathname.startsWith("/projects/")) {
        installRejectWithoutCommentButton();
    }
} catch (e) {
    console.warn('[glossaryQA] "Reject without comment" button not added:', e && e.message);
}