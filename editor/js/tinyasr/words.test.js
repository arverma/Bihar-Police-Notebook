import { describe, it, expect } from 'vitest';
import { wordsToText, partialToText, hindiPunctuation } from './words.js';

const w = (text, join = false) => ({ text, join });

describe('wordsToText', () => {
    it('joins words with single spaces', () => {
        expect(wordsToText([w('धारा'), w('302'), w('भादवि')])).toBe('धारा 302 भादवि');
    });

    it('honours join (no space before) for syllable scripts', () => {
        expect(wordsToText([w('ក'), w('ខ', true)])).toBe('កខ');
    });

    it('does not pad paragraph breaks with spaces', () => {
        expect(wordsToText([w('एक.'), w('\n\n'), w('दो.')])).toBe('एक.\n\nदो.');
    });

    it('tolerates empty and malformed input', () => {
        expect(wordsToText([])).toBe('');
        expect(wordsToText(undefined)).toBe('');
        expect(wordsToText([w(''), null, w('ok')])).toBe('ok');
    });
});

describe('partialToText', () => {
    it('shows the open region followed by the live tail', () => {
        expect(partialToText({ open: [w('मामला')], tail: [w('दर्ज')] })).toBe('मामला दर्ज');
    });

    it('works with only one of them', () => {
        expect(partialToText({ open: [w('a')], tail: [] })).toBe('a');
        expect(partialToText({ open: [], tail: [w('b')] })).toBe('b');
        expect(partialToText({})).toBe('');
    });
});

describe('hindiPunctuation', () => {
    it('turns a sentence-final full stop after Devanagari into a danda', () => {
        expect(hindiPunctuation('अभियुक्त को गिरफ्तार किया गया है.')).toBe('अभियुक्त को गिरफ्तार किया गया है।');
        expect(hindiPunctuation('पहला वाक्य. दूसरा वाक्य.')).toBe('पहला वाक्य। दूसरा वाक्य।');
    });

    it('leaves decimals, Latin text and mid-token dots alone', () => {
        expect(hindiPunctuation('कीमत 3.5 रुपये')).toBe('कीमत 3.5 रुपये');
        expect(hindiPunctuation('Sub-Inspector.')).toBe('Sub-Inspector.');
        expect(hindiPunctuation('धारा 302.')).toBe('धारा 302.');
        expect(hindiPunctuation('')).toBe('');
    });

    it('keeps other marks', () => {
        expect(hindiPunctuation('क्या हुआ? ठीक है, चलो.')).toBe('क्या हुआ? ठीक है, चलो।');
    });
});
