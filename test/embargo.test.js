import { test } from 'node:test';
import assert from 'node:assert/strict';
import { embargoNotice } from '../public/markdown.js';

test('warns about embargoes in the subject or the text, quoting the sentence', () => {
  assert.equal(embargoNotice('[EMBARGO] Star Drifters launches 12 March', '').snippet, '[EMBARGO] Star Drifters launches 12 March');
  assert.equal(embargoNotice('Review code', 'Here is your code. Embargo lifts 20 March at 2pm GMT. Enjoy!').snippet, 'Embargo lifts 20 March at 2pm GMT.');
  assert.ok(embargoNotice('News', 'This news is embargoed until Tuesday 9am UK time.'));
  assert.equal(embargoNotice('Key approved', 'Important Info:\n\n"* EMBARGO: Please hold all coverage until December 15th, 2026 at 3pm GMT.').snippet,
    'EMBARGO: Please hold all coverage until December 15th, 2026 at 3pm GMT.', 'bullets and quote marks are dropped');
  assert.equal(embargoNotice('EMBARGOED: Lumen Tide reveal', 'Hi there,\n\nThis news is embargoed until Tuesday\n20 March, 2pm GMT.\n\nThanks').snippet,
    'This news is embargoed until Tuesday 20 March, 2pm GMT.', 'prefers the line that says when it lifts');
  assert.ok(embargoNotice('Trailer', 'Please do not publish before the embargo lifts on Friday.'), '"do not … embargo" is still an embargo');
  assert.ok(embargoNotice('No embargo on the trailer', 'But the review is embargoed until 20 March.'), 'one real embargo is enough');
});

test('no warning when the email says there is no embargo', () => {
  for (const [subject, text] of [
    ['Star Drifters out now', 'There is no embargo on this news, feel free to post.'],
    ['No embargo: new trailer', 'Post when you like.'],
    ['Trailer', 'Embargo: None'],
    ['Trailer', 'EMBARGO: N/A'],
    ['Trailer', 'This content is not under embargo.'],
    ['Trailer', 'This is an embargo-free release.'],
    ['Trailer', 'The embargo has now lifted, so go ahead.'],
    ["Trailer", "There isn't an embargo on this one."],
    ['Hello', 'Nothing to see here.'],
  ]) assert.equal(embargoNotice(subject, text), null, `${subject} | ${text}`);
});
