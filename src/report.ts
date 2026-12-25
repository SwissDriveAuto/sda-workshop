/** The form "Report this object" on the page of an object. */
import { problemText } from './account-text.ts';
import { byId } from './dom.ts';
import { t } from './i18n.ts';
import { once, send } from './request.ts';

const form = byId('report-form', HTMLFormElement);
const words = byId('report-words', HTMLTextAreaElement);
const status = byId('report-status', HTMLElement);
const reason = byId('report-reason', HTMLSelectElement);

const need = (): boolean => (words.required = reason.value === 'other');
reason.addEventListener('change', need);
// a browser that comes back to the page can fill the fields in again
need();

form.addEventListener('submit', (event) => {
  event.preventDefault();
  void once(async () => {
    const answer = await send('POST', '/api/report', { object: form.dataset.object, reason: reason.value, words: words.value });
    status.textContent = answer.ok ? t('reportSent') : problemText(answer);
    status.dataset.state = answer.ok ? 'good' : 'bad';
    if (!answer.ok) return;
    form.reset();
    need();
  });
});
