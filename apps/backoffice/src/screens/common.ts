import { h } from '../ui/dom.js';

/** Name shown in the header and the tab: the console of the platform (D-103), no other brand. */
export const PRODUCT_NAME = 'Back-office';
export const PLATFORM_NAME = 'Bet360 · plateforme de jeu';

export function brandBlock(): HTMLElement {
  return h('div', { class: 'brand' }, h('span', { class: 'brand-mark', 'aria-hidden': 'true' }), h('span', { class: 'brand-name' }, PRODUCT_NAME), h('span', { class: 'brand-tag' }, PLATFORM_NAME));
}

/** A state of a screen that has nothing to show: empty, error, forbidden, planned. */
export function stateBlock(kind: 'empty' | 'error', title: string, text: string, action?: { readonly label: string; readonly run: () => void }): HTMLElement {
  return h(
    'section',
    { class: kind === 'error' ? 'state state-error' : 'state', role: kind === 'error' ? 'alert' : 'status' },
    h('h2', {}, title),
    h('p', {}, text),
    action === undefined ? null : h('button', { class: 'button', type: 'button', onclick: action.run }, action.label),
  );
}

export function loadingBlock(text = 'Chargement…'): HTMLElement {
  return h('p', { class: 'loading', role: 'status' }, text);
}

export function pageHead(eyebrow: string, title: string, summary: string, ...actions: readonly (HTMLElement | null)[]): HTMLElement {
  return h('header', { class: 'page-head' }, h('div', {}, h('p', { class: 'eyebrow' }, eyebrow), h('h1', { tabindex: -1, 'data-role': 'page-title' }, title), h('p', {}, summary)), h('div', {}, ...actions));
}
