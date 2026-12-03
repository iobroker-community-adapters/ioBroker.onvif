import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** the languages of admin/i18n */
const LANGUAGES: ioBroker.Languages[] = ['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk', 'zh-cn'];

/** the texts of admin/i18n by language, read on first use */
let words: Record<string, Record<string, string>> | undefined;

function getWords(): Record<string, Record<string, string>> {
    if (!words) {
        const all: Record<string, Record<string, string>> = {};
        for (const lang of LANGUAGES) {
            try {
                // build/lib -> admin/i18n: the same files as the settings, so `npm run translate` covers both
                all[lang] = JSON.parse(
                    readFileSync(join(__dirname, '..', '..', 'admin', 'i18n', `${lang}.json`), 'utf8'),
                ) as Record<string, string>;
            } catch {
                all[lang] = {};
            }
        }
        words = all;
    }
    return words;
}

/**
 * A text of admin/i18n in all languages, for the device manager: the key is the English text.
 *
 * @param key the English text
 * @param args replace `%s` one after the other
 */
export function t(key: string, ...args: (string | number)[]): ioBroker.Translated {
    const all = getWords();
    const result: ioBroker.Translated = { en: key };
    for (const lang of LANGUAGES) {
        let text = all[lang]?.[key] || all.en?.[key] || key;
        for (const arg of args) {
            text = text.replace('%s', String(arg));
        }
        result[lang] = text;
    }
    return result;
}
