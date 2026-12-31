/**
 * Format toolbar (#formatToolbar), the row under the app header.
 *
 * Buttons carry `data-cmd`; each maps to one editor command. The toolbar acts
 * on whichever document editor is active (letter or diary) and mirrors the
 * selection's formatting in `aria-pressed` (toggle commands only). Mousedown
 * is prevented so a click never takes focus or the selection away from the
 * text.
 *
 * Insert image opens the toolbar's file input (camera on phones). Editing a
 * table (rows, columns, header row) lives on the table itself:
 * ./table-controls.js.
 */
import { insertImageFiles } from './images.js';
import { getPref, setPref } from '../prefs.js';

/**
 * @typedef {{
 *   run: (ed: any, ui: { pickImage: () => void }) => void,
 *   active?: (ed: any) => boolean,
 *   enabled?: (ed: any) => boolean,
 * }} Command
 */

/** @type {Record<string, Command>} */
const COMMANDS = {
    bold: { run: (ed) => ed.chain().focus().toggleBold().run(), active: (ed) => ed.isActive('bold') },
    italic: { run: (ed) => ed.chain().focus().toggleItalic().run(), active: (ed) => ed.isActive('italic') },
    underline: { run: (ed) => ed.chain().focus().toggleUnderline().run(), active: (ed) => ed.isActive('underline') },
    'align:left': {
        run: (ed) => toggleAlign(ed, 'left'),
        active: (ed) => ed.isActive({ textAlign: 'left' }),
    },
    'align:center': {
        run: (ed) => toggleAlign(ed, 'center'),
        active: (ed) => ed.isActive({ textAlign: 'center' }),
    },
    'align:right': {
        run: (ed) => toggleAlign(ed, 'right'),
        active: (ed) => ed.isActive({ textAlign: 'right' }),
    },
    'align:justify': {
        run: (ed) => toggleAlign(ed, 'justify'),
        active: (ed) => ed.isActive({ textAlign: 'justify' }),
    },
    'list:ordered': { run: (ed) => ed.chain().focus().toggleOrderedList().run(), active: (ed) => ed.isActive('orderedList') },
    'list:bullet': { run: (ed) => ed.chain().focus().toggleBulletList().run(), active: (ed) => ed.isActive('bulletList') },
    // Images and tables go between blocks, never inside a table.
    image: { run: (_ed, ui) => ui.pickImage(), enabled: (ed) => !ed.isActive('table') },
    table: { run: (ed) => ed.chain().focus().insertFlowTable().run(), enabled: (ed) => ed.can().insertFlowTable() },
};

function toggleAlign(ed, value) {
    const chain = ed.chain().focus();
    if (ed.isActive({ textAlign: value })) chain.unsetTextAlign().run();
    else chain.setTextAlign(value).run();
}

/**
 * @param {HTMLElement} el
 * @param {() => any} getEditor  the active document editor, or null
 * @param {{ listMenu?: HTMLElement | null, textMenu?: HTMLElement | null, alignMenu?: HTMLElement | null }} [parts]
 *   the dropdowns (kept outside the toolbar, which scrolls sideways and would clip
 *   them): list types, opened by `#listMenuToggle`, and italic/underline, opened by
 *   `#textMenuToggle`, and alignment, opened by `#alignMenuToggle`
 */
