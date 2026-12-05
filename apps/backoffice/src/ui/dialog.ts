import { h, replaceChildren } from './dom.js';

/**
 * A confirmation window for every action (BACKOFFICE.md §5: « toute action ouvre une
 * confirmation qui dit son effet en une phrase »). Native `<dialog>`: modal, Escape closes it, the
 * focus stays inside and comes back to the button that opened it. Fields are plain text; the
 * code field (second factor asked again) appears only when the action needs it.
 */
export interface DialogField {
  readonly name: string;
  readonly label: string;
  readonly kind: 'reason' | 'text' | 'code' | 'select' | 'datetime';
  readonly hint?: string;
  readonly maxLength?: number;
  readonly value?: string;
  /** Choices of a `select`. */
  readonly options?: readonly { readonly value: string; readonly label: string }[];
  /** May be left empty. */
  readonly optional?: boolean;
}

export interface DialogOutcome {
  /** `null`: done, the window closes. Otherwise the sentence to show, the window stays. */
  readonly error: string | null;
  /** Show the code field (the API asked for the second factor again). */
  readonly askCode?: boolean;
  /** `info`: not an error (« bientôt disponible »): written in a neutral note. */
  readonly tone?: 'error' | 'info';
}

export interface DialogOptions {
  readonly title: string;
  /** What will happen, in plain words: one sentence per line. */
  readonly lines: readonly string[];
  readonly fields: readonly DialogField[];
  readonly confirmLabel: string;
  readonly danger?: boolean;
  /** Show the code field from the start. */
  readonly askCode: boolean;
  /** Runs the action with the values typed (`code` is `''` when the field is hidden). */
  readonly run: (values: Readonly<Record<string, string>>, code: string) => Promise<DialogOutcome>;
}

const CODE_FIELD: DialogField = { name: 'code', label: 'Code à usage unique', kind: 'code', hint: 'Cette action vous redemande le code de votre application d’authentification.' };

function control(field: DialogField): HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement {
  const id = `dialog-${field.name}`;
  if (field.kind === 'select') {
    return h('select', { id, name: field.name, class: 'select', 'aria-describedby': field.hint === undefined ? null : `${id}-hint` }, (field.options ?? []).map((option) => h('option', { value: option.value, selected: option.value === field.value }, option.label)));
  }
  if (field.kind === 'reason') return h('textarea', { id, name: field.name, rows: 3, maxlength: field.maxLength ?? 500, required: true, 'aria-describedby': field.hint === undefined ? null : `${id}-hint` });
  const input = h('input', {
    id,
    name: field.name,
    type: field.kind === 'datetime' ? 'datetime-local' : 'text',
    required: field.optional !== true,
    maxlength: field.maxLength ?? 200,
    inputmode: field.kind === 'code' ? 'numeric' : null,
    autocomplete: field.kind === 'code' ? 'one-time-code' : 'off',
    'aria-describedby': field.hint === undefined ? null : `${id}-hint`,
  });
  if (field.value !== undefined) input.value = field.value;
  return input;
}

function fieldBlock(field: DialogField, input: HTMLElement): HTMLElement {
  return h('div', { class: 'field' }, h('label', { for: `dialog-${field.name}` }, field.label), input, field.hint === undefined ? null : h('span', { class: 'hint', id: `dialog-${field.name}-hint` }, field.hint));
}

export function openDialog(options: DialogOptions): HTMLDialogElement {
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const inputs = new Map(options.fields.map((field) => [field.name, control(field)]));
  const codeInput = control(CODE_FIELD);
  const codeBlock = fieldBlock(CODE_FIELD, codeInput);
  codeBlock.hidden = !options.askCode;
  const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const confirm = h('button', { class: options.danger === true ? 'button button-danger' : 'button button-primary', type: 'submit' }, options.confirmLabel);
  const cancel = h('button', { class: 'button button-quiet', type: 'button' }, 'Annuler');
  const form = h(
    'form',
    { class: 'dialog-form', method: 'dialog', novalidate: true },
    h('h2', { id: 'dialog-title' }, options.title),
    h('div', { class: 'dialog-lines' }, options.lines.map((line) => h('p', {}, line))),
    options.fields.map((field) => fieldBlock(field, inputs.get(field.name) as HTMLElement)),
    codeBlock,
    error,
    h('div', { class: 'dialog-actions' }, cancel, confirm),
  );
  const dialog = h('dialog', { class: 'dialog', 'aria-labelledby': 'dialog-title' }, form);
  const close = (): void => {
    dialog.close();
  };
  dialog.addEventListener('close', () => {
    dialog.remove();
    opener?.focus();
  });
  cancel.addEventListener('click', close);
  const show = (message: string, tone: 'error' | 'info' = 'error'): void => {
    replaceChildren(error, message);
    error.className = tone === 'info' ? 'form-info' : 'form-error';
    error.setAttribute('role', tone === 'info' ? 'status' : 'alert');
    error.hidden = false;
  };
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const values: Record<string, string> = {};
    for (const field of options.fields) {
      const value = (inputs.get(field.name)?.value ?? '').trim();
      if (value === '' && field.optional !== true) return show(`Champ obligatoire : ${field.label.toLowerCase()}.`);
      values[field.name] = value;
    }
    const code = codeBlock.hidden ? '' : codeInput.value.replace(/\s+/g, '').toUpperCase();
    if (!codeBlock.hidden && !/^(\d{6}|[A-Z0-9]{4}-[A-Z0-9]{4})$/.test(code)) return show('Le code compte six chiffres (ou un code de secours de la forme XXXX-XXXX).');
    confirm.disabled = true;
    replaceChildren(confirm, 'Envoi…');
    void options.run(values, code).then((outcome) => {
      confirm.disabled = false;
      replaceChildren(confirm, options.confirmLabel);
      codeInput.value = '';
      if (outcome.error === null) return close();
      if (outcome.askCode === true) {
        codeBlock.hidden = false;
        codeInput.focus();
      }
      show(outcome.error, outcome.tone ?? 'error');
    });
  });
  document.body.append(dialog);
  dialog.showModal();
  (options.fields.length > 0 ? inputs.get(options.fields[0]?.name ?? '') : options.askCode ? codeInput : confirm)?.focus();
  return dialog;
}
