/**
 * TinyASR emits words as `{ text, start, end, join }`. `join` means "no space
 * before this word" (scripts that write syllables as separate words); a word
 * whose text is "\n" or "\n\n" is a paragraph break.
 */

/**
 * @param {Array<{text: string, join?: boolean}>} words
 * @returns {string}
 */
export function wordsToText(words) {
    if (!Array.isArray(words) || !words.length) return '';
    let out = '';
    for (let i = 0; i < words.length; i += 1) {
        const w = words[i];
        const text = typeof w?.text === 'string' ? w.text : '';
        if (!text) continue;
        const isBreak = text === '\n' || text === '\n\n';
        const prevBreak = /\n$/.test(out);
        if (out && !isBreak && !prevBreak && !w.join) out += ' ';
        out += text;
    }
    return out;
}

/**
 * Live text shown while speaking: the open region plus the streaming tail.
 * @param {{open?: Array, tail?: Array}} partial
 */
export function partialToText(partial) {
    const open = wordsToText(partial?.open || []);
    const tail = wordsToText(partial?.tail || []);
    if (open && tail) {
        const joined = partial.tail[0]?.join ? '' : ' ';
        return open + joined + tail;
    }
    return open || tail;
}

/**
 * The model ends Hindi sentences with "." — Hindi is written with the danda "।".
 * Only a full stop that follows a Devanagari letter/matra and ends a word is
 * converted, so "3.5", "डॉ. शर्मा"-style abbreviations inside a word run and
 * Latin text ("Sub-Inspector.") are left alone.
 * @param {string} text
 * @returns {string}
 */
export function hindiPunctuation(text) {
    if (!text) return '';
    return text.replace(/([\u0900-\u0963\u0966-\u097F])\.(?=\s|$)/g, '$1।');
}