export function initFormatToolbar(el, getEditor, { listMenu = null, textMenu = null, alignMenu = null } = {}) {
    el.hidden = false;

    const fileInput = /** @type {HTMLInputElement | null} */ (el.querySelector('input[type="file"]'));
    // The editor whose selection the picked files go to (the picker blurs it).
    let pickFor = null;
    const ui = {
        pickImage() {
            pickFor = getEditor();
            fileInput?.click();
        },
    };
    fileInput?.addEventListener('change', () => {
        const files = [...(fileInput.files || [])];
        fileInput.value = '';
        const ed = pickFor;
        pickFor = null;
        if (ed && files.length) void insertImageFiles(ed, files);
    });

    el.addEventListener('mousedown', (e) => e.preventDefault());
    el.addEventListener('click', (e) => {
        const btn = e.target instanceof Element ? e.target.closest('[data-cmd]') : null;
        const ed = getEditor();
        if (!(btn instanceof HTMLButtonElement) || !ed || btn.disabled) return;
        COMMANDS[btn.dataset.cmd || '']?.run(ed, ui);
        sync();
    });

    // Split buttons: the visible button shows whichever command of its dropdown was used
    // last (remembered across visits); the arrow opens the full list. The arrow lights up
    // when a command other than the visible one is in use at the caret.
    const menus = [
        { root: listMenu, toggleId: 'listMenuToggle', pref: 'toolbar.list', fallback: 'list:ordered' },
        { root: alignMenu, toggleId: 'alignMenuToggle', pref: 'toolbar.align', fallback: 'align:justify' },
        { root: textMenu, toggleId: 'textMenuToggle', pref: 'toolbar.text', fallback: 'bold' },
    ]
        .filter((m) => m.root)
        .map((m) => {
            const toggle = el.querySelector(`#${m.toggleId}`);
            const primary = toggle?.previousElementSibling;
            return {
                ...m,
                primary: primary instanceof HTMLButtonElement ? primary : null,
                cmds: [...m.root.querySelectorAll('[data-cmd]')].map((b) => b.getAttribute('data-cmd') || ''),
                dropdown: createDropdown(toggle ?? null, m.root),
            };
        })
        .filter((m) => m.dropdown && m.primary);

    /** Show `cmd` (one of the menu's items) on the visible button. */
    function showOnPrimary(m, cmd) {
        const item = m.root.querySelector(`[data-cmd="${cmd}"]`);
        if (!item || !m.primary) return;
        const label = item.querySelector('span')?.textContent?.trim() || cmd;
        const kbd = item.querySelector('kbd')?.textContent?.trim();
        const icon = m.primary.querySelector('i');
        if (icon) icon.className = item.querySelector('i')?.className || icon.className;
        m.primary.dataset.cmd = cmd;
        m.primary.title = kbd ? `${label} (${kbd})` : label;
        m.primary.setAttribute('aria-label', label);
    }

    for (const m of menus) {
        const saved = getPref(m.pref, m.fallback);
        showOnPrimary(m, m.cmds.includes(saved) ? saved : m.fallback);

        m.root.addEventListener('mousedown', (e) => e.preventDefault());
        m.root.addEventListener('click', (e) => {
            const btn = e.target instanceof Element ? e.target.closest('[data-cmd]') : null;
            const ed = getEditor();
            if (!(btn instanceof HTMLButtonElement) || !ed || btn.disabled) return;
            const cmd = btn.dataset.cmd || '';
            COMMANDS[cmd]?.run(ed, ui);
            showOnPrimary(m, cmd);
            setPref(m.pref, cmd);
            m.dropdown.close();
            sync();
        });
    }

    function sync() {
        const ed = getEditor();
        const usable = Boolean(ed?.isFocused || ed?.view.hasFocus());
                for (const m of menus) {
            const shown = m.primary?.dataset.cmd;
            const other = ed && m.cmds.some((c) => c !== shown && COMMANDS[c]?.active?.(ed));
            m.dropdown.toggle.classList.toggle('is-active', Boolean(ed && other));
        }
        const buttons = [el, ...menus.map((m) => m.root)].flatMap((root) => [...root.querySelectorAll('[data-cmd]')]);
        buttons.forEach((btn) => {
            const cmd = COMMANDS[btn.getAttribute('data-cmd') || ''];
            if (!cmd) return;
            if (cmd.active) {
                const on = Boolean(ed && cmd.active(ed));
                btn.classList.toggle('is-active', on);
                btn.setAttribute('aria-pressed', on ? 'true' : 'false');
            }
            /** @type {HTMLButtonElement} */ (btn).disabled = !ed || !(cmd.enabled?.(ed) ?? true);
        });
        el.classList.toggle('is-idle', !usable);
    }

    sync();
    return { sync };
}

/**
 * A small dropdown under (or, near the bottom of the screen, above) its toggle button.
 * Closes on Esc, on a click outside, and when the window resizes.
 * @param {Element | null} toggle
 * @param {HTMLElement} menu
 */
function createDropdown(toggle, menu) {
    if (!(toggle instanceof HTMLElement)) return null;
    const isOpen = () => !menu.hidden;

    function place() {
        const b = toggle.getBoundingClientRect();
        const w = menu.offsetWidth;
        const h = menu.offsetHeight;
        const left = Math.min(Math.max(8, b.left + b.width / 2 - w / 2), window.innerWidth - w - 8);
        const below = b.bottom + 6 + h <= window.innerHeight - 8;
        menu.style.left = `${Math.round(left)}px`;
        menu.style.top = `${Math.round(below ? b.bottom + 6 : b.top - 6 - h)}px`;
    }
    function close() {
        if (!isOpen()) return;
        menu.hidden = true;
        toggle.setAttribute('aria-expanded', 'false');
    }
    function open() {
        menu.hidden = false;
        toggle.setAttribute('aria-expanded', 'true');
        place();
    }

    toggle.addEventListener('click', () => (isOpen() ? close() : open()));
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && isOpen()) {
            close();
            toggle.focus({ preventScroll: true });
        }
    });
    document.addEventListener('pointerdown', (e) => {
        if (isOpen() && e.target instanceof Node && !menu.contains(e.target) && !toggle.contains(e.target)) close();
    }, true);
    window.addEventListener('resize', close);
    return { toggle, close };
}
