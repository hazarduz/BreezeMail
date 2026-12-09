import { test } from 'node:test';
import assert from 'node:assert/strict';
import { systemPrompt, userPrompt } from '../server/writer.js';
import { longSentences, countWords, splitSentences, renderMarkdown, markdownToPostHtml } from '../public/markdown.js';

test('the writer is told to keep sentences to 20 words, even over the samples', () => {
  const p = systemPrompt({ authorName: 'Alex Smith', siteName: 'Pixel Post', styleSamples: ['A long sample sentence.'] });
  assert.match(p, /every sentence to 20 words or fewer/);
  assert.match(p, /beats the samples/);
  assert.match(p, /keep to the 20-word sentence limit even where they don't/);
  assert.doesNotMatch(p, /longer ones/);
  assert.match(userPrompt({ category: 'press', fromName: 'PR', fromEmail: 'pr@x', subject: 'S', date: 'D', bodyText: 'Hi' }), /no sentence longer than 20 words/);
});

test('counts words the way a reader sees them', () => {
  assert.equal(countWords('It costs £19.99 on 12 March, e.g. on PS5.'), 9);
  assert.equal(countWords('See [the store page](https://example.com/a-b) **now**.'), 5);
  assert.equal(countWords("[Alex: add your impressions here] It's out."), 2);
  assert.deepEqual(splitSentences('Right then. It is out! Is it good? "Yes." (Mostly.)'), ['Right then.', 'It is out!', 'Is it good?', '"Yes."', '(Mostly.)']);
  assert.deepEqual(splitSentences('It runs at 4K, e.g. on PS5 Pro.'), ['It runs at 4K, e.g. on PS5 Pro.']);
});

test('finds sentences over 20 words, ignoring headings, and highlights them in the app only', () => {
  const long = 'Nebula Forge has finally put a date on **Star Drifters**, and it is sooner than I expected because the studio said so in a release this morning.';
  const md = `# A Very Long Headline That Has Far More Than Twenty Words In It Because Headlines Are Not Checked By The Tool At All Here\n\nRight then. ${long}\n\n- A short list item.\n- ${long}`;
  const found = longSentences(md, 20);
  assert.equal(found.length, 2);
  assert.equal(found[0].words, 27);
  const html = renderMarkdown(md, { flagLongOver: 20 });
  assert.equal((html.match(/class="long-sentence"/g) || []).length, 2);
  assert.match(html, /<p>Right then\. <span class="long-sentence" title="27 words/);
  assert.doesNotMatch(renderMarkdown(md), /long-sentence/);
  assert.doesNotMatch(markdownToPostHtml(md), /long-sentence/, 'never sent to WordPress');
});
