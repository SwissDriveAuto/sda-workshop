import { text } from './html.ts';

/** The place of "See it in the game", for `game-link.ts`. */
export const gameLinkHtml = (): string => `<section id="game" class="state" aria-labelledby="game-title" hidden><h3 id="game-title">${text('gameTitle')}</h3>
<p id="game-about"></p>
<div id="game-on" hidden><div class="field"><label for="game-link">${text('gameLinkLabel')}</label><input id="game-link" type="text" readonly autocomplete="off" aria-describedby="game-until" /><p class="hint" id="game-until"></p></div></div>
<p id="game-status" class="status" role="status"></p>
<p class="buttons"><a id="game-open" target="_blank" rel="noopener noreferrer" hidden>${text('gameOpen')}</a><button type="button" id="game-copy" hidden>${text('gameCopy')}</button><button type="button" id="game-switch" hidden></button></p></section>`;
