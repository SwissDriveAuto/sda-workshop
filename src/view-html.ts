import { text } from './html.ts';

/** The place of the 3D view with its buttons, for `view.ts`. `picture`: what is there before and without it. */
export const viewHtml = (attributes = '', picture = ''): string => `<div id="preview" class="preview"${attributes}>${picture}</div>
<div class="tools"><p class="loading">${text('previewLoading')}</p><p class="failed" id="preview-failed" role="status" data-text="${text('previewFailed')}"></p>
<div class="controls"><p id="preview-help" class="hint">${text('previewHelp')}</p>
<div class="buttons"><button type="button" id="closer">${text('previewCloser')}</button><button type="button" id="farther">${text('previewFarther')}</button><label class="choice"><input type="checkbox" id="figures" checked autocomplete="off" /> ${text('previewFigures')}</label></div></div></div>`;
