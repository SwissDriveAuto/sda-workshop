/** Copies a text for the person's AI. When the browser does not allow it, the text is selected in its box, for the keyboard. */
import { t } from './i18n.ts';

export async function copyText(text: string, box: HTMLElement, status: HTMLElement): Promise<void> {
  status.textContent = '';
  try {
    await navigator.clipboard.writeText(text);
    status.textContent = t('copied');
  } catch {
    if (box instanceof HTMLTextAreaElement) {
      box.value = text;
      box.focus();
      box.select();
    } else getSelection()?.selectAllChildren(box);
    status.textContent = t('copyFailed');
  }
}
